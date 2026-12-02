import { describe, expect, it } from 'vitest'
import { LT_CRITERIA_V1, LT_CRITERIA_V2, upgradeV1 } from './ltCriteria'
import type { Est, LtInputs, ValueResult } from './ltTypes'
import {
  annualPctOf, courseValue, fairValue, forwardPath, forwardPoints, gaapGapPct, marginPctOf, optionBreakEven, pegFwd, pickEstimateYear,
  portfolioTarget, sectorOutlook, secondWayCalc, secondWayValue, VALUE_DEFAULTS, VALUE_METHOD_2, valueByMethod, valueOpts, yearsToPeriodEnd,
} from './ltValue'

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
    expect(VALUE_DEFAULTS).toEqual(valueOpts(LT_CRITERIA_V2))
    // The V1 leaves are the same, so a stored version-1 row computes the same course value.
    const { method, secondWay, ...v1 } = valueOpts(upgradeV1(LT_CRITERIA_V1))
    const { method: m2, secondWay: s2, ...v2 } = VALUE_DEFAULTS
    expect(v1).toEqual(v2)
    expect([method, m2, secondWay.mode, s2.mode]).toEqual(['eps5y_pe_wacc', 'eps5y_pe_wacc', 'off', 'info'])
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

describe('second way: method fy_eps_pe_disc (lesson5-options@1:18:18–1:25:04)', () => {
  const fy = (periodEnd: string, avg: number, analysts: number): Est => ({ label: 'FY' + periodEnd.slice(0, 4), periodEnd, low: avg, avg, high: avg, analysts, basis: 'adjusted' })
  /** The sheet's inputs as saved inputs: asOf 30 Jun 2024, typed exit P/E 35, WACC 12%; FY27–28 rows with 1 analyst. */
  const sheet = (periodEnd: string, eps: number): LtInputs => ({
    asOf: '2024-06-30', multiple: 35, waccPct: 12, urls: {},
    estimates: [fy(periodEnd, eps, 16), fy('2027-' + periodEnd.slice(5), eps * 1.3, 1), fy('2028-' + periodEnd.slice(5), eps * 1.6, 1)],
  })
  const sw = (r: ReturnType<typeof secondWayValue>) => { if (!r.ok) throw new Error('missing ' + r.missing.join()); return r.value }

  it('MU sheet (fr 1-19-30, 1-22-15): 347.50, +164.20%, below 248.22', () => {
    expect(Math.pow(1.12, 2.2)).toBeCloseTo(1.283157, 6)
    const c = secondWayCalc(12.74, 35, 0.12, 2.2, 131.53, 40)
    expect(c.futureValue).toBeCloseTo(445.9, 9)
    expect(c.valueToday).toBeCloseTo(347.5024, 3)
    expect(c.marginPct).toBeCloseTo(164.2001, 3)
    expect(c.buyBelow).toBeCloseTo(248.216, 2)
    expect(c.pass).toBe(true)
    const v = sw(secondWayValue({ price: 131.53, inputs: sheet('2026-08', 12.74) }))
    expect(v).toMatchObject({ method: VALUE_METHOD_2, label: 'FY2026', epsFY: 12.74, periodEnd: '2026-08', analysts: 16, years: 2.2, exitPe: 35, r: 0.12, pass: true, warnings: [] })
    expect(v.valueToday).toBeCloseTo(347.50, 2)
    expect(v.marginPct).toBeCloseTo(164.20, 2)
    expect(v.buyBelow).toBeCloseTo(248.22, 2)
  })

  it('AAPL sheet (fr 1-23-30, 1-25-45): 221.69, +5.25%, below 158.35, fails 40%', () => {
    expect(Math.pow(1.12, 2.3)).toBeCloseTo(1.297781, 6)
    const c = secondWayCalc(8.22, 35, 0.12, 2.3, 210.62)
    expect(c.futureValue).toBeCloseTo(287.7, 9)
    expect(c.valueToday).toBeCloseTo(221.6861, 3)
    expect(c.marginPct).toBeCloseTo(5.2540, 3)
    expect(c.buyBelow).toBeCloseTo(158.3472, 3)
    expect(c.pass).toBe(false)
    const v = sw(secondWayValue({ price: 210.62, inputs: sheet('2026-09', 8.22) }))
    expect([v.years, v.pass]).toEqual([2.3, false])
    expect(v.valueToday).toBeCloseTo(221.69, 2)
    expect(v.marginPct).toBeCloseTo(5.25, 2)
  })

  it('mid-edit frame 1-22-15: AAPL price against MU value gives 64.99%', () => {
    expect(marginPctOf(347.5024, 210.62)).toBeCloseTo(64.99, 2)
  })

  it('yearsToPeriodEnd: to the last day of the fiscal month, ÷ 365.25, rounded 0.1', () => {
    expect(yearsToPeriodEnd('2024-06-30', '2026-08')).toBe(2.2)
    expect(yearsToPeriodEnd('2024-06-30', '2026-09')).toBe(2.3)
    expect(yearsToPeriodEnd('2024-06-30', '2026-08', null)).toBeCloseTo(792 / 365.25, 9)
    expect(yearsToPeriodEnd('2024-06-30', '2026-09-26', null)).toBeCloseTo(822 / 365.25, 9)
    expect(yearsToPeriodEnd('2024-06-30', '2026-13')).toBeNull()
    expect(yearsToPeriodEnd('June 2024', '2026-08')).toBeNull()
  })

  it('pickEstimateYear takes the latest year with ≥ 5 analysts', () => {
    const ests = [fy('2026-08', 12.54, 16), fy('2027-08', 17.1, 1), fy('2028-08', 20.3, 1)]
    expect(pickEstimateYear(ests, 5)).toBe(ests[0])
    expect(pickEstimateYear([fy('2026-08', 1, 4)], 5)).toBeNull()
    expect(pickEstimateYear([fy('2026-08', 12, 16), fy('2027-08', 14, 9)], 5)!.periodEnd).toBe('2027-08')
  })

  it('warnings and defaults: few analysts, midpoint multiple, WACC fallback, year too near', () => {
    const thin: LtInputs = { asOf: '2024-06-30', urls: {}, estimates: [fy('2026-08', 12.74, 3)] }
    const v = sw(secondWayValue({ price: 131.53, eps: 131.53 / 40, inputs: thin }))
    expect(v.analysts).toBe(3)
    expect(v.exitPe).toBeCloseTo((40 + 131.53 / 12.74) / 2, 9)
    expect(v.r).toBe(0.1)
    expect(v.warnings).toEqual(['few_analysts', 'multiple_default', 'wacc_fallback'])
    const near = sw(secondWayValue({ price: 100, inputs: { asOf: '2026-05-01', multiple: 20, waccPct: 10, urls: {}, fy1: fy('2026-08', 5, 20) } }))
    expect(near.years).toBe(0.3)
    expect(near.warnings).toEqual(['year_too_near'])
    // A fixed year pick and typed years.
    const fy2 = sw(secondWayValue({ price: 131.53, inputs: sheet('2026-08', 12.74), years: 3.2 }, { secondWay: { mode: 'info', epsYear: 'fy2', roundYears: 0.1 } }))
    expect([fy2.periodEnd, fy2.years, fy2.analysts]).toEqual(['2027-08', 3.2, 1])
  })

  it('missing inputs give missing, never a fail', () => {
    expect(secondWayValue({ price: null, inputs: sheet('2026-08', 12.74) })).toEqual({ ok: false, missing: ['price'] })
    expect(secondWayValue({ price: 131.53, inputs: { asOf: '2024-06-30', multiple: 35, waccPct: 12, urls: {} } })).toEqual({ ok: false, missing: ['eps', 'years'] })
    expect(secondWayValue({ price: 131.53, inputs: { ...sheet('2024-05', 12.74), estimates: [fy('2024-05', 12.74, 16)] } })).toEqual({ ok: false, missing: ['years'] })
    expect(secondWayValue({ price: 131.53, inputs: { ...sheet('2026-08', 12.74), multiple: undefined } })).toEqual({ ok: false, missing: ['multiple'] })
    expect(secondWayValue({ price: 131.53, inputs: { ...sheet('2026-08', 12.74), waccPct: undefined } }, { fallbackWaccPct: null })).toEqual({ ok: false, missing: ['wacc'] })
    expect(secondWayValue({ price: 131.53, inputs: null })).toEqual({ ok: false, missing: ['eps', 'years', 'multiple'] })
  })

  it('valueByMethod gates on the course method by default and on the second way when chosen', () => {
    const inputs: LtInputs = { ...sheet('2026-08', 12.74), ltgPct: 35.14 }
    const d = valueByMethod(LT_CRITERIA_V2, { price: 131.53, eps: 5, inputs })
    expect(d.method).toBe('eps5y_pe_wacc')
    expect(d.course.ok && d.gate.ok && d.gate.marginPct).toBe(d.course.ok && d.course.value.marginPct.mid)
    expect(d.secondWay?.ok).toBe(true)
    const c2 = { ...LT_CRITERIA_V2, value: { ...LT_CRITERIA_V2.value, method: 'fy_eps_pe_disc' as const } }
    const s = valueByMethod(c2, { price: 131.53, eps: 5, inputs })
    expect(s.gate).toMatchObject({ ok: true, pass: true })
    expect(s.gate.ok && s.gate.marginPct).toBeCloseTo(164.20, 2)
    expect(valueByMethod(c2, { price: null, eps: 5, inputs }).gate).toEqual({ ok: false, missing: ['price'] })
    // A stored version-1 row: the second way is off and the gate is the course calculator, as before.
    const v1 = valueByMethod(upgradeV1(LT_CRITERIA_V1), { price: 762, eps: 11.93, inputs: nvda() })
    expect(v1.secondWay).toBeNull()
    expect(v1.gate.ok && v1.gate.marginPct).toBeCloseTo(95.66, 2)
  })
})

describe('relative-value helpers (invest3-merged §3.3)', () => {
  it('pegFwd against the sector PEG', () => {
    expect(pegFwd(29.88, 9.99)).toBeCloseTo(2.991, 3)
    expect(pegFwd(29.88, 9.99)! <= 1.94).toBe(false)
    expect(pegFwd(23.21, 19.98)).toBeCloseTo(1.1617, 4)
    expect(pegFwd(23.21, 19.98)! <= 1.53).toBe(true)
    expect(pegFwd(7.97, 17.45)).toBeCloseTo(0.4567, 4)
    expect(pegFwd(8.24, 17.45)).toBeCloseTo(0.4722, 4)
    expect(pegFwd(8.24, 17.45)! <= 1.64).toBe(true)
    expect(pegFwd(12.31, 15.39)).toBeCloseTo(0.7999, 4)
    expect(pegFwd(12.31, 15.39)! <= 1.40).toBe(true)
    expect([pegFwd(10, 0), pegFwd(-5, 10), pegFwd(null, 10)]).toEqual([null, null, null])
  })

  it('gaapGapPct: MHO 3.01 (no flag), BABA 26.94 and AAL 51.94 (flag at 20)', () => {
    const flag = LT_CRITERIA_V2.gaapGap.flagPct
    expect(gaapGapPct(6.98, 7.19)).toBeCloseTo(3.01, 2)
    expect(gaapGapPct(6.98, 7.19)! > flag).toBe(false)
    expect(gaapGapPct(8.13, 10.32)).toBeCloseTo(26.94, 2)
    expect(gaapGapPct(8.13, 10.32)! > flag).toBe(true)
    expect(gaapGapPct(4.12, 6.26)).toBeCloseTo(51.94, 2)
    expect([gaapGapPct(0, 1), gaapGapPct(-1, 1), gaapGapPct(1, null)]).toEqual([null, null, null])
  })

  const pts = (rows: [number, number][]) => rows.map(([pe, analysts], i) => ({ label: 'Y' + (i + 1), pe, analysts }))
  it('forwardPath META: reaches the sector in year 4, outside the 2-year focus', () => {
    const p = forwardPath(pts([[23.21, 38], [19.26, 41], [16.89, 30], [14.76, 9]]), 14.97, { focusYears: 2, ignoreUnder: 5 })
    expect(p).toMatchObject({ withinFocus: false, firstAtOrBelow: 'Y4', yearsToSector: 4, falling: true, dropped: [] })
  })
  it('forwardPath AAPL: never at the sector', () => {
    expect(forwardPath(pts([[29.88, 42], [27.55, 36]]), 22.64)).toMatchObject({ withinFocus: false, firstAtOrBelow: null, yearsToSector: null })
  })
  it('forwardPath BABA: drops the 1-analyst year, below the sector from year 1', () => {
    const p = forwardPath(pts([[7.97, 32], [7.33, 29], [6.54, 18], [7.2602, 1]]), 15.25)
    expect(p.dropped).toEqual([{ label: 'Y4', pe: 7.2602, analysts: 1 }])
    expect(p.kept).toHaveLength(3)
    expect(p).toMatchObject({ withinFocus: true, firstAtOrBelow: 'Y1', yearsToSector: 1, falling: true })
  })
  it('forwardPoints is price ÷ each year\'s EPS', () => {
    const e = (avg: number, analysts: number): Est => ({ label: 'FY', periodEnd: '2025-12', low: avg, avg, high: avg, analysts, basis: 'adjusted' })
    expect(forwardPoints(100, [e(4, 10), e(0, 3), e(5, 1)]).map(p => [p.pe, p.analysts])).toEqual([[25, 10], [20, 1]])
    expect(forwardPoints(0, [e(4, 10)])).toEqual([])
  })

  it('sectorOutlook: META and BABA sectors expected to worsen', () => {
    expect(sectorOutlook(13.50, 14.97)).toBe('worse')
    expect(sectorOutlook(13.96, 15.25)).toBe('worse')
    expect(sectorOutlook(15, 14)).toBe('not_worse')
  })
})
