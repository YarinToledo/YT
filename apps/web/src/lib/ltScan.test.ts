import { describe, expect, it } from 'vitest'
import { LT_CRITERIA_V1, LT_CRITERIA_V2 } from './ltCriteria'
import { demoInputs, demoMetrics } from './ltDemo'
import { screenAll, screenOne, sectorStats, type LtRulesCtx } from './ltRules'
import {
  BUILTIN_CRITERIA_V, builtinCriteriaV, SCAN_BYTES_BUDGET, SCAN_ROWS_MAX, fitScanResults, jsonbTextBytes, parseScanDef, runScan, scanCriteriaV, scanMessage,
  scanRowOf, scanRunRecord, scanSelect, sortScan, statusChanges, withDelta,
  type ScanDef, type ScanRow,
} from './ltScan'
import type { LtInputs, LtMetrics, RuleResult, ScreenRow } from './ltTypes'
import { courseValue, valueOpts } from './ltValue'
import { DIGEST_FOOTER, DIGEST_LIST_MAX } from './ltDigest'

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
    // not a real day: never the oldest
    expect(scanRowOf(s, mk('X', { day: '2026-02-30', filed: '2026-11-25' }), null, LT_CRITERIA_V2).dataAsOf).toBe('2026-11-25')
    expect(scanRowOf(s, mk('X', { day: '2026-12-12', filed: '2026-13-01' }), null, LT_CRITERIA_V2).dataAsOf).toBe('2026-12-12')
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

/** A row as large as the rules make it: every check without data, a delta crossing every gate. */
const fat = (i: number): ScanRow => {
  const ids = ['capPreferred', 'profit', 'prof', 'growth', 'val', 'sector', 'netMargin', 'ltg', 'peg', 'fwd', 'peVsSector', 'gaapGap', 'debt', 'ocfNi', 'current', 'quick', 'trend', 'coverage', 'thesis']
  const gates = ['cap', 'value', 'analysts', 'articles']
  return row(`T${String(i).padStart(4, '0')}`, {
    status: 'data', gates: { pass: 0, total: 4, passed: [], failed: [], noData: gates }, score: { pass: 0, total: 0, noData: ids, na: [] },
    marginMid: -123456.78, dataAsOf: '2026-12-15',
    delta: { gates: -4, score: null, marginMid: -99999.99, statusFrom: 'pass', crossed: gates.map(id => ({ id, to: 'pass' as const })) },
  })
}

describe('fitScanResults: the stored results stay under the column cap', () => {
  it('jsonbTextBytes counts the spaces Postgres adds after , and : outside strings, and UTF-8 bytes', () => {
    expect(jsonbTextBytes([])).toBe(2)
    expect(jsonbTextBytes([{ a: 1, b: [1, 2] }])).toBe('[{"a": 1, "b": [1, 2]}]'.length)
    expect(jsonbTextBytes(['a,b:c', 'x'])).toBe('["a,b:c", "x"]'.length)
    expect(jsonbTextBytes(['a\\"b,'])).toBe('["a\\\\\\"b,"]'.length)
    expect(jsonbTextBytes(['é'])).toBe(6)   // ["é"]: é is 2 bytes
  })

  it('the rows that fit are a prefix (the best ones), the rest are counted', () => {
    const rows = Array.from({ length: 500 }, (_, i) => fat(i))
    expect(jsonbTextBytes(rows)).toBeGreaterThan(SCAN_BYTES_BUDGET)
    const out = fitScanResults(rows)
    expect(out.rows).toEqual(rows.slice(0, out.rows.length))
    expect(out.dropped).toBe(500 - out.rows.length)
    expect(jsonbTextBytes(out.rows)).toBeLessThanOrEqual(SCAN_BYTES_BUDGET)
    expect(jsonbTextBytes(rows.slice(0, out.rows.length + 1))).toBeGreaterThan(SCAN_BYTES_BUDGET)
  })

  it('rows that fit are kept whole; a custom budget', () => {
    const rows = [row('A'), row('B')]
    expect(fitScanResults(rows)).toEqual({ rows, dropped: 0 })
    const one = jsonbTextBytes([rows[0]])
    expect(fitScanResults(rows, one)).toEqual({ rows: [rows[0]], dropped: 1 })
    expect(fitScanResults(rows, one - 1)).toEqual({ rows: [], dropped: 2 })
    expect(fitScanResults(rows, jsonbTextBytes(rows))).toEqual({ rows, dropped: 0 })
  })

  it('the budget leaves 10% of the 262144-byte cap', () => {
    expect(SCAN_BYTES_BUDGET).toBe(Math.floor(262144 * 0.9))
  })
})

describe('runScan keeps the best rows when it cuts', () => {
  it('more than SCAN_ROWS_MAX: the failing stocks (sorted last) are the ones cut, though first by ticker', () => {
    const fails = [0, 1, 2].map(i => mk(`A${i}`, { cap: 1e8 }))
    const ok = Array.from({ length: SCAN_ROWS_MAX }, (_, i) => mk(`T${String(i).padStart(4, '0')}`, { cap: 1e10 }))
    const out = runScan({ universe: { kind: 'lt_universe' }, sortBy: 'gates_then_score' }, [...fails, ...ok], LT_CRITERIA_V2, {}, ctx)
    expect(out.rows.length).toBe(SCAN_ROWS_MAX)
    expect(out.truncated).toBe(3)
    expect(out.rows.some(r => r.ticker.startsWith('A'))).toBe(false)
    expect(jsonbTextBytes(out.rows)).toBeLessThanOrEqual(SCAN_BYTES_BUDGET)
  })
})

describe('withDelta: a previous run of an unexpected shape counts as no previous run', () => {
  const cur = [row('MU')]
  it.each([
    ['null results', { criteria_v: 3, results: null }],
    ['results not an array', { criteria_v: 3, results: { MU: 1 } }],
    ['criteria_v a string', { criteria_v: '3', results: [row('MU')] }],
    ['not an object', 'x'],
  ])('%s', (_, prev) => {
    expect(withDelta(cur, 3, prev as never)).toEqual({ rows: cur, rulesChanged: false })
  })

  it('a malformed row in the previous run is skipped; the others still give a delta', () => {
    const prev = { criteria_v: 3, results: [{ ticker: 'MU', gates: null }, 'junk', null, row('NVDA', { marginMid: 40 })] }
    const r = withDelta([row('MU'), row('NVDA')], 3, prev as never)
    expect(r.rows[0].delta).toBeUndefined()
    expect(r.rows[1].delta).toEqual({ gates: 0, score: 0, marginMid: 10, crossed: [] })
  })

  it.each([
    ['passed missing', { ticker: 'MU', status: 'pass', gates: { pass: 4, failed: [] }, score: null, marginMid: 1 }],
    ['failed missing', { ticker: 'MU', status: 'pass', gates: { pass: 4, passed: [] }, score: null, marginMid: 1 }],
    ['pass not a number', { ticker: 'MU', status: 'pass', gates: { pass: '4', passed: [], failed: [] }, score: null, marginMid: 1 }],
    ['status missing', { ticker: 'MU', gates: { pass: 4, passed: ['g1', 'g2', 'g3', 'g4'], failed: [] }, score: null, marginMid: 1 }],
    ['passed not strings', { ticker: 'MU', status: 'pass', gates: { pass: 4, passed: [1, 2, 3, 4], failed: [] }, score: null, marginMid: 1 }],
    ['failed not strings', { ticker: 'MU', status: 'pass', gates: { pass: 4, passed: ['g1', 'g2', 'g3', 'g4'], failed: [{}] }, score: null, marginMid: 1 }],
    ['score.pass not a number', { ticker: 'MU', status: 'pass', gates: { pass: 4, passed: [], failed: [] }, score: { pass: 'x' }, marginMid: 1 }],
    ['marginMid a string', { ticker: 'MU', status: 'pass', gates: { pass: 4, passed: [], failed: [] }, score: null, marginMid: '1' }],
  ])('a previous row with %s gives no delta and does not throw', (_, bad) => {
    expect(withDelta([row('MU')], 3, { criteria_v: 3, results: [bad] } as never).rows[0].delta).toBeUndefined()
  })
})

describe('fitScanResults keeps a prefix: a large row stops the cut', () => {
  it('rows after a row that does not fit are not kept, even when smaller', () => {
    const small = row('A'), big = fat(1), last = row('C')
    const budget = jsonbTextBytes([small, last])
    expect(jsonbTextBytes([small, big])).toBeGreaterThan(budget)
    expect(fitScanResults([small, big, last], budget)).toEqual({ rows: [small], dropped: 2 })
  })
})

describe('parseScanDef: the stored definition, checked in full', () => {
  it('accepts the three universes, the filters and both sorts; tickers trimmed and upper-cased', () => {
    expect(parseScanDef({ universe: { kind: 'tickers', tickers: [' mu', 'BRK.B'] }, sortBy: 'margin_mid' }))
      .toEqual({ universe: { kind: 'tickers', tickers: ['MU', 'BRK.B'] }, sortBy: 'margin_mid' })
    expect(parseScanDef({ universe: { kind: 'sector', sector: 'Energy' }, sortBy: 'gates_then_score', filters: { capMin: 0, sector: ['Energy'] } }))
      .toEqual({ universe: { kind: 'sector', sector: 'Energy' }, sortBy: 'gates_then_score', filters: { capMin: 0, sector: ['Energy'] } })
    expect(parseScanDef({ universe: { kind: 'lt_universe' }, sortBy: 'gates_then_score', filters: {} }))
      .toEqual({ universe: { kind: 'lt_universe' }, sortBy: 'gates_then_score', filters: {} })
    expect(parseScanDef({ universe: { kind: 'tickers', tickers: Array.from({ length: 200 }, (_, i) => `T${i}`) }, sortBy: 'margin_mid' })).not.toBeNull()
  })

  it.each([
    ['not an object', 'x'], ['no universe', { sortBy: 'margin_mid' }], ['universe an array', { universe: [], sortBy: 'margin_mid' }],
    ['unknown kind', { universe: { kind: 'all' }, sortBy: 'margin_mid' }],
    ['no tickers', { universe: { kind: 'tickers', tickers: [] }, sortBy: 'margin_mid' }],
    ['tickers not a list', { universe: { kind: 'tickers', tickers: 'MU' }, sortBy: 'margin_mid' }],
    ['201 tickers', { universe: { kind: 'tickers', tickers: Array.from({ length: 201 }, (_, i) => `T${i}`) }, sortBy: 'margin_mid' }],
    ['a bad ticker', { universe: { kind: 'tickers', tickers: ['MU', 'drop table'] }, sortBy: 'margin_mid' }],
    ['a ticker not text', { universe: { kind: 'tickers', tickers: ['MU', 7] }, sortBy: 'margin_mid' }],
    ['blank sector', { universe: { kind: 'sector', sector: '  ' }, sortBy: 'margin_mid' }],
    ['long sector', { universe: { kind: 'sector', sector: 'x'.repeat(81) }, sortBy: 'margin_mid' }],
    ['unknown sort', { universe: { kind: 'lt_universe' }, sortBy: 'score' }],
    ['no sort', { universe: { kind: 'lt_universe' } }],
    ['filters not an object', { universe: { kind: 'lt_universe' }, sortBy: 'margin_mid', filters: 3 }],
    ['negative capMin', { universe: { kind: 'lt_universe' }, sortBy: 'margin_mid', filters: { capMin: -1 } }],
    ['capMin text', { universe: { kind: 'lt_universe' }, sortBy: 'margin_mid', filters: { capMin: '1e9' } }],
    ['sector filter not a list', { universe: { kind: 'lt_universe' }, sortBy: 'margin_mid', filters: { sector: 'Energy' } }],
    ['sector filter blank', { universe: { kind: 'lt_universe' }, sortBy: 'margin_mid', filters: { sector: [''] } }],
    ['21 sector filters', { universe: { kind: 'lt_universe' }, sortBy: 'margin_mid', filters: { sector: Array.from({ length: 21 }, (_, i) => `S${i}`) } }],
  ])('refuses %s', (_, x) => {
    expect(parseScanDef(x)).toBeNull()
  })
})

describe('parseScanDef boundaries', () => {
  const tickers = (n: number) => ({ universe: { kind: 'tickers', tickers: Array.from({ length: n }, (_, i) => `T${i}`) }, sortBy: 'margin_mid' })
  it('200 tickers pass, 201 do not; 1 passes, 0 does not', () => {
    expect(parseScanDef(tickers(200))).not.toBeNull()
    expect(parseScanDef(tickers(201))).toBeNull()
    expect(parseScanDef(tickers(1))).not.toBeNull()
    expect(parseScanDef(tickers(0))).toBeNull()
  })
  it('sortBy: only gates_then_score and margin_mid', () => {
    for (const sortBy of ['gates_then_score', 'margin_mid']) expect(parseScanDef({ universe: { kind: 'lt_universe' }, sortBy })?.sortBy).toBe(sortBy)
    for (const sortBy of ['', 'Margin_mid', 'score', null, 1]) expect(parseScanDef({ universe: { kind: 'lt_universe' }, sortBy })).toBeNull()
  })
  it('capMin: 0 passes, below 0, NaN and Infinity do not', () => {
    const cap = (capMin: unknown) => parseScanDef({ universe: { kind: 'lt_universe' }, sortBy: 'margin_mid', filters: { capMin } })
    expect(cap(0)?.filters).toEqual({ capMin: 0 })
    expect(cap(-0.01)).toBeNull()
    expect(cap(Number.NaN)).toBeNull()
    expect(cap(Number.POSITIVE_INFINITY)).toBeNull()
  })
})

describe('scanRunRecord: the message is about the stored rows only', () => {
  it('a status change in a row cut by size is not in changes', () => {
    const ms = Array.from({ length: SCAN_ROWS_MAX }, (_, i) => mk(`T${String(i).padStart(4, '0')}`, { cap: 1e10 }))
    const def: ScanDef = { universe: { kind: 'lt_universe' }, sortBy: 'gates_then_score' }
    const base = runScan(def, ms, LT_CRITERIA_V2, {}, ctx).rows
    const prev = { criteria_v: 3, results: base.map(r => ({ ...r, status: 'pass' as const, gates: { ...r.gates, passed: ['x1', 'x2', 'x3', 'x4'] } })) }
    const rec = scanRunRecord(def, ms, LT_CRITERIA_V2, {}, ctx, 3, prev)
    expect(rec.truncated).toBeGreaterThan(0)
    expect(rec.changes.map(r => r.ticker)).toEqual(rec.results.map(r => r.ticker))
    const kept = new Set(rec.results.map(r => r.ticker))
    expect(base.some(r => !kept.has(r.ticker))).toBe(true)
    expect(rec.changes.every(r => kept.has(r.ticker))).toBe(true)
  })
})

describe('scanCriteriaV: the rules version runs are compared on', () => {
  it('the stored lt_criteria version; the built-in set gets a value no stored version reaches', () => {
    expect(scanCriteriaV(7)).toBe(7)
    expect(scanCriteriaV(null)).toBe(BUILTIN_CRITERIA_V)
  })

  it('the built-in version is a fingerprint of the built-in rules: ≥ 1e9, an int under 2^31, and another for other rules', () => {
    expect(BUILTIN_CRITERIA_V).toBe(builtinCriteriaV(LT_CRITERIA_V2))
    expect(Number.isInteger(BUILTIN_CRITERIA_V)).toBe(true)
    expect(BUILTIN_CRITERIA_V).toBeGreaterThanOrEqual(1_000_000_000)
    expect(BUILTIN_CRITERIA_V).toBeLessThan(2 ** 31)
    const edited = { ...LT_CRITERIA_V2, cap: { ...LT_CRITERIA_V2.cap, min: LT_CRITERIA_V2.cap.min + 1 } }
    expect(builtinCriteriaV(edited)).not.toBe(BUILTIN_CRITERIA_V)
    // key order does not matter; the same rules give the same number
    const reordered = Object.fromEntries(Object.entries(LT_CRITERIA_V2).reverse()) as typeof LT_CRITERIA_V2
    expect(builtinCriteriaV(reordered)).toBe(BUILTIN_CRITERIA_V)
    expect(builtinCriteriaV(structuredClone(LT_CRITERIA_V2))).toBe(BUILTIN_CRITERIA_V)
  })

  it('every rule set, not only the built-in one, gives a whole number in [1e9, 2^31): above any stored version, fits int', () => {
    const configs: unknown[] = [
      LT_CRITERIA_V2, LT_CRITERIA_V1, {}, [], null, 0, 'x',
      { ...LT_CRITERIA_V2, cap: { ...LT_CRITERIA_V2.cap, min: 0 } },
      { ...LT_CRITERIA_V2, cap: { ...LT_CRITERIA_V2.cap, min: 1e15 } },
      { ...LT_CRITERIA_V2, note: 'é'.repeat(5000) },
    ]
    for (let i = 0; i < 200; i++) configs.push({ ...LT_CRITERIA_V2, cap: { ...LT_CRITERIA_V2.cap, min: i * 1_000_003 } })
    const seen = new Set<number>()
    for (const c of configs) {
      const v = builtinCriteriaV(c as typeof LT_CRITERIA_V2)
      expect(Number.isInteger(v), JSON.stringify(c)?.slice(0, 60)).toBe(true)
      expect(v).toBeGreaterThanOrEqual(1_000_000_000)
      expect(v).toBeLessThan(2 ** 31)
      seen.add(v)
    }
    expect(seen.size).toBeGreaterThan(200)   // the cap edits all differ
  })

  it('a run on the built-in rules, then one on stored version 1: rules updated, no delta', () => {
    const ms = [mk('AAA', { cap: 1e10 })]
    const def: ScanDef = { universe: { kind: 'lt_universe' }, sortBy: 'margin_mid' }
    const first = scanRunRecord(def, ms, LT_CRITERIA_V2, {}, ctx, scanCriteriaV(null), null)
    const second = scanRunRecord(def, ms, LT_CRITERIA_V2, {}, ctx, scanCriteriaV(1), { criteria_v: scanCriteriaV(null), results: first.results })
    expect(second.rulesChanged).toBe(true)
    expect(second.results[0].delta).toBeUndefined()
  })
})

describe('scanRunRecord: runScan, then withDelta, then fitScanResults', () => {
  const ms = Array.from({ length: SCAN_ROWS_MAX + 7 }, (_, i) => mk(`T${String(i).padStart(4, '0')}`, { cap: 1e10 }))
  const def: ScanDef = { universe: { kind: 'lt_universe' }, sortBy: 'gates_then_score' }

  it('equals the three steps in order; truncated counts the row cap and the byte cut', () => {
    const run = runScan(def, ms, LT_CRITERIA_V2, {}, ctx)
    // a previous run on the same rules where every stock passed every gate: each row gets a delta crossing nothing
    // but a status change, which makes the rows larger
    const prevRows = run.rows.map(r => ({ ...r, status: 'pass' as const, gates: { ...r.gates, passed: ['x1', 'x2', 'x3', 'x4'] } }))
    const prev = { criteria_v: 3, results: prevRows }
    const d = withDelta(run.rows, 3, prev)
    const fit = fitScanResults(d.rows)
    const rec = scanRunRecord(def, ms, LT_CRITERIA_V2, {}, ctx, 3, prev)
    expect(rec.results).toEqual(fit.rows)
    expect(rec.truncated).toBe(run.truncated + fit.dropped)
    expect(rec.truncated).toBe(7 + fit.dropped)
    expect(fit.dropped).toBeGreaterThan(0)
    expect(rec.missing).toEqual([])
    expect(rec.rulesChanged).toBe(false)
    expect(rec.changes).toEqual(statusChanges(fit.rows))
    expect(rec.changes.length).toBe(fit.rows.length)
    expect(jsonbTextBytes(rec.results)).toBeLessThanOrEqual(SCAN_BYTES_BUDGET)
  })

  it('another rules version: rulesChanged, no changes; missing tickers are passed on', () => {
    const rec = scanRunRecord({ universe: { kind: 'tickers', tickers: ['T0000', 'NOPE'] }, sortBy: 'margin_mid' }, ms, LT_CRITERIA_V2, {}, ctx, 4,
      { criteria_v: 3, results: [row('T0000', { status: 'fail' })] })
    expect(rec.rulesChanged).toBe(true)
    expect(rec.changes).toEqual([])
    expect(rec.missing).toEqual(['NOPE'])
    expect(rec.results.map(r => r.ticker)).toEqual(['T0000'])
  })
})

describe('scanMessage: the Telegram text of a scheduled scan', () => {
  const changed = (t: string, patch: Partial<ScanRow> = {}) =>
    row(t, { delta: { gates: 1, score: null, marginMid: 3, statusFrom: 'near', crossed: [] }, ...patch })

  it('none changed: no message', () => {
    expect(scanMessage('x', [])).toBeNull()
  })

  it('name escaped, status from and to, must and should counts, margin, the footer', () => {
    const text = scanMessage('13 <stocks>', [changed('MU', { marginMid: 52.4 }), changed('X', { status: 'fail', score: null, marginMid: null })])!
    expect(text).toContain('<b>סריקה שמורה: 13 &lt;stocks&gt;</b>')
    expect(text).toContain('• <b>MU</b>: חסר צעד אחד ← עומדת בכללים · חובה \u200e4/4\u200e · רצוי \u200e5/10\u200e · מרווח \u200e52%\u200e')
    expect(text).toContain('• <b>X</b>: חסר צעד אחד ← לא עומדת בכללים · חובה \u200e4/4\u200e\n')
    expect(text.endsWith(`<i>${DIGEST_FOOTER}</i>`)).toBe(true)
  })

  it('the scan name and the ticker are user input: escaped for Telegram HTML', () => {
    const text = scanMessage('<b>x</b>&', [changed('<i>T</i>&"')])!
    expect(text).toContain('<b>סריקה שמורה: &lt;b&gt;x&lt;/b&gt;&amp;</b>')
    expect(text).toContain('• <b>&lt;i&gt;T&lt;/i&gt;&amp;&quot;</b>:')
    expect(text).not.toContain('<b>x</b>')
    expect(text).not.toContain('<i>T</i>')
  })

  it(`at most DIGEST_LIST_MAX (${DIGEST_LIST_MAX}) stocks, then +N`, () => {
    const text = scanMessage('x', Array.from({ length: DIGEST_LIST_MAX + 2 }, (_, i) => changed(`T${i}`)))!
    expect(text.split('\n').filter(l => l.startsWith('•')).length).toBe(DIGEST_LIST_MAX)
    expect(text).toContain('\u200e+2\u200e')
    expect(scanMessage('x', Array.from({ length: DIGEST_LIST_MAX }, (_, i) => changed(`T${i}`)))).not.toContain('+')
  })
})
