import { describe, expect, it, vi } from 'vitest'
import { earningsExhibit, guidanceExcerpt, guidanceTable, latestEarnings, loadStockOutlook, parseGrade } from './outlook.ts'
import { resetSecCache } from './sec.ts'

const accession = '0000001234-26-000002'
const dir = '/Archives/edgar/data/1234/000000123426000002/'
const base = 'https://www.sec.gov'
const exchange = { 0: { ticker: 'ACME', cik_str: 1234, title: 'Acme' } }
const submissions = { filings: { recent: {
  accessionNumber: ['0000001234-26-000003', accession], filingDate: ['2026-12-11','2026-11-20'],
  form: ['8-K','8-K'], items: ['5.02','2.02,9.01'], primaryDocument: ['personnel.htm','results.htm'],
} } }
const outlook = 'We expect revenue of $5 billion for the first quarter of 2027.'
const indexHtml = (href: string, type = 'EX-99.1') => `<tr><td><a href="${href}">Release</a></td><td>${type}</td></tr>`
const grade = { symbol: 'ACME', strongBuy: 2, buy: 5, hold: 3, sell: 0, strongSell: 0, consensus: 'Buy' }
const now = new Date('2026-12-18T13:00:00Z')

describe('stock outlook edge sources', () => {
  it('uses neither empty coverage nor ratings for a different symbol', () => {
    expect(parseGrade([grade], 'ANY', now.toISOString())).toBeNull()
    expect(parseGrade([{ ...grade, strongBuy: 0, buy: 0, hold: 0 }], 'ACME', now.toISOString())).toBeNull()
    expect(parseGrade([grade], 'ACME', now.toISOString())?.counts.hold).toBe(3)
  })
  it('selects results filings, validates document paths, and only quotes explicit guidance', () => {
    expect(latestEarnings(submissions, '2026-12-18')?.date).toBe('2026-11-20')
    expect(earningsExhibit(indexHtml('https://elsewhere.test' + dir + 'release.htm'), dir)).toBeNull()
    expect(earningsExhibit(indexHtml(dir + 'release.htm'), dir)).toBe(base + dir + 'release.htm')
    expect(guidanceExcerpt('<p>Analysts expect sales of $6 billion next quarter.</p><p>' + outlook + '</p>')).toBe(outlook)
    expect(guidanceExcerpt('<p>Prior guidance was $2 billion of revenue this quarter.</p>')).toBeNull()
  })
  it('keeps the forecast period, basis, ranges and units separate in a labelled table', () => {
    const table = '<table><tr><td>FQ2-27</td><td colspan="3">GAAP<sup>(1)</sup> Outlook</td><td></td><td colspan="3">Non-GAAP<sup>(2)</sup> Outlook</td></tr><tr><td>Revenue</td><td>$68.0 billion ± $1.5 billion</td><td></td><td>$68.0 billion ± $1.5 billion</td></tr><tr><td>Diluted earnings per share</td><td>$43.15 ± $1.00</td><td></td><td>$43.50 ± $1.00</td></tr></table>'
    expect(guidanceTable('<p>The following table presents the results:</p>' + table)).toBeNull()
    expect(guidanceTable('<p>The following table presents Micron’s guidance for the second quarter of 2027:</p>' + table)).toMatchObject({
      period: 'FQ2-27',
      rows: [
        { label: 'Revenue', gaap: '$68.0 billion ± $1.5 billion', adjusted: '$68.0 billion ± $1.5 billion' },
        { label: 'Diluted earnings per share', gaap: '$43.15 ± $1.00', adjusted: '$43.50 ± $1.00' },
      ],
    })
  })
  it('returns separate FMP and SEC sources, and preserves a missing-source result independently', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const uri = new URL(String(input))
      if (uri.hostname === 'financialmodelingprep.com') return Response.json([grade])
      if (uri.pathname.endsWith('company_tickers.json')) return Response.json(exchange)
      if (uri.pathname.includes('submissions')) return Response.json(submissions)
      if (uri.pathname.endsWith('-index.htm')) return new Response(indexHtml(dir + 'release.htm'))
      if (uri.pathname.endsWith('release.htm')) return new Response('<p>' + outlook + '</p>')
      return new Response('', { status: 500 })
    }) as typeof fetch
    const out = await loadStockOutlook('ACME', 'test', 'test@example.test', fetcher, now)
    expect(out.analysts.data?.consensus).toBe('Buy')
    expect(out.company.data).toMatchObject({ filed: '2026-11-20', excerpt: outlook, url: base + dir + 'release.htm' })
    const noKey = await loadStockOutlook('ACME', undefined, 'test@example.test', fetcher, now)
    expect(noKey.analysts).toEqual({ state: 'unavailable', data: null })
    expect(noKey.company.data?.excerpt).toBe(outlook)
  })
  it('sends the filing pages through the shared SEC queue and cache: a second outlook fetches nothing from SEC again', async () => {
    resetSecCache()
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const uri = new URL(String(input))
      expect(init?.redirect).toBe('error')
      if (uri.hostname === 'financialmodelingprep.com') return Response.json([grade])
      if (uri.pathname.endsWith('company_tickers.json')) return Response.json(exchange)
      if (uri.pathname.includes('submissions')) return Response.json(submissions)
      if (uri.pathname.endsWith('-index.htm')) return new Response(indexHtml(dir + 'release.htm'))
      if (uri.pathname.endsWith('release.htm')) return new Response('<p>' + outlook + '</p>')
      return new Response('', { status: 500 })
    }) as typeof fetch
    await Promise.all([loadStockOutlook('ACME', undefined, 'test@example.test', fetcher, now), loadStockOutlook('ACME', undefined, 'test@example.test', fetcher, now)])
    const again = await loadStockOutlook('ACME', undefined, 'test@example.test', fetcher, now)
    expect(again.company.data?.excerpt).toBe(outlook)
    const sec = vi.mocked(fetcher).mock.calls.map(([u]) => new URL(String(u)).pathname)
    expect(sec.filter(u => u.endsWith('.htm'))).toEqual([dir + accession + '-index.htm', dir + 'release.htm'])
    expect(sec).toHaveLength(4)
  })

  it('drops a filing page over 3MB without keeping it, and does not download it again within the hour', async () => {
    resetSecCache()
    const big = 'x'.repeat(3 * 1024 * 1024 + 1)
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const uri = new URL(String(input))
      if (uri.pathname.endsWith('company_tickers.json')) return Response.json(exchange)
      if (uri.pathname.includes('submissions')) return Response.json(submissions)
      if (uri.pathname.endsWith('-index.htm')) return new Response(indexHtml(dir + 'release.htm'))
      if (uri.pathname.endsWith('release.htm')) return new Response(big)
      return new Response('', { status: 500 })
    }) as typeof fetch
    const out = await loadStockOutlook('ACME', undefined, 'test@example.test', fetcher, now)
    expect(out.company.data).toMatchObject({ excerpt: null, table: null })
    await loadStockOutlook('ACME', undefined, 'test@example.test', fetcher, now)
    expect(vi.mocked(fetcher).mock.calls.filter(([u]) => String(u).endsWith('release.htm'))).toHaveLength(1)
  })
})

it('uses only a recent matching Finnhub row if the primary rating source is down',async()=>{
 const f:typeof fetch=async url=>String(url).includes('finnhub.io')?Response.json([
  {...grade,period:'2026-11-01'}, {...grade,period:'2026-12-01'}, {...grade,symbol:'OTHER',period:'2026-12-10'}
 ]):new Response('',{status:403})
 const o=await loadStockOutlook('ACME','key',undefined,f,new Date('2026-12-19Z'),'fallback')
 expect(o.analysts.data).toMatchObject({provider:'Finnhub',period:'2026-12-01',counts:{hold:3}})
 expect((await loadStockOutlook('ACME','key',undefined,f,new Date('2027-05-01Z'),'fallback')).analysts.data).toBeNull()
})
