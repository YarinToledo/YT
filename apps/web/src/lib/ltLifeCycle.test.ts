import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { toSeries } from './ltFacts'
import { computeMetrics } from './ltMetrics'
import { LC_INFL, lifeCycle, marginSlope, stageOf, toLifeCycle, valueTrapWarning, type LifeCycleInput } from './ltLifeCycle'
import type { Series, Vals } from './ltTypes'
import { demoMetrics } from './ltDemo'
import { toMetrics } from './ltApi'

// ------------------------------------------------------------------------------------------------ synthetic (spec §7)

const vals = (rev: number, op: number, over: Partial<Vals> = {}): Vals =>
  ({ rev, gp: null, op, ni: op * 0.8, eps: null, ocf: op, capex: rev * 0.05, buyback: 0, ...over })
/** fy newest first: [rev, op] per year. */
function series(fy: [number, number, Partial<Vals>?][], bal: Partial<NonNullable<Series['bal']>> = {}): Series {
  return {
    v: 1, cik: '0000000001', taxonomy: 'us-gaap', currency: 'USD',
    ttm: { ...vals(fy[0][0], fy[0][1], fy[0][2]), end: '2026-09-30', basis: 'ttm' },
    ttmPrev: null,
    fy: fy.map(([r, o, x], k) => ({ ...vals(r, o, x), start: `${2025 - k}-01-01`, end: `${2025 - k}-12-31` })),
    q: null,
    bal: { end: '2026-09-30', cash: 100, sti: 0, debt: 200, assets: 2000, liab: 900, assetsCur: 500, liabCur: 300, inventory: 0, equity: 1000, ...bal },
    balPrev: null, shares: null, src: {}, flags: [],
  }
}
const input = (s: Series, over: Partial<LifeCycleInput> = {}): LifeCycleInput =>
  ({ series: s, fin: false, revY: 0.05, om: s.ttm!.op! / s.ttm!.rev!, fcf: 100, ni: 100, buyback: 0, ...over })
/** Four years growing by g a year at operating margin m. */
const steady = (g: number, m: number): [number, number][] =>
  [0, 1, 2, 3].map(k => { const r = 1000 / (1 + g) ** k; return [r, r * m] })

describe('v2.2: `last` follows the growth window (decline and VT5)', () => {
  // Operating margins in %, newest first, flat revenue so g5 = 0 and gBasis = '5y' (last = FY−5).
  const at = (ms: number[], over: Partial<LifeCycleInput> = {}) =>
    lifeCycle(input(series(ms.map(m => [1000, 10 * m] as [number, number])), { revY: 0, ...over }))
  it('(a) [−10, −4, −3, −2, +2, +3]: 2 of 5 prior years profitable → unknown, loss without growth', () => {
    const lc = at([-10, -4, -3, -2, 2, 3])
    expect(lc.gBasis).toBe('5y')
    expect(lc.stage).toBe('unknown')
    expect(lc.why).toBe('loss_no_growth')
  })
  it('(b) [−10, −4, −3, +1, +2, +3]: FY−5 profitable, 3 of 5 → decline', () => {
    expect(at([-10, -4, -3, 1, 2, 3]).stage).toBe('decline')
  })
  it('(c) [−10, −4, −3, +3, −2, −1]: FY−5 negative → unknown (FY−3 alone would not decide it)', () => {
    expect(at([-10, -4, -3, 3, -2, -1]).stage).toBe('unknown')
  })
  it('v2.3: profPrior / nPrior count only FY−1 … FY−last (6 years, FY−5 revenue 0 → 3-year basis)', () => {
    // margins FY0…FY−4 = −10, −4, −3, +2, +5; FY−5 revenue 0, so g5 is null and last = FY−3: 1 of 3 profitable
    const s = series([...[-10, -4, -3, 2, 5].map(m => [1000, 10 * m] as [number, number]), [0, 0]])
    const lc = lifeCycle(input(s, { revY: 0 }))
    expect(lc.gBasis).toBe('3y')
    expect(lc.stage).toBe('unknown')     // counting FY−4 too (2 of 4) would give decline
    expect(lc.why).toBe('loss_no_growth')
  })
  it('the case that changes from v2.1: [−10, +1, +2, +3, −1, −2] was decline on FY−3, now unknown on FY−5', () => {
    expect(at([-10, 1, 2, 3, -1, -2]).stage).toBe('unknown')
  })
  it('3-year basis reads FY−3; 1-year basis the oldest kept year; under three years no window', () => {
    // four years → g3, last = FY−3
    expect(at([-10, 1, 3, 5]).gBasis).toBe('3y')
    expect(at([-10, 1, 3, 5]).stage).toBe('decline')
    // three years → g1 basis, last = FY−2
    expect(at([-10, -5, 2]).gBasis).toBe('1y')
    expect(at([-10, -5, 2]).stage).toBe('decline')
    // two years → no `last`: never decline by a loss after profits, VT5 null
    expect(at([-10, 5]).stage).toBe('unknown')
    expect(at([-10, 5]).vt.vt5).toBeNull()
  })
  it('vt5Basis / vt5Years / vt5FromEnd say how VT5 was decided', () => {
    const full = at([10, 12, 14, 16, 18, 20])
    expect([full.vt5Basis, full.vt5Years, full.vt5FromEnd]).toEqual(['slope', 5, '2020-12-31'])
    const four = at([16, 20, 20, 20])
    expect([four.gBasis, four.vt5Basis, four.vt5Years, four.vt5FromEnd]).toEqual(['3y', 'drop', 3, '2022-12-31'])
    const two = at([10, 20])
    expect([two.vt5Basis, two.vt5Years, two.vt5FromEnd]).toEqual([null, null, null])
  })
  it('VT5 on a 5-year basis without a full slope compares FY0 with FY−5', () => {
    // a missing FY−2 margin (revenue 0) blocks the slope; FY−5 = 20%, FY0 = 16% → on
    const s = series([[1000, 160], [1000, 170], [0, 0], [1000, 200], [1000, 200], [1000, 200]])
    const lc = lifeCycle(input(s, { revY: 0 }))
    expect(lc.gBasis).toBe('5y')
    expect(lc.vt.vt5).toBe(true)
    // a missing intermediate year: 5-year basis, but VT5 by 'drop', not 'slope' (site must not infer it from gBasis)
    expect([lc.vt5Basis, lc.vt5Years]).toEqual(['drop', 5])
  })
})

describe('decline v2.1: a loss after mostly profitable years', () => {
  // Operating margins in %, newest first (FY0 … FY−n), flat revenue and revY 0 so gUse = 0 (with three years gUse = g1).
  const at = (ms: number[]) => lifeCycle(input(series(ms.map(m => [1000, 10 * m] as [number, number])), { revY: 0 }))
  it('[−10, −5, −3, +2]: only the oldest year profitable (1 of 3 < 2) → unknown, loss without growth', () => {
    const lc = at([-10, -5, -3, 2])
    expect(lc.stage).toBe('unknown')
    expect(lc.why).toBe('loss_no_growth')
  })
  it('[−10, +1, +3, +5]: 3 of 3 profitable → decline', () => {
    expect(at([-10, 1, 3, 5]).stage).toBe('decline')
  })
  it('three years [−10, −5, +2]: 1 of 2 ≥ ceil(2/2) → decline', () => {
    expect(at([-10, -5, 2]).stage).toBe('decline')
  })
  it('the oldest year must still be profitable: [−10, +1, +3, −1] is not decline', () => {
    expect(at([-10, 1, 3, -1]).stage).toBe('unknown')
  })
  it('six years: nPrior = 5, so at least 3 profitable', () => {
    expect(at([-10, -5, -4, 3, 2, 1]).stage).toBe('decline')   // 3 of 5
    expect(at([-10, -5, -4, -3, 2, 1]).stage).toBe('unknown')  // 2 of 5
  })
})

describe('lifeCycle measures', () => {
  it('v2: margins clamped to ±100% before the trend; no trend when the base year has < 5% of the newest revenue', () => {
    expect(lifeCycle(input(series([[1000, -500], [800, -1500], [600, -3000], [500, -3000]]))).omTrend).toBeCloseTo(-0.5 - -1, 6)
    expect(lifeCycle(input(series([[1000, 100], [500, -50], [40, -400], [10, -100]]))).omTrend).toBeNull()
    expect(lifeCycle(input(series([[1000, 100], [500, -50], [60, -40], [10, -100]]))).omTrend).toBeCloseTo(0.1 - -0.6667, 3)
  })
  it('g3 needs four fiscal years: with three the stage uses g1 and is provisional', () => {
    const lc = lifeCycle(input(series(steady(0.05, 0.2).slice(0, 3)), { revY: 0.05 }))
    expect(lc.g3).toBeNull()
    expect(lc.gBasis).toBe('1y')
    expect(lc.provisional).toBe(true)
    expect(lc.stage).toBe('mature stable')
  })
  it('g3 is null when FY−3 revenue is 0', () => {
    const fy = steady(0.05, 0.2)
    fy[3] = [0, 0]
    expect(lifeCycle(input(series(fy))).g3).toBeNull()
  })
  it('g3 is the 3-year CAGR, omTrend FY0 − FY−2', () => {
    const lc = lifeCycle(input(series([[1331, 266.2], [1210, 230], [1100, 198], [1000, 150]])))
    expect(lc.g3).toBeCloseTo(0.1, 6)
    expect(lc.gBasis).toBe('3y')
    expect(lc.omTrend).toBeCloseTo(0.2 - 0.18, 6)
  })
  it('roic is null when invested capital ≤ 0, else op × (1 − 21%) ÷ (equity + debt − cash − sti)', () => {
    expect(lifeCycle(input(series(steady(0.05, 0.2), { equity: 50, debt: 0, cash: 100 }))).roic).toBeNull()
    const lc = lifeCycle(input(series(steady(0.05, 0.2), { equity: 1000, debt: 200, cash: 100, sti: 100 })))
    expect(lc.roic).toBeCloseTo((200 * 0.79) / 1000, 6)
  })
})

describe('stage (first rule that holds)', () => {
  const base = { fin: false, revM: 1e9, om: 0.2, gUse: 0.05, omTrend: 0, g1: 0.05 }
  it.each([
    [{ fin: true }, 'n/a'],
    [{ om: null }, 'unknown'],
    [{ revM: 10e6, om: -0.9, gUse: 0.5 }, 'start-up'],
    [{ om: -0.2, gUse: 0.3, omTrend: 0.01 }, 'young growth'],
    [{ om: -0.2, gUse: 0.3, omTrend: null }, 'young growth'],
    [{ om: -0.2, gUse: 0.3, omTrend: 0.05 }, 'high growth'],
    [{ om: -0.3, gUse: 0.3, omTrend: 0.5 }, 'young growth'],              // v2: below −25% is not scaling yet
    [{ revM: 200e6, om: -0.9, gUse: 0.5 }, 'start-up'],                    // v2: up to 250M revenue
    [{ revM: 300e6, om: -0.9, gUse: 0.5 }, 'young growth'],
    [{ om: -0.05, gUse: -0.03, omTrend: -0.1, omLast: 0.04, profPrior: 2, nPrior: 3 }, 'decline'], // v2.1: after mostly profitable years
    [{ om: -0.05, gUse: -0.03, omTrend: -0.1, omLast: 0.04, profPrior: 1, nPrior: 3 }, 'unknown'], // v2.1: only the oldest one
    [{ om: -0.05, gUse: -0.03, omTrend: -0.1, omLast: -0.02 }, 'unknown'], // never profitable: loss without growth
    [{ om: 0.3, gUse: 0.25 }, 'high growth'],
    [{ om: 0.1, gUse: -0.02, omTrend: -0.03 }, 'decline'],
    [{ om: 0.1, gUse: -0.02, omTrend: 0, g1: -0.01 }, 'decline'],
    [{ om: 0.1, gUse: -0.02, omTrend: 0, g1: 0.01 }, 'mature stable'],
    [{ om: 0.2, gUse: 0.12 }, 'mature growth'],
    [{ om: 0.2, gUse: 0.03 }, 'mature stable'],
    [{ om: -0.1, gUse: 0.05 }, 'unknown'],
  ] as const)('%o → %s', (over, stage) => {
    expect(stageOf({ ...base, ...over }).stage).toBe(stage)
  })
  it('a loss without growth says why', () => {
    expect(stageOf({ ...base, om: -0.1, gUse: 0.05 }).why).toBe('loss_no_growth')
  })
})

describe('near a threshold', () => {
  it('0.079 → mature stable near mature growth; 0.081 → mature growth near mature stable', () => {
    const a = lifeCycle(input(series(steady(0.079, 0.2))))
    const b = lifeCycle(input(series(steady(0.081, 0.2))))
    expect([a.stage, a.near]).toEqual(['mature stable', 'mature growth'])
    expect([b.stage, b.near]).toEqual(['mature growth', 'mature stable'])
  })
  it('no near label far from a threshold', () => {
    expect(lifeCycle(input(series(steady(0.12, 0.2)))).near).toBeNull()
  })
})

describe('value-trap signs', () => {
  it('VT1 off when buyback = 0; check on TTM only; warn when the 3-year sum is over too', () => {
    const s = series(steady(0.05, 0.2))
    expect(lifeCycle(input(s, { buyback: 0 })).vt.vt1).toBe(false)
    expect(lifeCycle(input(s, { buyback: 500, ni: 100, fcf: 100 })).vt.vt1).toBe('check')
    const heavy = series(steady(0.05, 0.2).map(([r, o]) => [r, o, { buyback: 1000 }] as [number, number, Partial<Vals>]))
    expect(lifeCycle(input(heavy, { buyback: 500, ni: 100, fcf: 100 })).vt.vt1).toBe('warn')
    expect(lifeCycle(input(s, { buyback: null })).vt.vt1).toBeNull()
  })
  it('VT4 below inflation; VT5 (v2) the newest margin at least 3 points below the oldest kept', () => {
    expect(lifeCycle(input(series(steady(LC_INFL - 0.01, 0.2)))).vt.vt4).toBe(true)
    expect(lifeCycle(input(series(steady(LC_INFL + 0.01, 0.2)))).vt.vt4).toBe(false)
    expect(lifeCycle(input(series([[1000, 160], [1000, 175], [1000, 190], [1000, 200]]))).vt.vt5).toBe(true)
    expect(lifeCycle(input(series([[1000, 185], [1000, 190], [1000, 195], [1000, 200]]))).vt.vt5).toBe(false) // 1.5 points
    // v2: no steady fall needed (16% ≤ 20% − 3); spec v2 changes this case from false on purpose
    expect(lifeCycle(input(series([[1000, 160], [1000, 195], [1000, 190], [1000, 200]]))).vt.vt5).toBe(true)
    // three years only: the oldest kept is FY−2
    expect(lifeCycle(input(series([[1000, 160], [1000, 195], [1000, 200]]))).vt.vt5).toBe(true)
    const lc = lifeCycle(input(series(steady(0.05, 0.2))))
    expect([lc.vt.vt2, lc.vt.vt3, lc.vt.vt6]).toEqual([null, null, null])
  })
  it('combined warning: mature stable + VT4 + G2 passes', () => {
    const lc = lifeCycle(input(series(steady(0.02, 0.2)), { revY: 0.02 }))
    expect(lc.stage).toBe('mature stable')
    expect(lc.vt.vt4).toBe(true)
    expect(valueTrapWarning(lc, true)).toBe(true)
    expect(valueTrapWarning(lc, false)).toBe(false)
    expect(valueTrapWarning(lifeCycle(input(series(steady(0.12, 0.2)))), true)).toBe(false)
    expect(valueTrapWarning(undefined, true)).toBe(false)
  })
})

describe('stored lc', () => {
  it('round-trips; anything else is dropped', () => {
    const lc = lifeCycle(input(series(steady(0.05, 0.2))))
    expect(toLifeCycle(JSON.parse(JSON.stringify(lc)))).toEqual(lc)
    expect(toLifeCycle({ v: 1, stage: 'bogus' })).toBeUndefined()
    expect(toLifeCycle(null)).toBeUndefined()
  })
})

// ------------------------------------------------------------------------------------------------ SEC fixtures (spec §7)
// companyfacts from data.sec.gov on 2026-12-14, cut to the TAGS concepts and periods ending 2020 or later. The stage
// expected by research is in the comment when it differs: those are reported in the PR, the thresholds are not tuned.

const facts = (name: string): Series =>
  toSeries(JSON.parse(readFileSync(new URL(`./__fixtures__/lt/${name}_facts.json`, import.meta.url), 'utf8')), '2026-12-14')!
const lcOf = (name: string, sector: string) =>
  computeMetrics({ s: name.toUpperCase(), name, series: facts(name), price: null, day: null, sector, sectorSrc: 'gics' }).lc!

describe('SEC fixtures', () => {
  it('JPM: n/a (financials)', () => expect(lcOf('jpm', 'Financials').stage).toBe('n/a'))
  it('GOOGL: mature growth, VT1 off', () => {
    const lc = lcOf('googl', 'Communication Services')
    expect(lc.stage).toBe('mature growth')
    expect(lc.g3!).toBeGreaterThan(0.1)
    expect(lc.omTrend!).toBeGreaterThan(0)
    expect(lc.vt.vt1).toBe(false)
  })
  it('NVDA: high growth; CapEx read from PaymentsToAcquireProductiveAssets', () => {
    const lc = lcOf('nvda', 'Information Technology')
    expect(lc.stage).toBe('high growth')
    expect(lc.capexInt).not.toBeNull()
    expect(lc.g3!).toBeGreaterThan(0.5)
    expect(lc.om!).toBeGreaterThan(0.5)
  })
  it('KO: mature stable on 5 years (g5 ≈ 7.7%), near mature growth', () => {
    const lc = lcOf('ko', 'Consumer Staples')
    expect(lc.stage).toBe('mature stable')
    expect(lc.gBasis).toBe('5y')
    expect(lc.g5!).toBeGreaterThan(0.06)
    expect(lc.g5!).toBeLessThan(0.08)
    expect(lc.near).toBe('mature growth')
  })
  it('WMT: mature stable with a low but positive margin', () => {
    const lc = lcOf('wmt', 'Consumer Staples')
    expect(lc.stage).toBe('mature stable')
    expect(lc.om!).toBeGreaterThan(0)
    expect(lc.om!).toBeLessThan(0.06)
  })
  it('INTC: decline, VT4 and VT5 on (v2: FY0 margin ≈ −4.2% against FY−3 ≈ 3.7%)', () => {
    const lc = lcOf('intc', 'Information Technology')
    expect(lc.stage).toBe('decline')
    expect(lc.vt.vt4).toBe(true)
    expect(lc.vt.vt5).toBe(true)
  })
  it('JOBY: start-up (v2: TTM revenue 149M < 250M, TTM margin ≈ −658%); no margin trend on a near-zero base', () => {
    const lc = lcOf('joby', 'Industrials')
    expect(lc.stage).toBe('start-up')
    expect(lc.revM!).toBeLessThan(250e6)
    expect(lc.om!).toBeLessThan(-0.5)
    expect(lc.omTrend).toBeNull()
  })
  it('LCID: young growth (v2: a loss below −25% is not scaling); clamped trend 0', () => {
    const lc = lcOf('lcid', 'Consumer Discretionary')
    expect(lc.stage).toBe('young growth')
    expect(lc.om!).toBeLessThan(-0.25)
    expect(lc.omTrend).toBe(0)
  })
})

describe('demo lc', () => {
  it('every demo stage agrees with stageOf on its own values, and survives toLifeCycle', () => {
    const ms = Object.values(demoMetrics('2026-12-14')).filter(m => m.lc)
    expect(ms.length).toBeGreaterThanOrEqual(5)
    for (const m of ms) {
      const lc = m.lc!
      expect(stageOf({ fin: m.fin, revM: 1e9, om: lc.om, gUse: lc.gUse, omTrend: lc.omTrend, g1: lc.g1 }).stage).toBe(lc.stage)
      expect(toLifeCycle(JSON.parse(JSON.stringify(lc)))).toEqual(lc)
    }
  })
})

describe('toMetrics and lc', () => {
  it('a stored row without lc (written before this field) still reads, with no lc', () => {
    const m = toMetrics({ symbol: 'AAA', m: { v: 1, s: 'AAA', om: 0.2, flags: [] } })!
    expect(m).not.toBeNull()
    expect(m.om).toBe(0.2)
    expect(m.lc).toBeUndefined()
  })
  it('a malformed lc is dropped, a valid one kept', () => {
    expect(toMetrics({ symbol: 'AAA', m: { v: 1, s: 'AAA', lc: { v: 2, stage: 'decline' } } })!.lc).toBeUndefined()
    const lc = lifeCycle(input(series(steady(0.05, 0.2))))
    expect(toMetrics({ symbol: 'AAA', m: { v: 1, s: 'AAA', lc } })!.lc).toEqual(lc)
    expect(JSON.stringify(lc).length).toBeLessThan(600)
  })
})

// ------------------------------------------------------------------------------------------------ phase 1b

describe('phase 1b measures and signs', () => {
  const six = (g: number, m: number, over: Partial<Vals> = {}): [number, number, Partial<Vals>][] =>
    [0, 1, 2, 3, 4, 5].map(k => { const r = 1000 / (1 + g) ** k; return [r, r * m, over] })
  it('g5 from six fiscal years is the stage basis', () => {
    const lc = lifeCycle(input(series(six(0.1, 0.2))))
    expect(lc.g5).toBeCloseTo(0.1, 6)
    expect(lc.gBasis).toBe('5y')
    expect(lc.stage).toBe('mature growth')
  })
  it('reinvest (CapEx − D&A) ÷ revenue, OCF − SBC over NI, interest cover', () => {
    const s = series(six(0.05, 0.2, { da: 30, sbc: 40, intExp: 20 }))
    const lc = lifeCycle(input(s, { ni: 100 }))
    expect(lc.reinvest).toBeCloseTo((50 - 30) / 1000, 6)
    expect(lc.ocfNiExSbc).toBeCloseTo((200 - 40) / 100, 6)
    expect(lc.intCov).toBeCloseTo(200 / 20, 6)
  })
  it('VT2: buybacks while debt did not fall', () => {
    const s = (prev: number) => ({ ...series(six(0.05, 0.2)), balPrev: { end: '2025-09-30', assets: 1, liab: 1, debt: prev, equity: 1 } })
    expect(lifeCycle(input(s(150), { buyback: 50 })).vt.vt2).toBe(true)   // debt 200 ≥ 150
    expect(lifeCycle(input(s(300), { buyback: 50 })).vt.vt2).toBe(false)  // debt fell
    expect(lifeCycle(input(s(150), { buyback: 0 })).vt.vt2).toBe(false)
    expect(lifeCycle(input(series(six(0.05, 0.2)), { buyback: 50 })).vt.vt2).toBeNull() // no previous debt
  })
  it('VT3: dividends above earnings or dividends + buybacks above FCF; warn when the 3-year sum is over too', () => {
    expect(lifeCycle(input(series(six(0.05, 0.2, { div: 10 })), { ni: 100, fcf: 100, buyback: 0 })).vt.vt3).toBe(false)
    expect(lifeCycle(input(series([[1000, 200, { div: 150 }], ...six(0.05, 0.2, { div: 10 }).slice(1)]), { ni: 100, fcf: 300 })).vt.vt3).toBe('check')
    expect(lifeCycle(input(series(six(0.05, 0.2, { div: 150 })), { ni: 100, fcf: 300 })).vt.vt3).toBe('warn')
    expect(lifeCycle(input(series(six(0.05, 0.2)))).vt.vt3).toBeNull()
  })
  it('VT6: buybacks while the diluted share count did not fall', () => {
    const withShares = (a: number, b: number) => {
      const s = series(six(0.05, 0.2))
      return { ...s, fy: s.fy.map((y, k) => ({ ...y, sharesDil: k === 0 ? a : k === 1 ? b : 100 })) }
    }
    expect(lifeCycle(input(withShares(100, 100), { buyback: 50 })).vt.vt6).toBe(true)
    expect(lifeCycle(input(withShares(95, 100), { buyback: 50 })).vt.vt6).toBe(false)
    expect(lifeCycle(input(withShares(100, 100), { buyback: null })).vt.vt6).toBeNull()
  })
  it('VT5 with six years: least-squares slope of the clamped margins ≤ −1 point a year', () => {
    expect(marginSlope([0.15, 0.16, 0.17, 0.18, 0.19, 0.2])).toBeCloseTo(-0.01, 9)
    expect(marginSlope([0.2, 0.2, 0.2, 0.2, 0.2, 0.2])).toBe(0)
    const m = (ms: number[]) => series(ms.map(x => [1000, 1000 * x] as [number, number]))
    expect(lifeCycle(input(m([0.15, 0.16, 0.17, 0.18, 0.19, 0.2]))).vt.vt5).toBe(true)
    // newest 4 points below FY−3 would fire the 4-year rule, but the 6-year slope (≈ −0.6 point a year) does not
    expect(lifeCycle(input(m([0.16, 0.2, 0.2, 0.2, 0.17, 0.17]))).vt.vt5).toBe(false)
  })
  it('a series stored before phase 1b (four years, no new tags) still works: 1b fields are null', () => {
    const lc = lifeCycle(input(series(steady(0.05, 0.2)), { buyback: 50 }))
    expect(lc.gBasis).toBe('3y')
    expect([lc.g5, lc.reinvest, lc.ocfNiExSbc, lc.intCov, lc.vt.vt2, lc.vt.vt3, lc.vt.vt6]).toEqual([null, null, null, null, null, null, null])
  })
})

describe('ltFacts phase 1b on SEC fixtures', () => {
  it('NVDA: capex reads PaymentsToAcquireProductiveAssets (PR #47), so fcf ≈ 148.7B; capexAll is no longer written', () => {
    const s = facts('nvda')
    expect(s.ttm?.capex).toBeGreaterThan(0)
    expect(s.ttm?.capexAll).toBeUndefined()
    const m = computeMetrics({ series: s, price: 100, sector: 'Information Technology' } as never)
    expect(m.fcf! / 1e9).toBeCloseTo(148.7, 1)
    expect(m.fcfY).not.toBeNull()
  })
  it('a series stored with capexAll (phase-1b build) gives the same life cycle', () => {
    const s = facts('nvda')
    const old = { ...s, ttm: { ...s.ttm!, capexAll: s.ttm!.capex, capex: null }, fy: s.fy.map(y => ({ ...y, capexAll: y.capex, capex: null })) }
    const lc = (x: typeof s) => lifeCycle({ series: x, fin: false, revY: 0.5, om: 0.6, fcf: 1, ni: 1, buyback: 1 })
    expect(lc(old as typeof s)).toEqual(lc(s))
  })
  it('D&A: a tag that includes amortization wins over plain Depreciation, even when Depreciation was filed later', () => {
    const row = (val: number, filed: string, accn: string) => ({ start: '2025-01-01', end: '2025-12-31', val, filed, form: '10-K', accn })
    const raw = { cik: 1, entityName: 'T', facts: { 'us-gaap': {
      Revenues: { units: { USD: [row(1000, '2026-02-01', '0000000001-26-000001')] } },
      DepreciationDepletionAndAmortization: { units: { USD: [row(90, '2026-02-01', '0000000001-26-000001')] } },
      Depreciation: { units: { USD: [row(70, '2026-03-01', '0000000001-26-000002')] } },
    } } }
    const s = toSeries(raw, '2026-12-14')!
    expect(s.fy[0].da).toBe(90)
  })
  it('KO: six fiscal years, previous debt and equity, yearly diluted shares, D&A, dividends, SBC, interest', () => {
    const s = facts('ko')
    expect(s.fy).toHaveLength(6)
    expect(s.balPrev?.debt).toBeGreaterThan(0)
    expect(s.balPrev?.equity).toBeGreaterThan(0)
    expect(s.fy[0].sharesDil).toBeGreaterThan(0)
    for (const k of ['da', 'div', 'sbc', 'intExp'] as const) expect(s.fy[0][k]).toBeGreaterThan(0)
  })
})

