import { beforeEach, describe, expect, it, vi } from 'vitest'

// The market-data function prices at most 30 symbols per request; the stub enforces that like the real one (slice).
const h = vi.hoisted(() => {
  const store = new Map<string, string>()
  ;(globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v) },
    removeItem: (k: string) => { store.delete(k) },
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size },
  }
  const state = { calls: [] as string[][], failWhen: (_syms: string[]) => false as boolean, priceOf: (s: string): unknown => s.length * 10 }
  const invoke = async (_fn: string, opts: { body: { symbols: string[] } }) => {
    const syms = opts.body.symbols
    state.calls.push(syms)
    if (state.failWhen(syms)) return { data: null, error: new Error('Edge Function returned a non-2xx status code') }
    return { data: { quotes: syms.slice(0, 30).map(s => ({ symbol: s, price: state.priceOf(s), change: 1, changePct: 0.5 })) }, error: null }
  }
  return { store, state, invoke }
})
vi.mock('./data', () => ({ isDemo: false, supabase: { functions: { invoke: h.invoke } } }))

import { chunk, fetchQuotes, QUOTES_PER_REQUEST } from './market'

const syms = (n: number, prefix = 'S') => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`)

beforeEach(() => {
  h.store.clear()
  h.state.calls = []
  h.state.failWhen = () => false
  h.state.priceOf = s => s.length * 10
})

describe('fetchQuotes chunking (market-data accepts at most 30 symbols per request)', () => {
  it('splits into chunks of at most 30', () => {
    expect(QUOTES_PER_REQUEST).toBe(30)
    expect(chunk(syms(61), 30).map(c => c.length)).toEqual([30, 30, 1])
    expect(chunk([], 30)).toEqual([])
  })

  it.each([31, 60, 61])('prices all %i symbols', async n => {
    const list = syms(n)
    const q = await fetchQuotes(list)
    expect(Object.keys(q)).toEqual(list)
    for (const s of list) expect(q[s].price).toBe(s.length * 10)
    expect(h.state.calls.every(c => c.length <= 30)).toBe(true)
    expect(h.state.calls.length).toBe(Math.ceil(n / 30))
    expect(h.state.calls.flat().sort()).toEqual([...list].sort())
  })

  it('stamps every quote of one call with the same request time', async () => {
    const before = Date.now()
    const q = await fetchQuotes(syms(61))
    const ats = new Set(Object.values(q).map(x => x.at))
    expect(ats.size).toBe(1)
    expect([...ats][0]).toBeGreaterThanOrEqual(before)
  })

  it('marks only the failing chunk\'s symbols failed', async () => {
    const list = syms(61)
    h.state.failWhen = c => c.includes('S31') // the second chunk: S31..S60
    const before = Date.now()
    const q = await fetchQuotes(list)
    for (const s of list.slice(0, 30).concat(list.slice(60))) { expect(q[s].price).toBe(s.length * 10); expect(q[s].error).toBeUndefined() }
    for (const s of list.slice(30, 60)) {
      expect(q[s].price).toBeNull() // never 0
      expect(q[s].error).toBeTruthy()
      expect(q[s].at).toBeUndefined() // a failed chunk is not a retrieval
    }
    expect(Object.values(q).some(x => (x.at ?? 0) >= before)).toBe(true)
    // The failed symbols are not cached, so the next call asks for them again (and only them).
    h.state.failWhen = () => false
    h.state.calls = []
    const again = await fetchQuotes(list)
    expect(h.state.calls).toEqual([list.slice(30, 60)])
    for (const s of list) expect(again[s].price).toBe(s.length * 10)
  })

  it('keeps a last good cached price for a failed chunk, with its old time and the error', async () => {
    const list = syms(31)
    const first = await fetchQuotes(list)
    h.state.failWhen = c => c.includes('S31')
    const q = await fetchQuotes(list, true)
    expect(q.S31).toMatchObject({ price: first.S31.price, at: first.S31.at })
    expect(q.S31.error).toBeTruthy()
    expect(q.S1.error).toBeUndefined()
  })

  it('throws when every chunk fails, as a single failed request does', async () => {
    h.state.failWhen = () => true
    await expect(fetchQuotes(syms(61))).rejects.toThrow(/non-2xx/)
  })
})

describe('fetchQuotes single-chunk behaviour is unchanged', () => {
  it('one request with the symbols as given', async () => {
    const list = syms(30)
    await fetchQuotes(list)
    expect(h.state.calls).toEqual([list])
  })

  it('answers from the cache without a request, keeping the original at', async () => {
    const first = await fetchQuotes(['AAA', 'BB'])
    h.state.calls = []
    const second = await fetchQuotes(['AAA', 'BB'])
    expect(h.state.calls).toEqual([])
    expect(second.AAA.at).toBe(first.AAA.at)
    expect(second).toEqual(first)
  })

  it('force requests again and restamps at', async () => {
    const first = await fetchQuotes(['AAA'])
    await new Promise(r => setTimeout(r, 2))
    const second = await fetchQuotes(['AAA'], true)
    expect(h.state.calls.length).toBe(2)
    expect(second.AAA.at!).toBeGreaterThan(first.AAA.at!)
  })

  it('a single failed request still throws', async () => {
    h.state.failWhen = () => true
    await expect(fetchQuotes(['AAA'])).rejects.toThrow()
  })

  it('keeps the last good price when the service returns none for a symbol', async () => {
    const first = await fetchQuotes(['AAA'])
    h.state.priceOf = () => null
    const q = await fetchQuotes(['AAA'], true)
    expect(q.AAA).toEqual(first.AAA)
  })
})
