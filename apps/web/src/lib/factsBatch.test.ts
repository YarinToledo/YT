import { describe, expect, it } from 'vitest'
import { FACTS_PER_REQUEST, factsChunks, parseFactsReply } from './factsBatch'

describe('factsChunks (market-data facts route, PR #138)', () => {
  it('sends at most eight symbols per request', () => {
    const syms = Array.from({ length: 19 }, (_, i) => `S${i}`)
    const chunks = factsChunks(syms)
    expect(FACTS_PER_REQUEST).toBe(8)
    expect(chunks.map(c => c.length)).toEqual([8, 8, 3])
    expect(chunks.flat()).toEqual(syms)
  })
  it('upper-cases, drops duplicates and invalid symbols', () => {
    expect(factsChunks(['aapl', 'AAPL', ' msft ', 'bad symbol!', '', 'brk.b'])).toEqual([['AAPL', 'MSFT', 'BRK.B']])
  })
  it('no symbols, no requests', () => {
    expect(factsChunks([])).toEqual([])
  })
})

describe('parseFactsReply', () => {
  const f = { name: 'Apple', price: 200, eps: 6.1, epsYear: '2025', sector: 'Technology', cap: 3e12, at: '2026-12-18T00:00:00Z', source: { profile: 'FMP', eps: 'SEC' } }
  it('keeps the fields the screens use, keyed by symbol', () => {
    expect(parseFactsReply({ facts: { AAPL: f } })).toEqual({
      AAPL: { name: 'Apple', price: 200, eps: 6.1, epsYear: '2025', sector: 'Technology', cap: 3e12, at: '2026-12-18T00:00:00Z' },
    })
  })
  it('a missing or non-number value becomes null, never a made-up number', () => {
    const out = parseFactsReply({ facts: { X: { ...f, price: 'n/a', eps: undefined, cap: Number.NaN } } })
    expect(out?.X).toMatchObject({ price: null, eps: null, cap: null })
  })
  it('a reply without a facts object is null, so the caller falls back to the old route', () => {
    expect(parseFactsReply({ error: 'Unknown request' })).toBeNull()
    expect(parseFactsReply(null)).toBeNull()
    expect(parseFactsReply({ facts: [] })).toBeNull()
  })
})
