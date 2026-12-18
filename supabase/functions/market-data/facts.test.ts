import { describe, expect, it, vi } from 'vitest'
import { loadFacts, resetFactsCache, takeFactsSlot } from './facts.ts'

const NOW = Date.parse('2026-12-18T15:00:00Z')
const H = 3600_000
const profile = (s: string) => [{ symbol: s, companyName: `${s} Inc`, price: 50, sector: 'Technology', marketCap: 1e12 }]
const income = [{ fiscalYear: '2026', epsDiluted: 7.5 }, { fiscalYear: '2025', epsDiluted: 6 }]
const fmp = () => vi.fn(async (u: URL | string) => Response.json(String(u).includes('/profile') ? profile(new URL(String(u)).searchParams.get('symbol')!) : income))
const run = (syms: unknown[], f: ReturnType<typeof vi.fn>, now = NOW, sec = vi.fn(async () => { throw new Error('no sec') })) =>
  loadFacts(syms, 'k', { fetcher: f as unknown as typeof fetch, sec, now })

describe('loadFacts (batched company facts)', () => {
  it('returns name, price, EPS, sector and size with two FMP calls per symbol, not six', async () => {
    resetFactsCache()
    const f = fmp()
    const out = await run(['AAPL', 'MSFT'], f)
    expect(out.AAPL).toMatchObject({ name: 'AAPL Inc', price: 50, eps: 7.5, epsYear: '2026', sector: 'Technology', cap: 1e12 })
    expect(f).toHaveBeenCalledTimes(4)
  })

  it('refuses redirects on every FMP call', async () => {
    resetFactsCache()
    const f = fmp()
    await run(['AAPL'], f)
    for (const c of f.mock.calls) expect(c[1]).toMatchObject({ redirect: 'error' })
  })

  it('takes at most eight valid symbols and drops junk', async () => {
    resetFactsCache()
    const f = fmp()
    const out = await run([...Array.from({ length: 10 }, (_, i) => `S${i}`), 'bad sym', 7], f)
    expect(Object.keys(out)).toHaveLength(8)
    expect(f).toHaveBeenCalledTimes(16)
  })

  it('serves a repeat from the cache: price for an hour, EPS for a day', async () => {
    resetFactsCache()
    const f = fmp()
    await run(['AAPL'], f)
    await run(['AAPL'], f, NOW + 30 * 60_000)
    expect(f).toHaveBeenCalledTimes(2)
    await run(['AAPL'], f, NOW + 2 * H)
    expect(f).toHaveBeenCalledTimes(3)
    expect(String(f.mock.calls[2][0])).toContain('/profile')
    await run(['AAPL'], f, NOW + 25 * H)
    expect(f).toHaveBeenCalledTimes(5)
  })

  it('falls back to SEC for name and EPS when FMP has none, and remembers an empty answer for ten minutes only', async () => {
    resetFactsCache()
    const f = vi.fn(async () => Response.json({ 'Error Message': 'not in plan' }, { status: 403 }))
    const sec = vi.fn(async () => ({ cik: '1', name: 'Apple Inc.', symbol: 'AAPL', fetchedAt: '', url: '', years: [{ year: '2026', eps: 7.4 }] }))
    const out = await run(['AAPL'], f, NOW, sec as never)
    expect(out.AAPL).toMatchObject({ name: 'Apple Inc.', eps: 7.4, epsYear: '2026', price: null, source: { profile: null, eps: 'SEC' } })
    const g = vi.fn(async () => Response.json([], { status: 500 }))
    const out2 = await loadFacts(['ZZZZ'], 'k', { fetcher: g as unknown as typeof fetch, sec: vi.fn(async () => { throw new Error('x') }), now: NOW })
    expect(out2.ZZZZ).toMatchObject({ name: null, price: null, eps: null })
    await loadFacts(['ZZZZ'], 'k', { fetcher: g as unknown as typeof fetch, sec: vi.fn(async () => { throw new Error('x') }), now: NOW + 1000 })
    expect(g).toHaveBeenCalledTimes(2)
    await loadFacts(['ZZZZ'], 'k', { fetcher: g as unknown as typeof fetch, sec: vi.fn(async () => { throw new Error('x') }), now: NOW + 11 * 60_000 })
    expect(g).toHaveBeenCalledTimes(4)
  })

  it('skips FMP entirely without a key and still answers from SEC', async () => {
    resetFactsCache()
    const f = vi.fn()
    const sec = vi.fn(async () => ({ cik: '1', name: 'Apple Inc.', symbol: 'AAPL', fetchedAt: '', url: '', years: [{ year: '2026', eps: 7.4 }] }))
    const out = await loadFacts(['AAPL'], '', { fetcher: f as unknown as typeof fetch, sec: sec as never, now: NOW })
    expect(f).not.toHaveBeenCalled()
    expect(out.AAPL).toMatchObject({ eps: 7.4, source: { eps: 'SEC' } })
  })

  it('never puts the key in a returned value', async () => {
    resetFactsCache()
    const f = vi.fn(async (u: URL | string) => Response.json({ 'Error Message': `bad key ${new URL(String(u)).searchParams.get('apikey')}` }, { status: 401 }))
    const out = await loadFacts(['AAPL'], 'secret-key-123', { fetcher: f as unknown as typeof fetch, sec: vi.fn(async () => { throw new Error('x') }), now: NOW })
    expect(JSON.stringify(out)).not.toContain('secret-key-123')
  })
  it('dates each answer by its data, not by the request: a cached price keeps the time it was fetched', async () => {
    resetFactsCache()
    const f = fmp()
    const first = await run(['AAPL'], f)
    expect(first.AAPL.at).toBe(new Date(NOW).toISOString())
    const cached = await run(['AAPL'], f, NOW + 30 * 60_000)
    expect(cached.AAPL.at).toBe(new Date(NOW).toISOString())
    // The price is fetched again after an hour, the EPS is still from NOW: the answer carries the older time.
    const mixed = await run(['AAPL'], f, NOW + 2 * H)
    expect(mixed.AAPL.at).toBe(new Date(NOW).toISOString())
  })

  it('sends one set of FMP calls for identical requests that run at the same time', async () => {
    resetFactsCache()
    const f = fmp()
    await Promise.all([run(['AAPL'], f), run(['AAPL'], f), run(['aapl'], f)])
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('remembers a symbol with no data, so repeating junk symbols does not reach FMP again', async () => {
    resetFactsCache()
    const f = vi.fn(async () => Response.json([]))
    const junk = Array.from({ length: 8 }, (_, i) => `FAKE${i}`)
    await run(junk, f)
    expect(f).toHaveBeenCalledTimes(16)
    for (let i = 1; i <= 5; i++) await run(junk, f, NOW + i * 1000)
    expect(f).toHaveBeenCalledTimes(16)
  })
})

describe('takeFactsSlot (per-user rate limit)', () => {
  it('allows twelve requests per user in ten minutes, counts users apart, and frees slots as they age out', () => {
    resetFactsCache()
    for (let i = 0; i < 12; i++) expect(takeFactsSlot('u1', NOW + i)).toBe(true)
    expect(takeFactsSlot('u1', NOW + 100)).toBe(false)
    expect(takeFactsSlot('u2', NOW + 100)).toBe(true)
    expect(takeFactsSlot('u1', NOW + 10 * 60_000 + 1)).toBe(true)
  })

  it('refuses a request with no user id', () => {
    resetFactsCache()
    expect(takeFactsSlot('', NOW)).toBe(false)
  })
})
