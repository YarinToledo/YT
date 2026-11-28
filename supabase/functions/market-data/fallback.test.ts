import { describe, expect, it, vi } from 'vitest'
import { parseSecYears, resolveSecTicker, filingUrl } from './sec'
import { loadSnapshot } from './snapshot'
import { verifyCompanyReport } from './research'

const annual = (val: number, extra = {}) => ({ start: '2024-01-01', end: '2024-12-31', val, filed: '2025-02-01', form: '10-K', accn: '0000123456-25-000001', ...extra })
const now = new Date('2026-11-28T12:00:00Z')
const facts = (units: Record<string, unknown[]>, net?: Record<string, unknown[]>) => ({ facts: { 'us-gaap': { Revenues: { units }, ...(net ? { NetIncomeLoss: { units: net } } : {}) } } })
const sec = { cik: '0000123456', name: 'Example Issuer', symbol: 'FALLBACK', fetchedAt: now.toISOString(), url: filingUrl('0000123456'), years: [{ year: '2024', periodStart: '2024-01-01', periodEnd: '2024-12-31', currency: 'USD', revenue: 100, netIncome: 0, eps: null, sources: [{ metric: 'revenue', url: filingUrl('0000123456'), filed: '2025-02-01' }] }] }

describe('SEC annual facts', () => {
  it('matches share classes exactly and never guesses from a prefix', () => {
    const index = { 0: { ticker: 'BRK-B', cik_str: 123456, title: 'Example' } }
    expect(resolveSecTicker(index, 'BRK.B')?.cik).toBe('0000123456')
    expect(resolveSecTicker(index, 'BRK')).toBeNull()
    expect(resolveSecTicker({ ...index, 1: index[0] }, 'BRK-B')).toBeNull()
  })
  it('excludes quarterly and future facts while preserving zero earnings', () => {
    const raw = facts({ USD: [annual(100), annual(30, { start: '2024-10-01', form: '10-Q' }), annual(999, { filed: '2027-01-01' })] }, { USD: [annual(0)] })
    expect(parseSecYears(raw, sec.cik, now)).toMatchObject([{ revenue: 100, netIncome: 0, eps: null, currency: 'USD', year: '2024' }])
  })
  it('selects restatements by filing date, not the reporting fiscal-year label', () => {
    const raw = facts({ USD: [annual(100, { fy: 2024 }), annual(110, { fy: 2025, filed: '2026-02-01' })] })
    const years = parseSecYears(raw, sec.cik, now)
    expect(years[0]).toMatchObject({ year: '2024', revenue: 110 })
    expect(years[0].sources[0].filed).toBe('2026-02-01')
  })
  it('never mixes currencies into one annual result', () => {
    expect(parseSecYears(facts({ USD: [annual(100)] }, { EUR: [annual(20)] }), sec.cik, now)).toEqual([])
  })
  it('accepts standard IFRS annual data and its actual currency', () => {
    const raw = { facts: { 'ifrs-full': { Revenue: { units: { CNY: [annual(100, { form: '20-F' })] } }, ProfitLoss: { units: { CNY: [annual(-5, { form: '20-F' })] } } } } }
    expect(parseSecYears(raw, sec.cik, now)[0]).toMatchObject({ revenue: 100, netIncome: -5, currency: 'CNY' })
  })
  it('retains separate reporting periods and does not combine different starts', () => {
    const raw = facts({ USD: [annual(100)] }, { USD: [annual(20, { start: '2023-12-25' })] })
    expect(parseSecYears(raw, sec.cik, now).find(y => y.revenue === 100)?.netIncome).toBeNull()
  })
})

describe('partial snapshots', () => {
  it('keeps company financials when the price provider is not configured', async () => {
    const fetcher = vi.fn()
    const result = await loadSnapshot('FALLBACK', undefined, { sec: async () => sec, fetcher: fetcher as typeof fetch, refresh: true, now })
    expect(fetcher).not.toHaveBeenCalled()
    expect(result.history.error).toBeTruthy()
    expect(result.profile.source).toBe('SEC')
    expect(result.income.source).toBe('SEC')
    expect(result.filings?.years[0].netIncome).toBe(0)
  })
  it('keeps valid provider sections while replacing only unavailable SEC-compatible sections', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify(String(input).includes('/profile?') ? [{ companyName: 'Provider Name', price: 50 }] : { 'Error Message': 'Subscription required' }), { status: String(input).includes('/profile?') ? 200 : 403 }))
    const result = await loadSnapshot('PARTIAL', 'key', { fetcher: fetcher as typeof fetch, sec: async () => sec, refresh: true, now })
    expect(result.profile.source).toBe('FMP')
    expect(result.income.source).toBe('SEC')
    expect(result.ratios.error).toContain('403')
    expect(result.history.data).toBeUndefined()
  })
  it('returns an honest empty snapshot if both providers fail', async () => {
    const result = await loadSnapshot('NOHIT', undefined, { sec: async () => { throw new Error('No exact SEC ticker match') }, refresh: true, now })
    expect(result.symbol).toBe('NOHIT')
    expect(result.providerErrors?.sec).toContain('No exact')
    expect(result.filings).toBeUndefined()
  })
  it('does not call the fallback or repeat provider requests for a complete cached snapshot', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify([{ companyName: 'Complete', revenue: 100, close: 50 }]), { status: 200 }))
    const fallback = vi.fn(async () => sec)
    const first = await loadSnapshot('COMPLETE', 'key', { fetcher: fetcher as typeof fetch, sec: fallback, refresh: true, now })
    const second = await loadSnapshot('COMPLETE', 'key', { fetcher: fetcher as typeof fetch, sec: fallback, now })
    expect(fallback).not.toHaveBeenCalled()
    expect(fetcher).toHaveBeenCalledTimes(6)
    expect(second).toBe(first)
  })
  it('redacts the API key from provider error messages', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ 'Error Message': 'bad super-secret-key' }), { status: 403 }))
    const result = await loadSnapshot('REDACT', 'super-secret-key', { fetcher: fetcher as typeof fetch, sec: async () => { throw new Error('Unavailable') }, refresh: true, now })
    expect(JSON.stringify(result)).not.toContain('super-secret-key')
  })
})

describe('company-research citations', () => {
  const url = 'https://example.com/investors/report'
  const report = { companyName: 'Example', business: 'Business summary', facts: [{ text: 'Reported revenue', sourceUrl: url, asOf: '2024' }], news: [], assessments: ['May grow'], risks: ['Competition'], missingData: [] }
  it('keeps sourced facts separate from assessments', () => {
    const checked = verifyCompanyReport(report, [url])
    expect(checked.facts).toHaveLength(1)
    expect(checked.assessments).toEqual(['May grow'])
  })
  it('omits invented citation URLs and unsupported business conclusions', () => {
    const checked = verifyCompanyReport(report, ['https://different.example/report'])
    expect(checked.facts).toEqual([])
    expect(checked.business).toBe('')
    expect(checked.assessments).toEqual([])
    expect(checked.missingData.length).toBeGreaterThan(0)
  })
  it('rejects executable or credential-bearing source URLs', () => {
    for (const sourceUrl of ['javascript:alert(1)', 'https://user:password@example.com/report']) {
      expect(verifyCompanyReport({ ...report, facts: [{ ...report.facts[0], sourceUrl }] }, [sourceUrl]).facts).toEqual([])
    }
  })
})
