import { describe, expect, it } from 'vitest'
import { bollinger, dayAfter, gapSetup, recentMovers, scanStrategies, scmSetup, scrSetup, scSwing } from './strategyScan'
import type { Bar } from './indicators'

/** 30 quiet sessions at `p` with volume `v`, then the given bars. */
function series(p: number, v: number, tail: Partial<Bar>[]): Bar[] {
  const base: Bar[] = Array.from({ length: 30 }, (_, i) => ({ date: `2026-10-${String(i + 1).padStart(2, '0')}`, open: p, high: p * 1.01, low: p * 0.99, close: p, volume: v }))
  return [...base, ...tail.map((b, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, open: p, high: p, low: p, close: p, volume: v, ...b }))]
}

describe('SC Swing', () => {
  it('finds a +70% day followed by an inside bar and builds entry, stop and target', () => {
    const bars = series(5, 400_000, [{ open: 5.2, high: 9, low: 5.1, close: 8, volume: 5_000_000 }, { open: 8, high: 8.6, low: 7.4, close: 8.2, volume: 2_000_000 }])
    const h = scSwing('ABC', null, bars, 3)!
    expect(h.pass).toBe(true)
    expect(h.daysSince).toBe(1)
    expect(h.levels).toEqual({ entry: 8.61, stop: 7.39, target: 12.27, rr: 3 })
  })
  it('fails the inside-bar check when the next day breaks the range', () => {
    const bars = series(5, 400_000, [{ open: 5.2, high: 9, low: 5.1, close: 8, volume: 5_000_000 }, { high: 9.5, low: 7.4, close: 9 }])
    expect(scSwing('ABC', null, bars)!.checks.find(c => c.key.startsWith('Inside'))!.pass).toBe(false)
  })
})

describe('day after and same-day screens', () => {
  it('day after: +25% close above $10 on 3× volume, up to two sessions back', () => {
    const bars = series(20, 1e6, [{ open: 21, high: 27, low: 20.5, close: 26, volume: 5e6 }, { close: 25 }, { close: 24 }])
    const h = dayAfter('XYZ', null, bars)!
    expect(h.pass).toBe(true)
    expect(h.daysSince).toBe(2)
    expect(dayAfter('XYZ', null, series(20, 1e6, [{ close: 26, volume: 5e6 }, { close: 25 }, { close: 24 }, { close: 24 }]))).toBeNull()
  })
  it('gap: opens ≥5% up and grades the lesson filters', () => {
    const h = gapSetup('G', null, series(20, 1e6, [{ open: 23, high: 24, low: 22.5, close: 23.5, volume: 3e6 }]))!
    expect(h.checks.map(c => c.pass)).toEqual([true, true, false, true])  // 15% gap is outside 5–10%
  })
  it('SCM and SCR screen small caps by run, price and volume', () => {
    const bars = series(3, 200_000, [{ open: 3.2, high: 4.5, low: 3.1, close: 4.1, volume: 3_000_000 }])
    expect(scmSetup('S', null, bars)!.pass).toBe(true)    // +50% high, 15× volume
    expect(scrSetup('S', null, bars)!.pass).toBe(true)
    expect(scmSetup('S', null, series(3, 200_000, [{ high: 3.9, close: 3.6, volume: 3e6 }]))).toBeNull() // +30% < 40%
  })
})

describe('Bollinger and helpers', () => {
  it('computes 2.1 standard deviation bands', () => {
    const bb = bollinger([...Array(19).fill(10), 12])!
    expect(bb.mid).toBeCloseTo(10.1)
    expect(bb.upper - bb.mid).toBeCloseTo(2.1 * Math.sqrt((19 * 0.01 + 1.9 ** 2) / 20))
  })
  it('remembers recent big movers and scans every strategy', () => {
    const mover = series(5, 400_000, [{ open: 5.2, high: 9, low: 5.1, close: 8, volume: 5_000_000 }, { open: 8, high: 8.6, low: 7.4, close: 8.2, volume: 2e6 }])
    const quiet = series(50, 1e6, [{}])
    expect(recentMovers([{ symbol: 'M', bars: mover }, { symbol: 'Q', bars: quiet }])).toEqual(['M'])
    const hits = scanStrategies([{ symbol: 'M', name: null, bars: mover }, { symbol: 'Q', name: null, bars: quiet }])
    expect(hits.map(h => h.strategy).sort()).toEqual(['dayAfter', 'scSwing'])
  })
})
