import { describe, expect, it } from 'vitest'
import { annualPctOf, courseValue, fairValue, marginPctOf } from './ltValue'
import { impliedG, reverseDcf } from './ltReverse'
import type { LtInputs, LtSustain, ValueResult } from './ltTypes'

// research's spec (docs/knowledge/reverse-dcf-spec.md, 15.12.2026), section 8. The NVDA case is the lesson's
// (invest-summary, frame 01-50, April 2024 figures), not current data.
const NV = { e: 11.93, g: 0.3514, r: 0.1017, m: 45, p: 762 }

const value = (o: { e: number; p: number; inputs: Partial<LtInputs> }): ValueResult => {
  const v = courseValue({ price: o.p, eps: o.e, inputs: o.inputs as LtInputs })
  if (!v.ok) throw new Error(`calculator: ${v.missing.join(', ')}`)
  return v.value
}
const nvda = (m = NV.m) => value({ e: NV.e, p: NV.p, inputs: { ltgPct: NV.g * 100, waccPct: NV.r * 100, multiple: m } })
const sust = (s: Partial<LtSustain>) => ({ gSust: null, gSustMax: null, ...s }) as LtSustain
const opts = { minMarginPct: 40, checkAt: 'mid' as const }

describe('impliedG: the growth the price implies (reverse DCF in g, closed form)', () => {
  it('NVDA from the lesson: g₀ 18.16%, g₄₀ 26.39%', () => {
    expect(impliedG(NV.e, NV.r, NV.m, NV.p)!).toBeCloseTo(0.1816, 4)
    expect(impliedG(NV.e, NV.r, NV.m, NV.p, 40)!).toBeCloseTo(0.2639, 4)
  })
  it('substituted back, g₀ gives a 0% margin and g₄₀ a 40% margin', () => {
    const g0 = impliedG(NV.e, NV.r, NV.m, NV.p)!, g40 = impliedG(NV.e, NV.r, NV.m, NV.p, 40)!
    expect(marginPctOf(fairValue(NV.e, g0, NV.r, NV.m), NV.p)).toBeCloseTo(0, 6)
    expect(marginPctOf(fairValue(NV.e, g40, NV.r, NV.m), NV.p)).toBeCloseTo(40, 6)
  })
  it('agrees with the implied %/year already shown: (1+r)(1+g)/(1+annual) − 1 = g₀, at M 45, 40 and 25', () => {
    for (const m of [45, 40, 25]) {
      const annual = annualPctOf(NV.e, NV.g, m, NV.p) / 100
      expect((1 + NV.r) * (1 + NV.g) / (1 + annual) - 1, `M ${m}`).toBeCloseTo(impliedG(NV.e, NV.r, m, NV.p)!, 9)
    }
  })
  it('synthetic: E 2, r 10%, M 15, P 30 → exactly 10%', () => {
    expect(impliedG(2, 0.1, 15, 30)!).toBeCloseTo(0.1, 12)
  })
  it('null when an input cannot give a growth: EPS, multiple or price not above 0, or 1 + r not above 0', () => {
    expect(impliedG(0, 0.1, 15, 30)).toBeNull()
    expect(impliedG(-1, 0.1, 15, 30)).toBeNull()
    expect(impliedG(2, 0.1, 0, 30)).toBeNull()
    expect(impliedG(2, 0.1, 15, 0)).toBeNull()
    expect(impliedG(2, -1, 15, 30)).toBeNull()
  })
  it('a growth above 100% is still a number (the display says "above 100%")', () => {
    expect(impliedG(0.05, 0.1, 20, 100)!).toBeCloseTo(1.7631, 4)
  })
})

describe('reverseDcf: the line under the implied %/year', () => {
  it('takes the calculator’s own inputs: g₀ at each exit multiple and g₄₀ at the checked one', () => {
    const r = reverseDcf(nvda(), NV.p, opts)!
    expect(r.g0.mid).toBeCloseTo(0.1816, 4)
    expect(r.g0.low).toBe(r.g0.mid)
    expect(r.g0.high).toBe(r.g0.mid)
    expect(r.gAtMin).toBeCloseTo(0.2639, 4)
    expect(r.analysts).toBe(NV.g)
    expect(r.belowZero).toBe(false)
  })
  it('the range: midpoint of today’s P/E 58 and forward 30 → 25.70% / 16.43% / 10.17%; g₀ falls as the multiple rises', () => {
    const v = value({ e: 762 / 58, p: 762, inputs: { ltgPct: 35.14, waccPct: 10.17, fy1: { avg: 762 / 30, analysts: 20, basis: 'gaap' } as LtInputs['fy1'] } })
    expect(v.multiple).toMatchObject({ low: 30, high: 58 })
    expect(v.multiple.mid).toBeCloseTo(44, 9)
    const r = reverseDcf(v, 762, opts)!
    expect(r.g0.low).toBeCloseTo(0.2570, 4)
    expect(r.g0.mid).toBeCloseTo(0.1643, 4)
    expect(r.g0.high).toBeCloseTo(0.1017, 4)
    // At the multiple equal to today's P/E, the price is fair exactly when EPS grows at r.
    expect(r.g0.high).toBeCloseTo(0.1017, 12)
  })
  it('checkAt picks the multiple g₄₀ is computed at', () => {
    const v = value({ e: 762 / 58, p: 762, inputs: { ltgPct: 35.14, waccPct: 10.17, fy1: { avg: 762 / 30, analysts: 20, basis: 'gaap' } as LtInputs['fy1'] } })
    expect(reverseDcf(v, 762, { minMarginPct: 40, checkAt: 'low' })!.gAtMin).toBeCloseTo(impliedG(762 / 58, 0.1017, 30, 762, 40)!, 12)
  })
  it('above what the company can fund: g₀ 0.1816 against gSust 0.15 → true (0.1816 > 0.17); against 0.17 → false', () => {
    expect(reverseDcf(nvda(), NV.p, { ...opts, sust: sust({ gSust: 0.15 }) })!.aboveSust).toEqual({ v: 0.15, kind: 'gSust' })
    expect(reverseDcf(nvda(), NV.p, { ...opts, sust: sust({ gSust: 0.17 }) })!.aboveSust).toBeNull()
    expect(reverseDcf(nvda(), NV.p, { ...opts, sust: sust({ gSustMax: 0.12 }) })!.aboveSust).toEqual({ v: 0.12, kind: 'max' })
    expect(reverseDcf(nvda(), NV.p, opts)!.aboveSust).toBeNull()
  })
  it('above the revenue history: more than 5 points above gUse, or gUse ≤ 0 while g₀ > 0', () => {
    expect(reverseDcf(nvda(), NV.p, { ...opts, hist: { gUse: 0.10, gBasis: '5y' } })!.aboveHist).toEqual({ g: 0.10, basis: '5y' })
    expect(reverseDcf(nvda(), NV.p, { ...opts, hist: { gUse: 0.15, gBasis: '3y' } })!.aboveHist).toBeNull()
    expect(reverseDcf(nvda(), NV.p, { ...opts, hist: { gUse: -0.02, gBasis: '1y' } })!.aboveHist).toEqual({ g: -0.02, basis: '1y' })
    expect(reverseDcf(nvda(), NV.p, { ...opts, hist: { gUse: null, gBasis: null } })!.aboveHist).toBeNull()
  })
  it('a price that implies falling earnings is marked', () => {
    // E 2, r 10%, M 15, P 15: fair at g 0 is 18.6, above the price, so g₀ < 0.
    const r = reverseDcf(value({ e: 2, p: 15, inputs: { ltgPct: 5, waccPct: 10, multiple: 15 } }), 15, opts)!
    expect(r.g0.mid).toBeLessThan(0)
    expect(r.belowZero).toBe(true)
  })
  // qa on #117: the edges of the existing thresholds and inputs.
  it('G_GAP_PTS at its edge: exactly 5 points and 4.9 above the history are not marked, 5.1 is', () => {
    const r = reverseDcf(nvda(), NV.p, opts)!, g = r.g0.mid
    const hist = (gUse: number) => reverseDcf(nvda(), NV.p, { ...opts, hist: { gUse, gBasis: '5y' } })!.aboveHist
    expect(hist(g - 0.05)).toBeNull()
    expect(hist(g - 0.049)).toBeNull()
    expect(hist(g - 0.051)).toEqual({ g: g - 0.051, basis: '5y' })
  })
  it('a history at or below 0: any g₀ above 0 is marked, even within 5 points; a g₀ below 0 is not', () => {
    // E 2, r 10%, M 15, priced so that g₀ is exactly 3%.
    const p3 = 2 * 15 * Math.pow(1.03, 5) / Math.pow(1.1, 5)
    const v3 = value({ e: 2, p: p3, inputs: { ltgPct: 5, waccPct: 10, multiple: 15 } })
    expect(reverseDcf(v3, p3, opts)!.g0.mid).toBeCloseTo(0.03, 12)
    expect(reverseDcf(v3, p3, { ...opts, hist: { gUse: 0, gBasis: '3y' } })!.aboveHist).toEqual({ g: 0, basis: '3y' })
    expect(reverseDcf(v3, p3, { ...opts, hist: { gUse: -0.01, gBasis: '1y' } })!.aboveHist).toEqual({ g: -0.01, basis: '1y' })
    const fall = value({ e: 2, p: 15, inputs: { ltgPct: 5, waccPct: 10, multiple: 15 } })
    expect(reverseDcf(fall, 15, { ...opts, hist: { gUse: 0, gBasis: '3y' } })!.aboveHist).toBeNull()
  })
  it('g₀ exactly 0: not a fall, and not above a history of 0', () => {
    // E 1, r 10%, M = 1.1^5, P 1: the price is fair with no growth at all.
    const m = Math.pow(1.1, 5)
    const v0 = value({ e: 1, p: 1, inputs: { ltgPct: 5, waccPct: 10, multiple: m } })
    const r = reverseDcf(v0, 1, { ...opts, hist: { gUse: 0, gBasis: '3y' } })!
    expect(r.g0.mid).toBe(0)
    expect(r.belowZero).toBe(false)
    expect(r.aboveHist).toBeNull()
  })
  it('a history of −100% or less is no history (as in Scenarios); just above it counts', () => {
    expect(reverseDcf(nvda(), NV.p, { ...opts, hist: { gUse: -1, gBasis: '5y' } })!.aboveHist).toBeNull()
    expect(reverseDcf(nvda(), NV.p, { ...opts, hist: { gUse: -1.5, gBasis: '5y' } })!.aboveHist).toBeNull()
    expect(reverseDcf(nvda(), NV.p, { ...opts, hist: { gUse: -0.99, gBasis: '5y' } })!.aboveHist).toEqual({ g: -0.99, basis: '5y' })
  })
  it('checkAt low or high: the marks are tested at that multiple’s g₀', () => {
    const v = value({ e: 762 / 58, p: 762, inputs: { ltgPct: 35.14, waccPct: 10.17, fy1: { avg: 762 / 30, analysts: 20, basis: 'gaap' } as LtInputs['fy1'] } })
    const hist = { gUse: 0.15, gBasis: '5y' as const }, s = sust({ gSust: 0.15 })
    // low (M 30): g₀ 25.70%, above both; high (M 58): g₀ 10.17%, above neither.
    const low = reverseDcf(v, 762, { minMarginPct: 40, checkAt: 'low', hist, sust: s })!
    expect(low.aboveHist).not.toBeNull()
    expect(low.aboveSust).not.toBeNull()
    const high = reverseDcf(v, 762, { minMarginPct: 40, checkAt: 'high', hist, sust: s })!
    expect(high.aboveHist).toBeNull()
    expect(high.aboveSust).toBeNull()
    expect(high.gAtMin).toBeCloseTo(impliedG(762 / 58, 0.1017, 58, 762, 40)!, 12)
  })
  it('the years come from the calculator (here 7, not 5)', () => {
    const v7 = courseValue({ price: NV.p, eps: NV.e, inputs: { ltgPct: NV.g * 100, waccPct: NV.r * 100, multiple: NV.m } as LtInputs }, { years: 7 })
    if (!v7.ok) throw new Error('calculator')
    const r = reverseDcf(v7.value, NV.p, opts)!
    expect(r.g0.mid).toBeCloseTo(impliedG(NV.e, NV.r, NV.m, NV.p, 0, 7)!, 12)
    expect(r.g0.mid).not.toBeCloseTo(impliedG(NV.e, NV.r, NV.m, NV.p)!, 3)
    expect(marginPctOf(fairValue(NV.e, r.gAtMin, NV.r, NV.m, 7), NV.p)).toBeCloseTo(40, 6)
  })
  it('null when the price cannot give a growth', () => {
    expect(reverseDcf(nvda(), 0, opts)).toBeNull()
  })
})
