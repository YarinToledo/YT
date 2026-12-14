import { describe, expect, it } from 'vitest'
import { secLimited, filingsMessage, filingUrl, LOOKBACK_DAYS, newFilings, parseRecent, seenCutoff, seenRows, type FoundFiling } from './filings.ts'
import { MODE_CALLERS, parseRequest } from './jobs.ts'

const TODAY = '2026-12-14'
const recent = (rows: [string, string, string, string?, string?][]) => ({
  cik: '320193',
  filings: { recent: {
    accessionNumber: rows.map(r => r[0]), form: rows.map(r => r[1]), filingDate: rows.map(r => r[2]),
    primaryDocument: rows.map(r => r[3] ?? ''), items: rows.map(r => r[4] ?? ''),
  } },
})

describe('parseRecent', () => {
  it('keeps the reported forms with a valid accession and date; reads 8-K items and a safe document name', () => {
    const out = parseRecent(recent([
      ['0000320193-26-000101', '8-K', '2026-12-12', 'aapl-8k.htm', '2.02,9.01'],
      ['0000320193-26-000100', '4', '2026-12-12', 'form4.xml'],
      ['0000320193-26-000099', '10-Q', '2026-11-01', '../evil.htm'],
      ['bad', '10-K', '2026-12-12'],
      ['0000320193-26-000098', '10-K', 'soon'],
    ]))
    expect(out).toEqual([
      { accession: '0000320193-26-000101', form: '8-K', filed: '2026-12-12', doc: 'aapl-8k.htm', items: ['2.02', '9.01'] },
      { accession: '0000320193-26-000099', form: '10-Q', filed: '2026-11-01', doc: null, items: [] },
    ])
    expect(parseRecent(null)).toEqual([])
    expect(parseRecent({ filings: {} })).toEqual([])
  })
})

describe('newFilings', () => {
  const all = parseRecent(recent([
    ['0000320193-26-000103', '10-Q', '2026-12-14'], ['0000320193-26-000102', '8-K', '2026-12-11'], ['0000320193-26-000101', '8-K', '2026-12-10'],
    ['0000320193-26-000100', '10-K', '2026-10-30'],
  ]))
  it(`only filings of the last ${LOOKBACK_DAYS} days not sent yet, oldest first (a first run does not flood the chat)`, () => {
    expect(newFilings(all, new Set(), TODAY).map(f => f.accession)).toEqual(['0000320193-26-000102', '0000320193-26-000103'])
    expect(newFilings(all, new Set(['0000320193-26-000103']), TODAY).map(f => f.accession)).toEqual(['0000320193-26-000102'])
  })
})

describe('message and rows', () => {
  const f: FoundFiling = { accession: '0000320193-26-000101', form: '8-K', filed: '2026-12-12', doc: 'aapl-8k.htm', items: ['2.02', '9.99'], symbol: 'AAPL', cik: '0000320193' }
  it('links the EDGAR document (or the filing index) built from checked parts', () => {
    expect(filingUrl(f.cik, f)).toBe('https://www.sec.gov/Archives/edgar/data/320193/000032019326000101/aapl-8k.htm')
    expect(filingUrl(f.cik, { ...f, doc: null })).toBe('https://www.sec.gov/Archives/edgar/data/320193/000032019326000101/0000320193-26-000101-index.htm')
  })
  it('one Hebrew message: symbol, form, date, named 8-K items, and that it is not a recommendation', () => {
    const [m] = filingsMessage([f])
    expect(m).toContain('<b>AAPL</b> · 8-K · 2026-12-12 · 2.02 תוצאות כספיות, 9.99')
    expect(m).toContain('לא המלצה')
    expect(filingsMessage([])).toEqual([])
  })
  it('stores the accession with its company, and prunes after 180 days', () => {
    expect(seenRows([f])).toEqual([{ accession: f.accession, cik: f.cik, symbol: 'AAPL', form: '8-K', filed: '2026-12-12' }])
    expect(seenCutoff(TODAY)).toBe('2026-06-17')
  })
})

describe('mode', () => {
  it('filings is cron-only and takes dryRun', () => {
    expect(MODE_CALLERS.filings).toEqual(['cron'])
    expect(parseRequest({ mode: 'filings' })).toEqual({ ok: true, req: { mode: 'filings', dryRun: false } })
    expect(parseRequest({ mode: 'filings', dryRun: true })).toEqual({ ok: true, req: { mode: 'filings', dryRun: true } })
    expect(parseRequest({ mode: 'filings', dryRun: 'yes' }).ok).toBe(false)
  })
})

describe('secLimited', () => {
  it('429 and 403 stop the run; other failures only skip a company', () => {
    expect(secLimited(429)).toBe(true)
    expect(secLimited(403)).toBe(true)
    expect(secLimited(404)).toBe(false)
    expect(secLimited(500)).toBe(false)
    expect(secLimited(200)).toBe(false)
  })
})

