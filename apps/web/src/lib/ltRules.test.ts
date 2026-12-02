import { describe, expect, it } from 'vitest'
import { LT_CRITERIA_V1, LT_CRITERIA_V2, upgradeV1, type LtCriteria } from './ltCriteria'
import type { Est, LtChecklist, LtInputs, LtMetrics, LtSectorMed, RuleResult, RuleStatus, ScreenRow } from './ltTypes'
import { compareRows, gradeOf, orderRows, pctOf, quantiles21, screenAll, screenOne, sectorStats, statFor, type LtRulesCtx } from './ltRules'

const TODAY = '2023-12-08'
const ctx: LtRulesCtx = { today: TODAY, sessionAge: () => 0 }
const mk = (s: string, patch: Partial<LtMetrics> = {}): LtMetrics => ({
  v: 1, s, name: s, sector: null, sectorSrc: 'gics', fin: false, cur: 'USD', price: null, day: null, cap: null, rev: null, ni: null, eps: null,
  ocf: null, fcf: null, gm: null, om: null, nm: null, ocfm: null, revY: null, revQ: null, epsY: null, fcfY: null, pe: null, ps: null,
  cashDebt: null, debtCap: null, curRatio: null, quick: null, ocfNi: null, roe: null, roa: null, gmTrend: null, liabChg: null, buyback: null,
  profYears: null, basis: 'ttm', end: null, filed: null, flags: [], ...patch,
})
/** An estimate year whose forward P/E at price 100 is `pe`. */
const yr = (i: number, pe: number, analysts: number, basis: Est['basis'] = 'adjusted'): Est => {
  const avg = 100 / pe
  return { label: `FY${i}`, periodEnd: `${2023 + i}-09-30`, low: avg, avg, high: avg, analysts, basis }
}
const inp = (patch: Partial<LtInputs> = {}, med?: Omit<LtSectorMed, 'asOf'>, checklist?: LtChecklist): LtInputs => ({
  asOf: TODAY, urls: {}, ...patch, ...(med ? { sectorMed: { asOf: TODAY, ...med } } : {}), ...(checklist ? { checklist } : {}),
})
const EMPTY = sectorStats([], LT_CRITERIA_V2, ctx)
const run = (m: LtMetrics, i: LtInputs | null, c: LtCriteria | typeof LT_CRITERIA_V1 = LT_CRITERIA_V2, x: Partial<LtRulesCtx> = {}) => screenOne(m, EMPTY, c, i, { ...ctx, ...x })
const r = (row: ScreenRow, id: string): RuleResult => {
  const f = row.rules.find(x => x.id === id)
  if (!f) throw new Error(`no rule ${id}`)
  return f
}
const st = (row: ScreenRow, id: string): RuleStatus => r(row, id).st

describe('sector stats and grades (spec §3.5)', () => {
  it('grade edges 0.7693 → A-, 0.7692 → B+', () => {
    expect(gradeOf(0.7693)).toBe('A-')
    expect(gradeOf(0.7692)).toBe('B+')
    expect(gradeOf(0)).toBe('F')
    expect(gradeOf(1)).toBe('A+')
    expect(gradeOf(-0.2)).toBe('F')
  })

  it('21 quantiles and the percentile by interpolation', () => {
    const q = quantiles21(Array.from({ length: 21 }, (_, i) => i))
    expect(q).toEqual(Array.from({ length: 21 }, (_, i) => i))
    expect(pctOf(13, q)).toBeCloseTo(0.65, 10)
    expect(pctOf(12.5, q)).toBeCloseTo(0.625, 10)
    expect(pctOf(-1, q)).toBe(0)
    expect(pctOf(99, q)).toBe(1)
    expect(pctOf(5, new Array(21).fill(5))).toBe(0.5)   // all equal: the middle
  })

  // The OPRA example: P/E 15.77 against the sector's 18.04, gross margin 57.37% against 49.27% (opra-1@04:56–05:03, @05:41).
  const PES = [10, 12, 14, 16, 18.04, 20, 22, 24, 26]
  const GMS = [0.3, 0.35, 0.4, 0.45, 0.4927, 0.55, 0.6, 0.65, 0.7]
  const peers = PES.map((pe, i) => mk(`P${i}`, { sector: 'Communication Services', price: 10, day: TODAY, pe, gm: GMS[i] }))

  it('OPRA example (P/E 15.77 vs 18.04; GM 57.37 vs 49.27 better)', () => {
    const stats = sectorStats(peers, LT_CRITERIA_V2, ctx)
    const opra = mk('OPRA', { sector: 'Communication Services', price: 10, day: TODAY, pe: 15.77, gm: 0.5737 })
    const row = screenOne(opra, stats, LT_CRITERIA_V2, null, ctx)
    const pe = r(row, 'val').items!.find(i => i.k === 'pe')!, gm = r(row, 'prof').items!.find(i => i.k === 'gm')!
    expect([pe.med, pe.medSrc, pe.n, pe.better]).toEqual([18.04, 'sector', 9, true])
    expect(pe.pct!).toBeGreaterThan(0.5)   // lower P/E ranks higher
    expect([gm.med, gm.medSrc, gm.better]).toEqual([0.4927, 'sector', true])
    expect(row.grades.val).not.toBeNull()
  })

  it('small sector uses universe', () => {
    const few = [mk('A', { sector: 'Utilities', gm: 0.1 }), mk('B', { sector: 'Utilities', gm: 0.2 })]
    const stats = sectorStats([...peers, ...few], LT_CRITERIA_V2, ctx)
    expect(statFor(stats, 'Utilities', 'gm')!.src).toBe('universe')
    expect(statFor(stats, 'Communication Services', 'gm')!.src).toBe('sector')
    const row = screenOne(mk('C', { sector: 'Utilities', gm: 0.3 }), stats, LT_CRITERIA_V2, null, ctx)
    expect(r(row, 'prof').items!.find(i => i.k === 'gm')!.medSrc).toBe('universe')
  })

  it('stale prices, P/E above 500, financials and second share classes stay out of the stats', () => {
    const ms = [
      ...peers,
      mk('OLD', { sector: 'Communication Services', price: 10, day: '2023-11-01', pe: 5, gm: 0.5 }),
      mk('HIGH', { sector: 'Communication Services', price: 10, day: TODAY, pe: 900 }),
      mk('BANK', { sector: 'Communication Services', fin: true, gm: 0.99, cashDebt: 5 }),
      mk('GOOGL', { sector: 'Communication Services', gm: 0.58 }), mk('GOOG', { sector: 'Communication Services', gm: 0.58 }),
    ]
    const age = (d: string | null) => (d === TODAY ? 0 : 20)
    const stats = sectorStats(ms, LT_CRITERIA_V2, { today: TODAY, sessionAge: age })
    expect(stats.sectors['Communication Services'].pe!.n).toBe(9)
    expect(stats.sectors['Communication Services'].gm!.n).toBe(11)   // 9 peers + OLD + one Alphabet row
    expect(stats.sectors['Communication Services'].cashDebt).toBeUndefined()
    const row = screenOne(ms[9], stats, LT_CRITERIA_V2, null, { today: TODAY, sessionAge: age })
    expect(row.flags).toContain('stale_price')
    expect(r(row, 'val').items!.find(i => i.k === 'pe')!.val).toBeNull()
  })
})

describe('invest3-merged §2.7 regression: the lessons\' verdicts against V2', () => {
  const FRESH = { today: TODAY }
  it('AAPL (W1): "not necessarily a company I\'d jump to invest in now"', () => {
    const m = mk('AAPL', { price: 100, cap: 3040e9, debtCap: 124 / 3040, cashDebt: 0.5, nm: 0.2531 })
    const i = inp({ ltgPct: 9.99, estimates: [yr(1, 29.88, 42), yr(2, 27.55, 36)] }, { ltgPct: 13.41, pegFwd: 1.94, nmPct: 2.35, peFwd: 22.64 })
    const row = run(m, i, LT_CRITERIA_V2, FRESH)
    expect(st(row, 'peg')).toBe('fail')
    expect(r(row, 'peg').v.peg as number).toBeCloseTo(2.991, 3)
    expect(st(row, 'ltg')).toBe('fail')
    expect(st(row, 'netMargin')).toBe('pass')
    expect(r(row, 'netMargin').v.medSrc).toBe('sa')
    expect(st(row, 'debt')).toBe('pass')
    expect(row.flags).toContain('debt_above_cash')
    expect(st(row, 'fwdPath')).toBe('fail')
    expect(r(row, 'fwdPath').v).toMatchObject({ withinFocus: 0, firstAtOrBelow: null, yearsToSector: null, path: '29.88 → 27.55' })
  })

  it('debt: cash covering the debt passes without a market cap; uncovered debt without a cap stays unknown', () => {
    const covered = run(mk('NOCAP', { cap: null, debtCap: null, cashDebt: 2 }), null)
    expect(r(covered, 'debt')).toMatchObject({ st: 'pass', v: { ratio: null } })
    const short = run(mk('NOCAP', { cap: null, debtCap: null, cashDebt: 0.5 }), null)
    expect(st(short, 'debt')).toBe('unknown')
    expect(short.flags).toContain('debt_above_cash')
    expect(st(run(mk('BANK', { cap: null, debtCap: null, cashDebt: 2, fin: true }), null), 'debt')).toBe('na')
  })

  it('screenAll finds inputs saved under another share class (GOOG for GOOGL)', () => {
    const m = mk('GOOGL', { price: 100, cap: 2000e9, debtCap: 0.01, cashDebt: 3 })
    const i = inp({ ltgPct: 20, estimates: [yr(1, 20, 40)] }, { ltgPct: 13.41, pegFwd: 1.94, nmPct: 2.35, peFwd: 22.64 })
    const viaGoog = screenAll([m], LT_CRITERIA_V2, { GOOG: i }, { ...ctx, today: TODAY })[0]
    const direct = screenAll([m], LT_CRITERIA_V2, { GOOGL: i }, { ...ctx, today: TODAY })[0]
    expect(st(viaGoog, 'peg')).not.toBe('unknown')
    expect(viaGoog.rules).toEqual(direct.rules)
  })

  it('V1 under upgradeV1: AAPL gross debt 4.08% fails V1, passes V2; the V2-only rules are off', () => {
    const m = mk('AAPL', { price: 100, cap: 3040e9, debtCap: 124 / 3040, cashDebt: 0.5, nm: 0.2531 })
    const i = inp({ ltgPct: 9.99, estimates: [yr(1, 29.88, 42)] }, { ltgPct: 13.41, pegFwd: 1.94, nmPct: 2.35, peFwd: 22.64 }, { thesis: 'why' })
    const v1 = run(m, i, LT_CRITERIA_V1)
    expect(run(m, i, upgradeV1(LT_CRITERIA_V1))).toEqual(v1)
    expect(st(v1, 'debt')).toBe('fail')
    expect(r(v1, 'debt').v).toMatchObject({ basis: 'gross', max: 0.04 })
    expect(r(v1, 'debt').v.ratio as number).toBeCloseTo(0.0408, 4)
    expect(v1.flags).not.toContain('debt_above_cash')
    for (const id of ['netMargin', 'ltg', 'peg', 'fwdPath', 'gaapGap', 'riskFlags', 'secondWay', 'chart']) expect(v1.rules.some(x => x.id === id), id).toBe(false)
    expect(st(v1, 'thesis')).toBe('pass')   // V1 needs no risks section
    const v2 = run(m, i)
    expect(st(v2, 'debt')).toBe('pass')
    expect(st(v2, 'thesis')).toBe('unknown')   // V2: requireRisks
  })

  it('META (W1): "relatively very cheap… a year or two"', () => {
    const m = mk('META', { price: 100, nm: 0.2342 })
    const i = inp({ ltgPct: 19.98, estimates: [yr(1, 23.21, 38), yr(2, 19.26, 41), yr(3, 16.89, 30), yr(4, 14.76, 9)] },
      { ltgPct: 10.88, pegFwd: 1.53, nmPct: 3.21, peFwd: 14.97, peTtm: 13.5 })
    const row = run(m, i)
    expect(st(row, 'peg')).toBe('pass')
    expect(r(row, 'peg').v.peg as number).toBeCloseTo(1.1617, 4)
    expect(st(row, 'ltg')).toBe('pass')
    expect(st(row, 'netMargin')).toBe('pass')
    expect(r(row, 'fwdPath').v).toMatchObject({ withinFocus: 0, firstAtOrBelow: 'FY4', yearsToSector: 4, falling: 1, kept: 4, dropped: 0, sectorOutlook: 'worse' })
  })

  it('MSFT (W1): "not cheap, not attractive right now"', () => {
    const row = run(mk('MSFT', { price: 100 }), inp({ ltgPct: 10, estimates: [yr(1, 23.9, 40)] }, { pegFwd: 1.94 }))
    expect(r(row, 'peg').v.peg as number).toBeCloseTo(2.39, 6)
    expect(st(row, 'peg')).toBe('fail')
  })

  it('BABA (W1): "looks ideal… but a very significant \'but\'"', () => {
    const m = mk('BABA', { price: 100, eps: 100 / 10.32, nm: 0.145 })
    const i = inp({ ttmEpsAdj: 100 / 8.13, ltgPct: 17.45, estimates: [yr(1, 7.97, 32), yr(2, 7.33, 29), yr(3, 6.54, 18), yr(4, 7.2602, 1)] },
      { ltgPct: 10.72, pegFwd: 1.53, nmPct: 4.48, peFwd: 15.25, peTtm: 13.96 }, { countryRisk: true })
    const row = run(m, i)
    expect(st(row, 'peg')).toBe('pass')
    expect(r(row, 'peg').v.peg as number).toBeCloseTo(0.4567, 4)
    expect(st(row, 'ltg')).toBe('pass')
    expect(st(row, 'netMargin')).toBe('pass')
    expect(st(row, 'gaapGap')).toBe('fail')
    expect(r(row, 'gaapGap').v.gapPct as number).toBeCloseTo(26.94, 2)
    expect(r(row, 'fwdPath').v).toMatchObject({ withinFocus: 1, yearsToSector: 1, firstAtOrBelow: 'FY1', kept: 3, dropped: 1, sectorOutlook: 'worse' })
    expect(st(row, 'riskFlags')).toBe('fail')
    expect(r(row, 'riskFlags').v).toMatchObject({ country: 1, cyclical: null })
    expect(row.flags).toEqual(expect.arrayContaining(['gaap_gap', 'country_risk', 'pe_under_good_absolute']))
  })

  it('MHO (W2): "in a not-bad place at all"', () => {
    const m = mk('MHO', { price: 100, eps: 100 / 7.19, nm: 0.1147, debtCap: 953 / 3450, cashDebt: 736 / 953 })
    const row = run(m, inp({ ttmEpsAdj: 100 / 6.98 }, { nmPct: 4.48 }))
    expect(st(row, 'gaapGap')).toBe('pass')
    expect(r(row, 'gaapGap').v.gapPct as number).toBeCloseTo(3.01, 2)
    expect(st(row, 'netMargin')).toBe('pass')
    expect(st(row, 'debt')).toBe('pass')
    expect(r(row, 'debt').v.ratio as number).toBeCloseTo(0.0629, 4)
    expect(row.flags).toContain('debt_above_cash')
    expect(['na', 'unknown']).toContain(st(row, 'peg'))
    expect(r(row, 'peVsSector').v).toMatchObject({ basis: 'non_gaap', under: 10 })
    expect(r(row, 'peVsSector').v.pe as number).toBeCloseTo(6.98, 6)
    expect(row.flags).toContain('pe_under_good_absolute')
  })

  it('AAL (W2): "cheap for a justified reason… not attractive"', () => {
    const m = mk('AAL', { price: 100, eps: 100 / 6.26, nm: 0.0304, debtCap: 41.2 / 9.47, cashDebt: 10.58 / 41.2 })
    const row = run(m, inp({ ttmEpsAdj: 100 / 4.12, ltgPct: 81.1 }, { nmPct: 6.09, ltgPct: 11.5 }))
    expect(st(row, 'gaapGap')).toBe('fail')
    expect(r(row, 'gaapGap').v.gapPct as number).toBeCloseTo(51.94, 2)
    expect(st(row, 'netMargin')).toBe('fail')
    expect(st(row, 'ltg')).toBe('pass')
    expect(st(row, 'debt')).toBe('fail')
    expect(r(row, 'debt').v.ratio as number).toBeCloseTo(3.233, 3)
    expect(row.flags).toContain('net_debt_above_cap')
  })

  it('Macy\'s (W2): "interests me less because it doesn\'t grow"', () => {
    const row = run(mk('M', { price: 100, nm: 0.0286 }), inp({ ltgPct: -11.17, estimates: [yr(1, 8, 12)] }, { ltgPct: 10.67, nmPct: 4.48, pegFwd: 1.2 }))
    expect(st(row, 'ltg')).toBe('fail')
    expect(st(row, 'netMargin')).toBe('fail')
    expect(st(row, 'peg')).toBe('na')   // PEG has no meaning on negative growth
  })

  it('PYPL (W2): "could be interesting"', () => {
    const row = run(mk('PYPL', { price: 100 }), inp({ ltgPct: 15.39, estimates: [yr(1, 12.31, 40)] }, { ltgPct: 9, pegFwd: 1.4 }))
    expect(st(row, 'peg')).toBe('pass')
    expect(r(row, 'peg').v.peg as number).toBeCloseTo(0.7999, 4)
    expect(st(row, 'ltg')).toBe('pass')
  })

  it('AMZN (W1): "not dramatic… a bit less healthy"', () => {
    const m = mk('AMZN', { price: 100, cap: 1520e9, debtCap: 166.06 / 1520, cashDebt: 64.17 / 166.06, curRatio: 142995 / 145214 })
    const row = run(m, null)
    expect(st(row, 'debt')).toBe('pass')
    expect(r(row, 'debt').v.ratio as number).toBeCloseTo(0.067, 4)
    expect(row.flags).toContain('debt_above_cash')
    expect(st(row, 'current')).toBe('fail')
    expect(r(row, 'current').mode).toBe('score')
    expect(r(row, 'current').v.curRatio as number).toBeCloseTo(0.9847, 4)
    expect(row.rules.filter(x => x.mode === 'gate' && x.st === 'fail')).toEqual([])
    expect(row.status).toBe('data')
  })
})

describe('rules (spec §3.6)', () => {
  it('Apple debt passes at 4% of cap (V2); NVDA OCF/NI 0.94 passes', () => {
    expect(st(run(mk('X', { debtCap: 0.04, cashDebt: 0.2 }), null), 'debt')).toBe('pass')
    expect(st(run(mk('X', { debtCap: 0.2, cashDebt: 1.1 }), null), 'debt')).toBe('pass')   // cash covers the debt
    expect(st(run(mk('X', { fin: true, debtCap: 0.9, cashDebt: 0.1 }), null), 'debt')).toBe('na')
    expect(st(run(mk('NVDA', { ocfNi: 0.94, ni: 1 }), null), 'ocfNi')).toBe('pass')
    expect(st(run(mk('X', { ni: -1 }), null), 'ocfNi')).toBe('na')
  })

  it('missing data never passes (V1 and V2)', () => {
    for (const c of [LT_CRITERIA_V1, LT_CRITERIA_V2]) {
      for (const i of [null, inp(), inp({}, {}, {})]) {
        const row = run(mk('NONE'), i, c)
        expect(row.rules.filter(x => x.st === 'pass').map(x => x.id), `v${c.v}`).toEqual([])
        expect(row.status).toBe('data')
        expect(row.score).toBe(0)
        expect(row.valFactor).toBeNull()
      }
    }
  })

  it('the calculator gates value; another method needs its result from the caller', () => {
    const m = mk('NVDA', { price: 762, eps: 11.93 })
    const i = inp({ ltgPct: 35.14, waccPct: 10.17, multiple: 45 })
    const row = run(m, i)
    expect(st(row, 'value')).toBe('pass')
    expect(r(row, 'value').v.marginPct as number).toBeCloseTo(95.66, 2)
    expect(st(run(m, inp({ waccPct: 10.17, multiple: 45 })), 'value')).toBe('unknown')
    const fy: LtCriteria = { ...LT_CRITERIA_V2, value: { ...LT_CRITERIA_V2.value, method: 'fy_eps_pe_disc' } }
    expect(st(run(m, i, fy), 'value')).toBe('unknown')
    expect(st(run(m, i, fy, { value: { pass: false, marginPct: 5.25 } }), 'value')).toBe('fail')
    expect(st(run(m, i, LT_CRITERIA_V2, { secondWay: { pass: true, marginPct: 164.2, buyBelow: 248.22, label: 'FY2026' } }), 'secondWay')).toBe('pass')
  })

  it('analysts, articles and thesis read the inputs and the checklist', () => {
    const few = run(mk('X'), inp({ estimates: [yr(1, 20, 4)] }))
    expect([st(few, 'analysts'), st(few, 'coverage')]).toEqual(['fail', 'fail'])
    const some = run(mk('X'), inp({ estimates: [yr(1, 20, 7)] }))
    expect([st(some, 'analysts'), st(some, 'coverage'), r(some, 'coverage').mode]).toEqual(['pass', 'fail', 'score'])
    expect(st(run(mk('X'), inp({}, undefined, { articlesBull: 2, articlesBear: 2 })), 'articles')).toBe('pass')
    expect(st(run(mk('X'), inp({}, undefined, { articlesBull: 3, articlesBear: 1 })), 'articles')).toBe('fail')
    expect(st(run(mk('X'), inp({}, undefined, { thesis: 'cloud growth', risks: 'competition' })), 'thesis')).toBe('pass')
    expect(st(run(mk('X'), inp({}, undefined, { chartViewed: true })), 'chart')).toBe('pass')
  })

  it('a stale SA median falls back to the computed sector median', () => {
    const peers = Array.from({ length: 9 }, (_, k) => mk(`P${k}`, { sector: 'Energy', nm: 0.02 * (k + 1) }))
    const stats = sectorStats(peers, LT_CRITERIA_V2, ctx)
    const i: LtInputs = { asOf: TODAY, urls: {}, sectorMed: { asOf: '2023-01-02', nmPct: 50 } }
    const row = screenOne(mk('E', { sector: 'Energy', nm: 0.12 }), stats, LT_CRITERIA_V2, i, ctx)
    expect(r(row, 'netMargin').v).toMatchObject({ medSrc: 'sector', med: 0.1 })
    expect(st(row, 'netMargin')).toBe('pass')
    expect(row.flags).toContain('sa_median_stale')
  })

  it('momentum never read', () => {
    const m = mk('X', { price: 50, cap: 5e9, ni: 1, eps: 2, pe: 25, gm: 0.4, curRatio: 1.5 })
    const on: LtCriteria = { ...LT_CRITERIA_V2, signals: { ...LT_CRITERIA_V2.signals, momentum: true } }
    expect(run(m, null, on)).toEqual(run(m, null))
    expect(run(m, null).rules.some(x => /momentum|revision|quant/i.test(x.id))).toBe(false)
  })
})

describe('status and order (spec §3.7)', () => {
  const gatesPass = (patch: Partial<LtMetrics> = {}) => mk('OK', { price: 100, cap: 5e9, ...patch })
  const allInputs = inp({ ltgPct: 20, waccPct: 10, multiple: 30, estimates: [yr(1, 10, 20)] }, undefined, { articlesBull: 2, articlesBear: 2 })

  it('all gates pass → pass; unknown gate → data', () => {
    expect(run(gatesPass({ eps: 10 }), allInputs).status).toBe('pass')
    expect(run(gatesPass({ eps: 10 }), null).status).toBe('data')
    expect(run(mk('X', { cap: 3e9 }), null).status).toBe('data')
  })

  it('one step short → near', () => {
    const near = run(gatesPass({ eps: 10, cap: 2.8e8 }), allInputs)
    expect(near.status).toBe('near')
    expect(near.flags).toContain('one_step_short:cap')
    expect(run(gatesPass({ eps: 10, cap: 2e8 }), allInputs).status).toBe('fail')
    // A grade gate one step below its minimum (B against B+) is also near.
    const c: LtCriteria = { ...LT_CRITERIA_V2, prof: { mode: 'gate', minGrade: 'B+', keys: ['gm'] } }
    const peers = Array.from({ length: 21 }, (_, k) => mk(`P${k}`, { sector: 'Industrials', gm: k / 100 }))
    const stats = sectorStats(peers, c, ctx)
    const row = screenOne(mk('G', { sector: 'Industrials', price: 100, cap: 5e9, eps: 10, gm: 0.13 }), stats, c, allInputs, ctx)
    expect(row.grades.prof).toBe('B')
    expect(row.status).toBe('near')
    // Two failing gates are a fail.
    expect(screenOne(mk('G', { sector: 'Industrials', price: 100, cap: 2.8e8, eps: 10, gm: 0.13 }), stats, c, allInputs, ctx).status).toBe('fail')
  })

  it('valuation sorts first', () => {
    const row = (s: string, status: ScreenRow['status'], valFactor: number | null, score: number): ScreenRow =>
      ({ s, status, valFactor, score, grades: { prof: null, growth: null, val: null }, rules: [], flags: [] })
    const rows = [row('F', 'fail', 0.99, 9), row('B', 'pass', 0.4, 9), row('A', 'pass', 0.8, 1), row('N', 'near', 0.9, 5), row('D', 'data', null, 3), row('C', 'pass', 0.8, 2)]
    expect(orderRows(rows).map(x => x.s)).toEqual(['C', 'A', 'B', 'N', 'D', 'F'])
    expect(compareRows(rows[1], rows[1])).toBe(0)
  })

  it('screenAll screens and orders a universe', () => {
    const ms = Array.from({ length: 10 }, (_, k) => mk(`S${k}`, { sector: 'Health Care', price: 10, day: TODAY, cap: 5e9, pe: 10 + k, ps: 1 + k, gm: 0.3 + k / 100 }))
    const rows = screenAll(ms, LT_CRITERIA_V2, {}, ctx)
    expect(rows).toHaveLength(10)
    expect(rows[0].s).toBe('S0')   // cheapest P/E and P/S: highest valuation factor
    expect(rows.every(x => x.status === 'data')).toBe(true)
  })
})
