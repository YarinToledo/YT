import { describe, expect, it } from 'vitest'
import { DataError, type CatalogEntry, type Quote } from '../_shared/sec.ts'
import { fmpQuoteResult, handleResearch, makeCache, secStatusError, type ResearchDeps } from './run.ts'

const CATALOG: CatalogEntry[] = [
  { cik: '0000320193', name: 'Apple Inc.', ticker: 'AAPL', exchange: 'Nasdaq' },
  { cik: '0000789019', name: 'MICROSOFT CORP', ticker: 'MSFT', exchange: 'Nasdaq' },
  { cik: '0001652044', name: 'Alphabet Inc.', ticker: 'GOOGL', exchange: 'Nasdaq' },
]
const QUOTE: Quote = { available: true, symbol: 'AAPL', price: 200, asOf: '2026-12-15T15:00:00.000Z', source: 'FMP' } as unknown as Quote
let parsed = 0
const req = (body: unknown, signedIn = true, method = 'POST') => ({
  method, signedIn: async () => signedIn, body: async () => { parsed++; if (body instanceof Error) throw body; return body },
})
function deps(over: Partial<ResearchDeps> = {}) {
  const calls: string[] = []
  const d: ResearchDeps = {
    catalog: async () => { calls.push('catalog'); return CATALOG },
    company: async chosen => { calls.push(`company:${chosen.cik}:${chosen.ticker}`); return { name: chosen.name, cik: chosen.cik } },
    quote: async symbol => { calls.push(`quote:${symbol}`); return { ...QUOTE, symbol } as Quote },
    ...over,
  }
  return { d, calls }
}

describe('research handler', () => {
  it('a wrong method is 405 and signed-out is 401, before the body is read or anything is fetched', async () => {
    parsed = 0
    const { d, calls } = deps()
    expect((await handleResearch(req({ search: 'apple' }, true, 'GET'), d)).status).toBe(405)
    expect((await handleResearch(req({ search: 'apple' }, false, 'GET'), d)).status).toBe(405) // method before sign-in
    expect(await handleResearch(req({ search: 'apple' }, false), d)).toEqual({ status: 401, body: { error: 'Sign in required' } })
    expect(parsed).toBe(0)
    expect(calls).toEqual([])
  })
  it('a blank or overlong search answers no results without loading the catalog', async () => {
    const { d, calls } = deps()
    expect((await handleResearch(req({ search: '   ' }), d)).body).toEqual({ results: [] })
    expect((await handleResearch(req({ search: 'x'.repeat(101) }), d)).body).toEqual({ results: [] })
    expect(calls).toEqual([])
  })
  it('refuses a bad company selection before any fetch, and one not in the catalog with 404', async () => {
    const { d, calls } = deps()
    for (const company of [{ cik: '320193', ticker: 'AAPL' }, { cik: '0000320193', ticker: 'A$PL' }, { cik: '0000320193' }]) {
      expect((await handleResearch(req({ company }), d)).status).toBe(400)
    }
    expect(calls).toEqual([])
    expect(await handleResearch(req({ company: { cik: '0000320193', ticker: 'MSFT' } }), d))
      .toEqual({ status: 404, body: { error: 'not_found', message: 'The selected company is not in the official list. Search and select it again.' } })
    expect(calls).toEqual(['catalog'])
  })
  it('a price failure keeps the company and reports the price as unavailable', async () => {
    const { d } = deps({ quote: async () => { throw new Error('boom') } })
    const r = await handleResearch(req({ company: { cik: '0000320193', ticker: 'aapl' } }), d)
    expect(r.status).toBe(200)
    expect(r.body.quote).toEqual({ available: false, reason: 'quote_unavailable', message: 'boom' })
  })
  it('a DataError keeps its code and status; any other error is a generic 502', async () => {
    const sec = deps({ catalog: async () => { throw new DataError('SEC down', 'sec_unavailable', 429) } })
    expect(await handleResearch(req({ search: 'apple' }), sec.d)).toEqual({ status: 429, body: { error: 'sec_unavailable', message: 'SEC down' } })
    const other = deps({ catalog: async () => { throw new TypeError('x is undefined') } })
    expect(await handleResearch(req({ search: 'apple' }), other.d)).toEqual({ status: 502, body: { error: 'data_error', message: 'The data did not load. Try again later.' } })
  })
  it('an unknown or unreadable body is a 400', async () => {
    const { d } = deps()
    for (const body of [{}, null, { other: 1 }, new Error('bad json')]) expect((await handleResearch(req(body), d)).status).toBe(400)
  })
  it('snapshot: search, company with its price, and the calls each makes', async () => {
    const out: Record<string, unknown> = {}
    for (const [name, body] of [['search', { search: ' alphabet ' }], ['company', { company: { cik: '0000320193', ticker: 'aapl' } }]] as const) {
      const { d, calls } = deps()
      out[name] = { ...(await handleResearch(req(body), d)), calls }
    }
    expect(out).toMatchSnapshot()
  })
})

describe('secStatusError and fmpQuoteResult', () => {
  it('maps SEC statuses: 429 stays 429, everything else is 502, both sec_unavailable', () => {
    expect(secStatusError(429)).toMatchObject({ code: 'sec_unavailable', status: 429 })
    expect(secStatusError(500)).toMatchObject({ code: 'sec_unavailable', status: 502 })
    expect(secStatusError(404).message).toContain('(404)')
  })
  it('maps an FMP failure to quota_exceeded on 429 or a limit message, else quote_unavailable', () => {
    expect(fmpQuoteResult('AAPL', 429, null)).toMatchObject({ available: false, reason: 'quota_exceeded' })
    expect(fmpQuoteResult('AAPL', 403, { 'Error Message': 'Limit Reach' })).toMatchObject({ available: false, reason: 'quota_exceeded' })
    expect(fmpQuoteResult('AAPL', 500, null)).toMatchObject({ available: false, reason: 'quote_unavailable' })
  })
})

describe('makeCache', () => {
  it('reuses a value until it expires, shares one load between concurrent callers, and drops the oldest past the cap', async () => {
    let t = 0, loads = 0
    const cache = makeCache(() => t, 2)
    const load = async () => ++loads
    const [a, b] = await Promise.all([cache('k', 100, load), cache('k', 100, load)])
    expect([a, b, loads]).toEqual([1, 1, 1])
    t = 99; expect(await cache('k', 100, load)).toBe(1)
    t = 100; expect(await cache('k', 100, load)).toBe(2)
    await cache('x', 1000, load); await cache('y', 1000, load) // cap 2: 'k' is dropped
    expect(await cache('k', 1000, load)).toBe(5)
  })
  it('a failed load is not kept', async () => {
    const cache = makeCache(() => 0)
    await expect(cache('k', 100, async () => { throw new Error('no') })).rejects.toThrow('no')
    expect(await cache('k', 100, async () => 7)).toBe(7)
  })
})
