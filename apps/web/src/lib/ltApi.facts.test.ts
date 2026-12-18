import { beforeEach, describe, expect, it, vi } from 'vitest'

// loadSnapFactsMany: the facts route first (PR #138), a full snapshot per symbol when the route cannot answer.
const h = vi.hoisted(() => {
  const store = new Map<string, string>()
  ;(globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v) },
    removeItem: (k: string) => { store.delete(k) },
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size },
  }
  const state = {
    reply: (_chunk: string[]): Promise<{ data: unknown; error: unknown }> => Promise.resolve({ data: null, error: null }),
    invoked: [] as string[][],
    snapshots: [] as string[],
    snapFails: new Set<string>(),
  }
  const supabase = {
    functions: {
      invoke: (_fn: string, opts: { body: { facts: string[] } }) => { state.invoked.push(opts.body.facts); return state.reply(opts.body.facts) },
    },
  }
  const fetchMarketData = async (s: string) => {
    state.snapshots.push(s)
    if (state.snapFails.has(s)) throw new Error('no snapshot')
    return { profile: { name: `${s} Inc`, price: 50, sector: 'Tech', marketCap: 1e9 }, years: [{ year: '2025', eps: 2 }], fetchedAt: '2026-12-18T00:00:00Z' }
  }
  return { state, supabase, fetchMarketData }
})
vi.mock('./data', () => ({ isDemo: false, supabase: h.supabase }))
vi.mock('./market', () => ({ fetchMarketData: h.fetchMarketData, fetchQuotes: async () => ({}) }))

import { loadSnapFactsMany } from './ltApi'

const factsOf = (chunk: string[]) => Object.fromEntries(chunk.map(s => [s, { name: s, price: 10, eps: 1, epsYear: '2025', sector: 'X', cap: 5, at: 'now' }]))

beforeEach(() => {
  h.state.invoked = []; h.state.snapshots = []; h.state.snapFails = new Set()
})

describe('loadSnapFactsMany', () => {
  it('uses the facts route, eight symbols per request, and no snapshots', async () => {
    h.state.reply = chunk => Promise.resolve({ data: { facts: factsOf(chunk) }, error: null })
    const syms = Array.from({ length: 10 }, (_, i) => `S${i}`)
    const out = await loadSnapFactsMany(syms)
    expect(h.state.invoked.map(c => c.length)).toEqual([8, 2])
    expect(h.state.snapshots).toEqual([])
    expect(Object.keys(out).sort()).toEqual([...syms].sort())
    expect(out.S0.price).toBe(10)
  })

  it('a server without the route (no facts in the reply) falls back to one snapshot per symbol', async () => {
    h.state.reply = () => Promise.resolve({ data: { profile: {} }, error: null })
    const out = await loadSnapFactsMany(['AAPL', 'MSFT'])
    expect(h.state.snapshots).toEqual(['AAPL', 'MSFT'])
    expect(out.AAPL).toMatchObject({ name: 'AAPL Inc', price: 50, eps: 2, epsYear: '2025', sector: 'Tech', cap: 1e9 })
  })

  it('an error reply is never trusted, even when it carries facts: it falls back to snapshots', async () => {
    h.state.reply = chunk => Promise.resolve({ data: { facts: factsOf(chunk) }, error: new Error('400') })
    const out = await loadSnapFactsMany(['NVDA'])
    expect(h.state.snapshots).toEqual(['NVDA'])
    expect(out.NVDA.price).toBe(50)
  })

  it('a thrown request falls back too, and a symbol that fails both ways is left out', async () => {
    h.state.reply = () => Promise.reject(new Error('network'))
    h.state.snapFails = new Set(['BAD'])
    const out = await loadSnapFactsMany(['GOOD', 'BAD'])
    expect(h.state.snapshots).toEqual(['GOOD', 'BAD'])
    expect(Object.keys(out)).toEqual(['GOOD'])
  })
})
