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
  it('null when the price cannot give a growth', () => {
    expect(reverseDcf(nvda(), 0, opts)).toBeNull()
  })
})
