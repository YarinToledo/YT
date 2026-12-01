import { describe, expect, it } from 'vitest'
import { LT_CRITERIA_V1 } from './ltCriteria'
import type { Est, LtInputs, ValueResult } from './ltTypes'
import { annualPctOf, courseValue, fairValue, marginPctOf, optionBreakEven, portfolioTarget, VALUE_DEFAULTS, valueOpts } from './ltValue'

const est = (avg: number, analysts = 40, patch: Partial<Est> = {}): Est => ({ label: 'FY1', periodEnd: '2027-01-31', low: avg * 0.9, avg, high: avg * 1.1, analysts, basis: 'gaap', ...patch })
/** invest-summary frame 01-50: NVDA, EPS 11.93, g 35.14%, WACC 10.17%, exit P/E 45, price 762. */
const nvda = (patch: Partial<LtInputs> = {}): LtInputs => ({ asOf: '2024-04-20', ltgPct: 35.14, waccPct: 10.17, multiple: 45, urls: {}, ...patch })
const run = (inputs: LtInputs, eps: number | null = 11.93, price: number | null = 762) => courseValue({ price, eps, inputs })
const ok = (r: ReturnType<typeof courseValue>): ValueResult => { if (!r.ok) throw new Error('missing ' + r.missing.join()); return r.value }

describe('course fair-value calculator', () => {
  it('reproduces frame 01-50 (11.93, 35.14%, 10.17%, 45, 762 → 1490.92, +95.66%)', () => {
    const v = ok(run(nvda()))
    expect(v.fair.mid).toBeCloseTo(1490.92, 1)
    expect(v.marginPct.mid).toBeCloseTo(95.66, 2)
    expect(v.pass).toBe(true)
    expect(v.preferred).toBe(true)
    expect([v.eps, v.epsBasis, v.g, v.wacc, v.years]).toEqual([11.93, 'gaap_ttm', 0.3514, 0.1017, 5])
    expect(v.multiple).toMatchObject({ low: 45, mid: 45, high: 45, forward: null })
    expect(v.multiple.trailing).toBeCloseTo(762 / 11.93, 6)
    expect(v.warnings).toEqual(['no_forward'])
    expect(fairValue(11.93, 0.3514, 0.1017, 45)).toBeCloseTo(1490.92, 1)
    expect(marginPctOf(1490.92, 762)).toBeCloseTo(95.66, 2)
  })

  it('multiple 40 → +73.9%, 25 → +8.7% fails 40%', () => {
    const at40 = ok(run(nvda({ multiple: 40 })))
    expect(at40.marginPct.mid).toBeCloseTo(73.9, 1)
    expect(at40.pass).toBe(true)
    expect(at40.preferred).toBe(true)
    const at25 = ok(run(nvda({ multiple: 25 })))
    expect(at25.marginPct.mid).toBeCloseTo(8.7, 1)
    expect(at25.pass).toBe(false)
    // The conservative variants of his 45 are 40 and 35 (invest-summary@01:36–02:25).
    const v = ok(run(nvda()))
    expect(v.conservative!.map(c => c.multiple)).toEqual([40, 35])
    expect(v.conservative![0].marginPct).toBeCloseTo(73.9, 1)
    expect(v.priceAtMinMargin).toBeCloseTo(1490.92 / 1.4, 0)
  })

  it('midpoint of 58 and 30 is 44', () => {
    const v = ok(run(nvda({ multiple: undefined, fy1: est(762 / 30) }), 762 / 58))
    expect(v.multiple.trailing).toBeCloseTo(58, 9)
    expect(v.multiple.forward).toBeCloseTo(30, 9)
    expect(v.multiple.mid).toBeCloseTo(44, 9)
    expect([v.multiple.low, v.multiple.high].map(x => Math.round(x))).toEqual([30, 58])
    expect(v.fair.low).toBeLessThan(v.fair.mid)
    expect(v.fair.mid).toBeLessThan(v.fair.high)
    expect(v.warnings).toEqual([])
    // A typed multiple outside 30…58 widens the range and is flagged.
    const wide = ok(run(nvda({ multiple: 70, fy1: est(762 / 30) }), 762 / 58))
    expect([wide.multiple.mid, wide.multiple.high]).toEqual([70, 70])
    expect(wide.warnings).toContain('multiple_outside')
  })

  it('EPS ≤ 0 → missing', () => {
    expect(run(nvda(), 0)).toEqual({ ok: false, missing: ['eps'] })
    expect(run(nvda(), -2)).toEqual({ ok: false, missing: ['eps'] })
    expect(run(nvda(), null)).toEqual({ ok: false, missing: ['eps'] })
    expect(run(nvda({ ltgPct: undefined, multiple: undefined }))).toEqual({ ok: false, missing: ['growth', 'multiple'] })
    expect(run(nvda(), 11.93, null)).toEqual({ ok: false, missing: ['price'] })
    expect(courseValue({ price: 762, eps: 11.93, inputs: nvda({ waccPct: undefined }) }, { fallbackWaccPct: null })).toEqual({ ok: false, missing: ['wacc'] })
  })

  it('falls back to a 10% WACC and keeps GAAP EPS unless the rule set says otherwise', () => {
    const v = ok(run(nvda({ waccPct: undefined })))
    expect(v.wacc).toBe(0.1)
    expect(v.warnings).toContain('wacc_fallback')
    const g = ok(run(nvda({ ttmEpsAdj: 12.96 })))
    expect([g.eps, g.epsBasis]).toEqual([11.93, 'gaap_ttm'])
    expect(g.warnings).toContain('adjusted_ignored')
    const a = ok(courseValue({ price: 762, eps: 11.93, inputs: nvda({ ttmEpsAdj: 12.96 }) }, { epsBasis: 'adjusted_if_given' }))
    expect([a.eps, a.epsBasis]).toEqual([12.96, 'adjusted'])
    const noGaap = ok(run(nvda({ ttmEpsAdj: 12.96 }), null))
    expect(noGaap.warnings).toContain('eps_adjusted')
  })

  it('analyst warnings at 4 and 9', () => {
    const w = (n: number) => ok(run(nvda({ fy1: est(25.4, n) }))).warnings
    expect(w(4)).toContain('few_analysts')
    expect(w(4)).not.toContain('low_coverage')
    expect(w(9)).toContain('low_coverage')
    expect(w(9)).not.toContain('few_analysts')
    expect(w(10)).not.toContain('low_coverage')
    // One analyst: the year is ignored (future-earnings@01:24–01:55), so the typed multiple stands alone.
    expect(w(1)).toEqual(expect.arrayContaining(['single_analyst', 'no_forward']))
    const mix = ok(run(nvda({ fy1: est(25.4, 40, { basis: 'adjusted' }), fy2: est(20) })))
    expect(mix.warnings).toEqual(expect.arrayContaining(['basis_mix', 'earnings_down']))
  })

  it('takes its defaults from the rule set', () => {
    expect(VALUE_DEFAULTS).toEqual(valueOpts(LT_CRITERIA_V1))
    expect(VALUE_DEFAULTS).toMatchObject({ years: 5, minMarginPct: 40, preferredMarginPct: 50, checkAt: 'mid', warnUnder: 5, cautionUnder: 10, fallbackWaccPct: 10 })
    // Implied yearly return at a 95.66% margin and a 10.17% WACC: 1.9566^(1/5) × 1.1017 − 1.
    expect(annualPctOf(11.93, 0.3514, 45, 762)).toBeCloseTo((Math.pow(1.9566, 0.2) * 1.1017 - 1) * 100, 1)
  })
})

describe('portfolio target and options', () => {
  const value = (annual: number, margin: number) => ({ annualPct: { low: 0, mid: annual, high: 0 }, marginPct: { low: 0, mid: margin, high: 0 } }) as ValueResult

  it('coverage excludes ETFs without returns', () => {
    const slots = [
      { s: 'QQQ', pct: 15, etf: true }, { s: 'SPY', pct: 15, etf: true }, { s: 'IWM', pct: 10, etf: true }, { s: 'SMH', pct: 10, etf: true },
      { s: 'NVDA', pct: 5, etf: false }, { s: 'GOOG', pct: 5, etf: false }, { s: 'OPRA', pct: 5, etf: false },
    ]
    const t = portfolioTarget(slots, { NVDA: value(20, 95), GOOGL: value(12, 45) }, { QQQ: 10 })
    expect(t.totalPct).toBe(65)
    expect(t.covered).toEqual(['QQQ', 'NVDA', 'GOOG'])
    expect(t.uncovered).toEqual(['SPY', 'IWM', 'SMH', 'OPRA'])
    expect(t.coveragePct).toBeCloseTo(25 / 65 * 100, 9)
    expect(t.annualPct).toBeCloseTo((15 * 10 + 5 * 20 + 5 * 12) / 25, 9)
    expect(t.marginPct).toBeCloseTo((95 + 45) / 2, 9)
    expect(portfolioTarget([], {})).toMatchObject({ annualPct: null, marginPct: null, coveragePct: 0 })
  })

  it('finds a value kept under the other share class, whichever side spells it which way', () => {
    // buildPlan names the row after the holding (GOOG) while the slot keeps the list's spelling (GOOGL).
    const t = portfolioTarget([{ s: 'GOOGL', pct: 5, etf: false }, { s: 'BRK.A', pct: 5, etf: false }], { GOOG: value(12, 45), 'BRK.B': null, 'BRK.A': value(8, 30) })
    expect(t.covered).toEqual(['GOOGL', 'BRK.A'])
    expect(t.annualPct).toBeCloseTo(10, 9)
    expect(portfolioTarget([{ s: 'BRK.B', pct: 5, etf: false }], { 'BRK.B': null, 'BRK.A': value(8, 30) }).covered).toEqual(['BRK.B'])
  })

  it('break-even 12.5+3.5 on 10.88 = +47%', () => {
    const b = optionBreakEven(12.5, 3.5, 10.88)!
    expect(b.breakEven).toBe(16)
    expect(Math.round(b.movePct)).toBe(47)
    expect(optionBreakEven(12.5, 3.5, 0)).toBeNull()
  })
})
