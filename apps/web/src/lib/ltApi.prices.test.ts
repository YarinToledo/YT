import { describe, expect, it, vi } from 'vitest'

// loadPrices with more than 30 stale symbols: every one must be quoted (fetchQuotes splits the requests). Review F4.
const h = vi.hoisted(() => {
  const store = new Map<string, string>()
  ;(globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v) },
    removeItem: (k: string) => { store.delete(k) },
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size },
  }
  const calls: string[][] = []
  const query: Record<string, unknown> = {}
  for (const m of ['select', 'in', 'gte', 'order']) query[m] = () => query
  query.limit = async () => ({ data: [], error: null })
  const supabase = {
    from: () => query,
    functions: {
      invoke: async (_fn: string, opts: { body: { symbols: string[] } }) => {
        calls.push(opts.body.symbols)
        // Like the real market-data function: at most 30 symbols are priced per request.
        return { data: { quotes: opts.body.symbols.slice(0, 30).map(s => ({ symbol: s, price: 100, change: 1, changePct: 1 })) }, error: null }
      },
    },
  }
  return { calls, supabase }
})
vi.mock('./data', () => ({ isDemo: false, supabase: h.supabase }))

import { loadPrices } from './ltApi'

describe('loadPrices', () => {
  it('quotes every stale symbol, also past 30 (no cap before fetchQuotes)', async () => {
    const syms = Array.from({ length: 35 }, (_, i) => `S${String.fromCharCode(65 + (i % 26))}${i}`.slice(0, 5))
    const { prices, error } = await loadPrices(syms, '2026-12-01')
    expect(error).toBeNull()
    expect(Object.keys(prices).length).toBe(35)
    expect(Object.values(prices).every(p => p.src === 'quote' && p.price === 100)).toBe(true)
    expect(h.calls.map(c => c.length)).toEqual([30, 5])
  })
})
