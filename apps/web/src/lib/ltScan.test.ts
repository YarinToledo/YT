import { describe, expect, it } from 'vitest'
import { LT_CRITERIA_V2 } from './ltCriteria'
import { demoInputs, demoMetrics } from './ltDemo'
import { screenAll, screenOne, sectorStats, type LtRulesCtx } from './ltRules'
import {
  SCAN_ROWS_MAX, runScan, scanRowOf, scanSelect, sortScan, statusChanges, withDelta, type ScanDef, type ScanRow,
} from './ltScan'
import type { LtInputs, LtMetrics, RuleResult, ScreenRow } from './ltTypes'
import { courseValue, valueOpts } from './ltValue'

const TODAY = '2026-12-15'
const ctx: LtRulesCtx = { today: TODAY, sessionAge: () => 0 }
const mk = (s: string, patch: Partial<LtMetrics> = {}): LtMetrics => ({
  v: 1, s, name: s, sector: null, sectorSrc: 'gics', fin: false, cur: 'USD', price: null, day: null, cap: null, rev: null, ni: null, eps: null,
  ocf: null, fcf: null, gm: null, om: null, nm: null, ocfm: null, revY: null, revQ: null, epsY: null, fcfY: null, pe: null, ps: null,
  cashDebt: null, debtCap: null, curRatio: null, quick: null, ocfNi: null, roe: null, roa: null, gmTrend: null, liabChg: null, buyback: null,
  profYears: null, basis: 'ttm', end: null, filed: null, flags: [], ...patch,
})
const rr = (id: string, mode: RuleResult['mode'], st: RuleResult['st']): RuleResult => ({ id, mode, st, v: {} })
const screen = (s: string, status: ScreenRow['status'], rules: RuleResult[]): ScreenRow =>
  ({ s, status, score: 0, valFactor: null, grades: { prof: null, growth: null, val: null }, rules, flags: [] })
const row = (ticker: string, patch: Partial<ScanRow> = {}): ScanRow => ({
  ticker, status: 'pass', gates: { pass: 4, total: 4, passed: ['g1', 'g2', 'g3', 'g4'], failed: [], noData: [] },
  score: { pass: 5, total: 10, noData: [], na: [] }, marginMid: 50, dataAsOf: TODAY, ...patch,
})
const tickers = (rows: ScanRow[]) => rows.map(r => r.ticker)

describe('scanRowOf: gates and score from the screen row', () => {
  const rules = [
    rr('cap', 'gate', 'pass'), rr('value', 'gate', 'pass'), rr('analysts', 'gate', 'pass'), rr('articles', 'gate', 'pass'),
    rr('profit', 'score', 'pass'), rr('debt', 'score', 'fail'), rr('peg', 'score', 'unknown'), rr('fwd', 'score', 'na'), rr('quick', 'score', 'pass'),
    rr('chart', 'info', 'pass'), rr('fwdPath', 'info', 'fail'),
  ]

  it('counts gates and scores; info rules are left out', () => {
    const r = scanRowOf(screen('MU', 'pass', rules), mk('MU'), null, LT_CRITERIA_V2)
    expect(r.ticker).toBe('MU')
    expect(r.status).toBe('pass')
    expect(r.gates).toEqual({ pass: 4, total: 4, passed: ['cap', 'value', 'analysts', 'articles'], failed: [], noData: [] })
    expect(r.score).toEqual({ pass: 2, total: 3, noData: ['peg'], na: ['fwd'] })
  })

  it('a check with no data is counted in noData, not in the score pass or total', () => {
    const r = scanRowOf(screen('X', 'pass', [rr('cap', 'gate', 'pass'), rr('peg', 'score', 'unknown'), rr('debt', 'score', 'unknown')]), mk('X'), null, LT_CRITERIA_V2)
    expect(r.score).toEqual({ pass: 0, total: 0, noData: ['peg', 'debt'], na: [] })
  })

  it('a failed gate (G1) fails the must checks and has no overall score', () => {
    const r = scanRowOf(screen('X', 'fail', [rr('cap', 'gate', 'fail'), ...rules.slice(1)]), mk('X'), null, LT_CRITERIA_V2)
    expect(r.status).toBe('fail')
    expect(r.gates).toEqual({ pass: 3, total: 4, passed: ['value', 'analysts', 'articles'], failed: ['cap'], noData: [] })
    expect(r.score).toBeNull()
  })

  it('a gate with no data marks the stock missing data, never passing', () => {
    const r = scanRowOf(screen('X', 'data', [rr('cap', 'gate', 'pass'), rr('value', 'gate', 'unknown'), rr('analysts', 'gate', 'na'), rr('profit', 'score', 'pass')]), mk('X'), null, LT_CRITERIA_V2)
    expect(r.status).toBe('data')
    expect(r.gates).toEqual({ pass: 1, total: 3, passed: ['cap'], failed: [], noData: ['value', 'analysts'] })
    expect(r.score).toEqual({ pass: 1, total: 1, noData: [], na: [] })
  })

  it('dataAsOf is the oldest of the price day, the filing day and the typed inputs', () => {
    const s = screen('X', 'pass', [])
    const i: LtInputs = { asOf: '2026-11-20', urls: {} }
    expect(scanRowOf(s, mk('X', { day: '2026-12-12', filed: '2026-11-05' }), i, LT_CRITERIA_V2).dataAsOf).toBe('2026-11-05')
    expect(scanRowOf(s, mk('X', { day: '2026-12-12', filed: '2026-11-25' }), i, LT_CRITERIA_V2).dataAsOf).toBe('2026-11-20')
    expect(scanRowOf(s, mk('X', { day: '2026-10-01', filed: '2026-11-25' }), i, LT_CRITERIA_V2).dataAsOf).toBe('2026-10-01')
    expect(scanRowOf(s, mk('X', { day: '2026-12-12', filed: '2026-11-25T00:00:00Z' }), null, LT_CRITERIA_V2).dataAsOf).toBe('2026-11-25')
    expect(scanRowOf(s, mk('X', { day: 'bad', filed: null }), null, LT_CRITERIA_V2).dataAsOf).toBeNull()
  })

  it('marginMid is the course calculator mid margin, rounded to 0.01; null without inputs', () => {
    const ms = demoMetrics(TODAY), ins = demoInputs(TODAY)
    const sym = Object.keys(ins).find(k => ms[k] && courseValue({ price: ms[k].price, eps: ms[k].eps, inputs: ins[k] }, valueOpts(LT_CRITERIA_V2)).ok)!
    const out = courseValue({ price: ms[sym].price, eps: ms[sym].eps, inputs: ins[sym] }, valueOpts(LT_CRITERIA_V2))
    if (!out.ok) throw new Error('demo has no value')
    const r = scanRowOf(screen(sym, 'pass', []), ms[sym], ins[sym], LT_CRITERIA_V2)
    expect(r.marginMid).toBe(Math.round(out.value.marginPct.mid * 100) / 100)
    expect(scanRowOf(screen(sym, 'pass', []), ms[sym], null, LT_CRITERIA_V2).marginMid).toBeNull()
  })
})

describe('scanSelect: the universe and the filters', () => {
  const ms = [
    mk('AAA', { sector: 'Tech', cap: 5e9 }), mk('BBB', { sector: 'Tech', cap: 1e9 }),
    mk('CCC', { sector: 'Energy', cap: 9e9 }), mk('DDD', { sector: null, cap: null }),
  ]
  const def = (universe: ScanDef['universe'], filters?: ScanDef['filters']): ScanDef => ({ universe, filters, sortBy: 'gates_then_score' })

  it('tickers: trimmed and upper-cased, unknown ones listed as missing, duplicates once', () => {
    const r = scanSelect(def({ kind: 'tickers', tickers: [' aaa', 'CCC', 'ZZZ', 'AAA', '  ', ''] }), ms)
    expect(r.picked.map(m => m.s)).toEqual(['AAA', 'CCC'])
    expect(r.missing).toEqual(['ZZZ'])
  })

  it('sector and the whole long-term universe', () => {
    expect(scanSelect(def({ kind: 'sector', sector: 'Tech' }), ms).picked.map(m => m.s)).toEqual(['AAA', 'BBB'])
    expect(scanSelect(def({ kind: 'lt_universe' }), ms).picked.map(m => m.s)).toEqual(['AAA', 'BBB', 'CCC', 'DDD'])
  })

  it('filters run before the checks: capMin (inclusive; unknown cap is left out) and a sector list', () => {
    expect(scanSelect(def({ kind: 'lt_universe' }, { capMin: 5e9 }), ms).picked.map(m => m.s)).toEqual(['AAA', 'CCC'])
    expect(scanSelect(def({ kind: 'lt_universe' }, { sector: ['Energy'] }), ms).picked.map(m => m.s)).toEqual(['CCC'])
    expect(scanSelect(def({ kind: 'tickers', tickers: ['AAA', 'BBB'] }, { capMin: 2e9 }), ms)).toEqual({ picked: [ms[0]], missing: [] })
  })
})

describe('sortScan', () => {
  const rows = [
    row('FAIL', { status: 'fail', gates: { pass: 3, total: 4, passed: [], failed: ['cap'], noData: [] }, score: null, marginMid: 90 }),
    row('LOW', { score: { pass: 3, total: 10, noData: [], na: [] }, marginMid: 80 }),
    row('HIGH_B', { score: { pass: 7, total: 10, noData: [], na: [] }, marginMid: 40 }),
    row('HIGH_A', { score: { pass: 7, total: 10, noData: [], na: [] }, marginMid: 60 }),
    row('DATA', { status: 'data', gates: { pass: 3, total: 4, passed: [], failed: [], noData: ['value'] }, score: { pass: 9, total: 10, noData: [], na: [] }, marginMid: null }),
    row('NOMARGIN', { score: { pass: 7, total: 10, noData: [], na: [] }, marginMid: null }),
  ]

  it('gates_then_score: all gates pass first, then score, then mid margin (none last), then ticker', () => {
    expect(tickers(sortScan(rows, 'gates_then_score'))).toEqual(['HIGH_A', 'HIGH_B', 'NOMARGIN', 'LOW', 'DATA', 'FAIL'])
  })

  it('margin_mid: mid margin descending, none last, ties by ticker', () => {
    expect(tickers(sortScan([...rows, row('AAA', { marginMid: 60 }), row('NEG', { marginMid: -10 })], 'margin_mid')))
      .toEqual(['FAIL', 'LOW', 'AAA', 'HIGH_A', 'HIGH_B', 'NEG', 'DATA', 'NOMARGIN'])
  })

  it('does not change the input', () => {
    const copy = [...rows]
    sortScan(rows, 'margin_mid')
    expect(rows).toEqual(copy)
  })
})

describe('withDelta: changes against the previous run', () => {
  const prevRows = [
    row('MU', { status: 'fail', gates: { pass: 3, total: 4, passed: ['g1', 'g3', 'g4'], failed: ['g2'], noData: [] }, score: null, marginMid: 35.1 }),
    row('NVDA', { score: { pass: 8, total: 10, noData: [], na: [] }, marginMid: 55 }),
  ]

  it('no previous run: no delta (a stale one is dropped) and the rules are not marked changed', () => {
    const r = withDelta([row('MU', { delta: { gates: 1, score: 1, marginMid: 1, crossed: [] } })], 3, null)
    expect(r.rulesChanged).toBe(false)
    expect(r.rows[0].delta).toBeUndefined()
  })

  it('same criteria_v: delta in gates, score and margin, and the gates crossed', () => {
    const cur = [row('MU', { marginMid: 52.3 }), row('NVDA', { status: 'fail', gates: { pass: 3, total: 4, passed: ['g1', 'g2', 'g3'], failed: ['g4'], noData: [] }, score: null, marginMid: null }), row('NEW')]
    const r = withDelta(cur, 3, { criteria_v: 3, results: prevRows })
    expect(r.rulesChanged).toBe(false)
    expect(r.rows[0].delta).toEqual({ gates: 1, score: null, marginMid: 17.2, statusFrom: 'fail', crossed: [{ id: 'g2', to: 'pass' }] })
    expect(r.rows[1].delta).toEqual({ gates: -1, score: null, marginMid: null, statusFrom: 'pass', crossed: [{ id: 'g4', to: 'fail' }] })
    expect(r.rows[2].delta).toBeUndefined()
  })

  it('an unchanged row has a zero delta and no status change or crossing', () => {
    const r = withDelta([row('NVDA', { score: { pass: 6, total: 10, noData: [], na: [] }, marginMid: 55 })], 3, { criteria_v: 3, results: prevRows })
    expect(r.rows[0].delta).toEqual({ gates: 0, score: -2, marginMid: 0, crossed: [] })
  })

  it('a gate that failed in both runs is not a crossing', () => {
    const cur = row('MU', { status: 'fail', gates: { pass: 3, total: 4, passed: ['g1', 'g3', 'g4'], failed: ['g2'], noData: [] }, score: null, marginMid: 30 })
    expect(withDelta([cur], 3, { criteria_v: 3, results: prevRows }).rows[0].delta).toEqual({ gates: 0, score: null, marginMid: -5.1, crossed: [] })
  })

  it('a gate that moves to no data is not a crossing', () => {
    const cur = row('NVDA', { status: 'data', gates: { pass: 3, total: 4, passed: ['g1', 'g2', 'g3'], failed: [], noData: ['g4'] } })
    expect(withDelta([cur], 3, { criteria_v: 3, results: prevRows }).rows[0].delta?.crossed).toEqual([])
  })

  it('another criteria_v: "rules updated", no delta at all', () => {
    const r = withDelta([row('MU'), row('NVDA')], 4, { criteria_v: 3, results: prevRows })
    expect(r.rulesChanged).toBe(true)
    expect(r.rows.map(x => x.delta)).toEqual([undefined, undefined])
  })
})

describe('statusChanges: what the Telegram message is about', () => {
  it('only rows whose status changed', () => {
    const rows: ScanRow[] = [
      row('A', { delta: { gates: 1, score: null, marginMid: 2, statusFrom: 'fail', crossed: [{ id: 'g2', to: 'pass' }] } }),
      row('B', { delta: { gates: 0, score: 3, marginMid: 10, crossed: [] } }),
      row('C'),
    ]
    expect(tickers(statusChanges(rows))).toEqual(['A'])
    expect(statusChanges([row('B', { delta: { gates: 0, score: 0, marginMid: 0, crossed: [] } })])).toEqual([])
  })
})

describe('runScan over the existing rules', () => {
  const ms = Object.values(demoMetrics(TODAY))
  const ins = demoInputs(TODAY)

  it('every row matches screenAll over the whole universe (sector stats from all of it)', () => {
    const def: ScanDef = { universe: { kind: 'tickers', tickers: ms.slice(0, 3).map(m => m.s) }, sortBy: 'gates_then_score' }
    const out = runScan(def, ms, LT_CRITERIA_V2, ins, ctx)
    const all = new Map(screenAll(ms, LT_CRITERIA_V2, ins, ctx).map(r => [r.s, r]))
    expect(out.missing).toEqual([])
    expect(out.truncated).toBe(0)
    expect(out.rows.length).toBe(3)
    for (const r of out.rows) {
      const m = ms.find(x => x.s === r.ticker)!
      expect(r).toEqual(scanRowOf(all.get(r.ticker)!, m, ins[r.ticker] ?? null, LT_CRITERIA_V2))
    }
    expect(out.rows).toEqual(sortScan(out.rows, 'gates_then_score'))
  })

  it('stats come from the whole universe, not only the scan', () => {
    const one = ms[0]
    const solo = screenOne(one, sectorStats([one], LT_CRITERIA_V2, ctx), LT_CRITERIA_V2, ins[one.s] ?? null, ctx)
    const full = screenAll(ms, LT_CRITERIA_V2, ins, ctx).find(r => r.s === one.s)!
    const out = runScan({ universe: { kind: 'tickers', tickers: [one.s] }, sortBy: 'margin_mid' }, ms, LT_CRITERIA_V2, ins, ctx)
    expect(out.rows[0]).toEqual(scanRowOf(full, one, ins[one.s] ?? null, LT_CRITERIA_V2))
    expect(JSON.stringify(full.rules)).not.toBe(JSON.stringify(solo.rules))
  })

  it(`keeps at most SCAN_ROWS_MAX (${SCAN_ROWS_MAX}) rows, after sorting, and counts the rest`, () => {
    const many = Array.from({ length: SCAN_ROWS_MAX + 3 }, (_, i) => mk(`T${String(i).padStart(4, '0')}`, { cap: 1e10 }))
    const out = runScan({ universe: { kind: 'lt_universe' }, sortBy: 'margin_mid' }, many, LT_CRITERIA_V2, {}, ctx)
    expect(out.rows.length).toBe(SCAN_ROWS_MAX)
    expect(out.truncated).toBe(3)
    expect(out.rows[0].ticker).toBe('T0000')
  })
})
