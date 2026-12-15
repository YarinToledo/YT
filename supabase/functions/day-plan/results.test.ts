import { describe, expect, it } from 'vitest'
import { CLOSED_STATUSES } from '../_shared/scan/planTypes.ts'
import { readFileSync } from 'node:fs'
import { badRow, contentRangeTotal, type InsertResult, dayPlanPagePath, loadAllPages, planResultRows, realDay, recordAndPrune, RESULT_BATCH, RESULT_STATUSES } from './results.ts'
import type { SignalRow } from './run.ts'

const plan = (o: Record<string, unknown>) => ({
  key: 'k1', symbol: 'AAPL', strategy: 'scSwing', side: 'long', entryDay: '2026-12-02', status: 'stopped', quality: 'A',
  order: { type: 'STP', entry: 100.5, limit: null, tif: 'DAY' }, stop: 99, risk: 1.5, fill: null, exit: null, rMax: null, sessionsHeld: 0, ...o,
})
const row = (day: string, plans: unknown[], symbol = 'AAPL'): SignalRow => ({ symbol, trading_day: day, payload: { v: 1, symbol, day, plans } })
const TODAY = '2026-12-15'
const AT = '2026-12-15T21:20:00.000Z'
const OK: InsertResult = { status: 201, code: null }
const st = (status: number, code: string | null = null): InsertResult => ({ status, code })
const CHECK = st(400, '23514')

describe('planResultRows: the plan_results rows of the final day plans (same rules as the migration backfill)', () => {
  it('its final statuses are CLOSED_STATUSES, near included', () => {
    expect([...RESULT_STATUSES].sort()).toEqual([...CLOSED_STATUSES].sort())
  })

  it('maps a closed, filled plan: entry, stop, risk, exit, R, rMax, sessions; risk_usd only for today', () => {
    const p = plan({ fill: { price: 100.5, day: '2026-12-12', time: '10:00' }, exit: { price: 99, day: TODAY, time: '11:00', reason: 'stop', r: -1 }, rMax: 0.4, sessionsHeld: 2 })
    expect(planResultRows([row(TODAY, [p])], TODAY, 50, AT)).toEqual([{
      plan_key: 'k1', result_day: TODAY, entry_day: '2026-12-02', symbol: 'AAPL', strategy: 'scSwing', side: 'long', quality: 'A',
      status: 'stopped', filled: true, entry: 100.5, stop: 99, risk: 1.5, exit_price: 99, exit_reason: 'stop', r_gross: -1,
      r_max: 0.4, sessions_held: 2, risk_usd: 50, plan: p, recorded_at: AT,
    }])
  })

  it('an earlier day (the rows about to be deleted) gets no risk_usd: the setting then is not known', () => {
    const [r] = planResultRows([row('2026-11-14', [plan({})])], TODAY, 50, AT)
    expect(r).toMatchObject({ result_day: '2026-11-14', risk_usd: null })
  })

  it('no or a bad risk_usd is null', () => {
    for (const usd of [null, 0, -5, Number.NaN, Infinity]) expect(planResultRows([row(TODAY, [plan({})])], TODAY, usd, AT)[0].risk_usd).toBeNull()
  })

  it('open plans are left out; near, blocked and expired are kept, unfilled', () => {
    const rows = planResultRows([row(TODAY, [
      plan({ key: 'a', status: 'waiting' }), plan({ key: 'b', status: 'triggered' }),
      plan({ key: 'c', status: 'near', quality: null }), plan({ key: 'd', status: 'blocked' }), plan({ key: 'e', status: 'expired' }),
    ])], TODAY, null, AT)
    expect(rows.map(r => [r.plan_key, r.status, r.filled, r.quality])).toEqual([['c', 'near', false, null], ['d', 'blocked', false, 'A'], ['e', 'expired', false, 'A']])
  })

  it('one row per key, from the first day it was final', () => {
    const rows = planResultRows([
      row('2026-12-12', [plan({ key: 'm', status: 'stopped', exit: { price: 99, reason: 'stop', r: -1 } })]),
      row('2026-12-11', [plan({ key: 'm', status: 'stopped', exit: { price: 99, reason: 'stop', r: -1 } })]),
      row('2026-12-10', [plan({ key: 'm', status: 'triggered' })]),
    ], TODAY, null, AT)
    expect(rows.map(r => [r.plan_key, r.result_day])).toEqual([['m', '2026-12-11']])
  })

  it('malformed entries are skipped, never thrown on; bad numbers become null', () => {
    const rows = planResultRows([
      row(TODAY, [
        'nope', null, plan({ key: '' }), plan({ key: 'x'.repeat(201) }), plan({ key: 's1', side: 'up' }), plan({ key: 's2', symbol: 'msft;drop' }),
        plan({ key: 's3', strategy: 'bad strategy' }), plan({ key: 'ok', risk: 'abc', rMax: '1.2', sessionsHeld: 1.7, quality: 'Z', entryDay: '12/2', stop: null,
          order: null, exit: { price: 'x', reason: 'boom', r: Number.NaN } }),
      ]),
      { symbol: 'X', trading_day: TODAY, payload: { plans: 'nope' } },
      { symbol: 'Y', trading_day: TODAY, payload: null },
    ], TODAY, null, AT)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ plan_key: 'ok', risk: null, r_max: null, sessions_held: 2, quality: null, entry_day: null, stop: null, entry: null,
      exit_price: null, exit_reason: null, r_gross: null })
  })
})

describe('real days and integers, as the migration casts them', () => {
  it('realDay: a calendar day only', () => {
    for (const d of ['2026-12-15', '2024-02-29', '2000-01-01']) expect(realDay(d), d).toBe(true)
    for (const d of ['2026-02-30', '2025-02-29', '2026-13-01', '2026-00-10', '2026-12-32', '12/2/2026', '2026-1-5', '', null, 20261215]) expect(realDay(d), String(d)).toBe(false)
  })

  it('entryDay that is not a real date is null; the row is kept', () => {
    const [r] = planResultRows([row(TODAY, [plan({ entryDay: '2026-02-30' })])], TODAY, null, AT)
    expect(r).toMatchObject({ plan_key: 'k1', entry_day: null })
  })

  it('a day_plan row whose trading_day is not a real date is skipped and logged', () => {
    const log: string[] = []
    const rows = planResultRows([row('2026-02-30', [plan({ key: 'bad-day' })]), row(TODAY, [plan({})])], TODAY, null, AT, m => log.push(m))
    expect(rows.map(r => r.plan_key)).toEqual(['k1'])
    expect(log).toHaveLength(1)
    expect(log[0]).toContain('2026-02-30')
  })

  it('sessionsHeld rounds half away from zero, as Postgres; outside integer it is null', () => {
    const held = (v: unknown) => planResultRows([row(TODAY, [plan({ sessionsHeld: v })])], TODAY, null, AT)[0].sessions_held
    expect([held(2.5), held(-2.5), held(2.4), held(0), held(2147483647), held(-2147483648)]).toEqual([3, -3, 2, 0, 2147483647, -2147483648])
    expect([held(2147483648), held(-2147483649), held(1e12), held(2147483647.6)]).toEqual([null, null, null, null])
  })
})

describe('reading every day_plan row: pages in a total order, checked against the exact count', () => {
  it('the page path orders by (trading_day, symbol) and pages by offset and limit', () => {
    expect(dayPlanPagePath(TODAY, '2026-11-15', 2000, 1000)).toBe(
      'market_signals?select=symbol,trading_day,payload&kind=eq.day_plan&or=(trading_day.eq.2026-12-15,trading_day.lt.2026-11-15)'
      + '&order=trading_day.asc,symbol.asc&offset=2000&limit=1000')
  })

  it('contentRangeTotal reads the exact total', () => {
    expect([contentRangeTotal('0-999/2500'), contentRangeTotal('*/0'), contentRangeTotal('0-9/*'), contentRangeTotal(null), contentRangeTotal('junk')])
      .toEqual([2500, 0, null, null, null])
  })

  const table = (n: number) => Array.from({ length: n }, (_, i) => row(TODAY, [plan({ key: `p${i}` })], `S${i}`))
  /** A server that returns at most `cap` rows per request, whatever the limit asked. */
  const server = (all: SignalRow[], cap = 1000, total: number | null = all.length) => {
    const asked: [number, number][] = []
    const page = async (offset: number, size: number) => { asked.push([offset, size]); return { rows: all.slice(offset, offset + Math.min(size, cap)), total } }
    return { page, asked }
  }

  it('reads page after page until a short page', async () => {
    const s = server(table(2500))
    expect(await loadAllPages(s.page, 1000)).toHaveLength(2500)
    expect(s.asked).toEqual([[0, 1000], [1000, 1000], [2000, 1000]])
    const exact = server(table(2000))
    expect(await loadAllPages(exact.page, 1000)).toHaveLength(2000)
    expect(exact.asked).toHaveLength(3)   // a full last page needs one more, empty, read
    expect(await loadAllPages(server([]).page, 1000)).toEqual([])
  })

  it('throws when fewer rows were read than counted (a server cap below the page size), or the count is unknown', async () => {
    await expect(loadAllPages(server(table(2500), 700).page, 1000)).rejects.toThrow('700 rows of 2500')
    await expect(loadAllPages(server(table(10), 1000, 11).page, 1000)).rejects.toThrow('10 rows of 11')
    await expect(loadAllPages(server(table(10), 1000, null).page, 1000)).rejects.toThrow('unknown')
  })

  it('the total is the first page\'s: a later page reporting another total does not change it', async () => {
    const all = table(2500)
    let n = 0
    const page = async (offset: number, size: number) => ({ rows: all.slice(offset, offset + size), total: n++ === 0 ? 2500 : 999 })
    expect(await loadAllPages(page, 1000)).toHaveLength(2500)
    let m = 0
    const shrinking = async (offset: number, size: number) => ({ rows: all.slice(offset, offset + size), total: m++ === 0 ? 2600 : 2500 })
    await expect(loadAllPages(shrinking, 1000)).rejects.toThrow('2500 rows of 2600')
  })

  it('stops after a bounded number of pages', async () => {
    await expect(loadAllPages(async () => ({ rows: table(1), total: 5 }), 1)).rejects.toThrow('pages')
  })
})

describe('recordAndPrune: day_plan rows are deleted only after every row was read and written', () => {
  const CUT = '2026-11-15'
  const setup = (o: { load?: () => Promise<SignalRow[]>; insert?: (r: { plan_key: string }[]) => InsertResult } = {}) => {
    const calls: string[] = []
    const inserted: { plan_key: string; risk_usd: number | null }[][] = []
    const deps = {
      load: o.load ?? (async () => [row(TODAY, [plan({})]), row('2026-11-13', [plan({ key: 'old', status: 'expired' })])]),
      insert: async (r: { plan_key: string; risk_usd: number | null }[]) => { calls.push(`insert ${r.length}`); inserted.push(r); return o.insert ? o.insert(r) : OK },
      pruneAlerts: async (c: string) => { calls.push(`alerts<${c}`) },
      prunePlans: async (c: string) => { calls.push(`plans<${c}`) },
      log: (m: string) => { calls.push(`log ${m}`) },
    }
    return { deps, calls, inserted }
  }

  it('writes today and the old rows, then prunes both', async () => {
    const { deps, calls, inserted } = setup()
    expect(await recordAndPrune(deps, TODAY, CUT, 50, AT)).toEqual({ recorded: 2, skipped: 0 })
    expect(calls).toEqual(['insert 2', `alerts<${CUT}`, `plans<${CUT}`])
    expect(inserted[0].map(r => [r.plan_key, r.risk_usd])).toEqual([['old', null], ['k1', 50]])
  })

  for (const [status, code] of [[404, 'PGRST205'], [401, null], [500, null], [503, null], [400, 'PGRST204'], [400, 'PGRST102'], [400, null], [400, '42703']] as const) {
    it(`an insert failing with ${status} ${code} (no table or column, bad request, auth, server) keeps day_plan rows, with no row-by-row retry`, async () => {
      const { deps, calls } = setup({ insert: () => st(status, code) })
      expect(await recordAndPrune(deps, TODAY, CUT, null, AT)).toEqual({ recorded: null, skipped: 0 })
      expect(calls.filter(c => c.startsWith('insert'))).toEqual(['insert 2'])
      expect(calls.filter(c => c.startsWith('plans<'))).toEqual([])
      expect(calls).toContain(`alerts<${CUT}`)
      expect(calls.some(c => c.startsWith('log ') && c.includes('kept'))).toBe(true)
    })
  }

  it('a batch refused with 400 is retried row by row; the bad row is skipped and logged; then day_plan is pruned', async () => {
    const { deps, calls } = setup({ insert: r => (r.some(x => x.plan_key === 'old') ? CHECK : OK) })
    expect(await recordAndPrune(deps, TODAY, CUT, null, AT)).toEqual({ recorded: 1, skipped: 1 })
    expect(calls.filter(c => c.startsWith('insert'))).toEqual(['insert 2', 'insert 1', 'insert 1'])
    expect(calls.some(c => c.startsWith('log ') && c.includes('old') && c.includes('skipped'))).toBe(true)
    expect(calls).toContain(`plans<${CUT}`)
  })

  it('qa 3: every row refused, even with a data code, throws and keeps day_plan rows (no prune of everything)', async () => {
    const { deps, calls } = setup({ insert: () => CHECK })
    expect(await recordAndPrune(deps, TODAY, CUT, null, AT)).toEqual({ recorded: null, skipped: 0 })
    expect(calls.filter(c => c.startsWith('plans<'))).toEqual([])
    expect(calls.some(c => c.includes('refused all 2 rows'))).toBe(true)
  })

  it('qa 3: a 400 without a Postgres data code in the row-by-row retry (PGRST204) throws', async () => {
    let n = 0
    const { deps, calls } = setup({ insert: () => (++n === 1 ? CHECK : st(400, 'PGRST204')) })
    expect(await recordAndPrune(deps, TODAY, CUT, null, AT)).toEqual({ recorded: null, skipped: 0 })
    expect(calls.filter(c => c.startsWith('plans<'))).toEqual([])
  })

  it('a mixed batch, one row 23514 and one PGRST204, throws: the request error is not skipped as a bad row', async () => {
    // three rows, so the batch is not refused whole: only the PGRST204 decides
    const load = async () => [row(TODAY, [plan({ key: 'bad' }), plan({ key: 'schema' }), plan({ key: 'good' })])]
    const { deps, calls } = setup({ load, insert: r => (r.length > 1 || r[0].plan_key === 'bad' ? CHECK : r[0].plan_key === 'schema' ? st(400, 'PGRST204') : OK) })
    expect(await recordAndPrune(deps, TODAY, CUT, null, AT)).toEqual({ recorded: null, skipped: 0 })
    expect(calls.filter(c => c.startsWith('insert'))).toEqual(['insert 3', 'insert 1', 'insert 1'])
    expect(calls.filter(c => c.startsWith('plans<'))).toEqual([])
    expect(calls.some(c => c.includes('PGRST204') && c.includes('kept'))).toBe(true)
  })

  it('in the row-by-row retry, a failure other than 400 keeps day_plan rows', async () => {
    let n = 0
    const { deps, calls } = setup({ insert: () => (++n === 1 ? CHECK : n === 2 ? OK : st(503)) })
    expect(await recordAndPrune(deps, TODAY, CUT, null, AT)).toEqual({ recorded: null, skipped: 0 })
    expect(calls.filter(c => c.startsWith('plans<'))).toEqual([])
  })

  it('a failed or partial load keeps day_plan rows too', async () => {
    const { deps, calls } = setup({ load: async () => { throw new Error('day_plan read 1000 rows of 1200') } })
    expect(await recordAndPrune(deps, TODAY, CUT, null, AT)).toEqual({ recorded: null, skipped: 0 })
    expect(calls.filter(c => c.startsWith('plans<') || c.startsWith('insert'))).toEqual([])
    expect(calls.some(c => c.includes('1000 rows of 1200'))).toBe(true)
  })

  it('a failure in a later batch keeps them as well; nothing final still prunes', async () => {
    const many = Array.from({ length: RESULT_BATCH + 3 }, (_, i) => plan({ key: `k${i}` }))
    let n = 0
    const { deps, calls } = setup({ load: async () => [row(TODAY, many)], insert: () => (++n === 2 ? st(500) : OK) })
    expect(await recordAndPrune(deps, TODAY, CUT, null, AT)).toEqual({ recorded: null, skipped: 0 })
    expect(calls.filter(c => c.startsWith('insert'))).toEqual([`insert ${RESULT_BATCH}`, 'insert 3'])
    expect(calls.filter(c => c.startsWith('plans<'))).toEqual([])
    const empty = setup({ load: async () => [row(TODAY, [plan({ status: 'waiting' })])] })
    expect(await recordAndPrune(empty.deps, TODAY, CUT, null, AT)).toEqual({ recorded: 0, skipped: 0 })
    expect(empty.calls).toEqual([`alerts<${CUT}`, `plans<${CUT}`])
  })

  it('a day_plan row with a bad trading_day is logged by recordAndPrune', async () => {
    const { deps, calls } = setup({ load: async () => [row('2026-02-30', [plan({ key: 'x' })]), row(TODAY, [plan({})])] })
    expect(await recordAndPrune(deps, TODAY, CUT, null, AT)).toEqual({ recorded: 1, skipped: 0 })
    expect(calls.some(c => c.startsWith('log ') && c.includes('2026-02-30'))).toBe(true)
  })

  it('prune errors are ignored', async () => {
    const { deps } = setup()
    deps.prunePlans = async () => { throw new Error('x') }
    deps.pruneAlerts = async () => { throw new Error('y') }
    await expect(recordAndPrune(deps, TODAY, CUT, null, AT)).resolves.toEqual({ recorded: 2, skipped: 0 })
  })
})

describe('badRow: only a Postgres data or integrity error is the row\'s fault', () => {
  it('classes 22 and 23 with 400 are; PGRST codes, other classes, no code or another status are not', () => {
    for (const c of ['22007', '22008', '22003', '23502', '23514', '23505', '22P02']) expect(badRow(st(400, c)), c).toBe(true)
    for (const c of ['PGRST204', 'PGRST102', 'PGRST100', '42703', '42P01', '25P02', '2', '230000', 'x23514', null]) expect(badRow(st(400, c)), String(c)).toBe(false)
    expect(badRow(st(409, '23505'))).toBe(false)
    expect(badRow(st(500, '23514'))).toBe(false)
  })
})

describe('index.ts wiring (read as text)', () => {
  const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')
  it('the load pages with dayPlanPagePath, asks for the exact count and reads the total from Content-Range', () => {
    expect(src).toMatch(/load: \(day, cutoff\) => loadAllPages\(async \(offset, size\) =>/)
    expect(src).toMatch(/db\(dayPlanPagePath\(day, cutoff, offset, size\), \{ prefer: 'count=exact' \}\)/)
    expect(src).toMatch(/contentRangeTotal\(r\.headers\.get\('content-range'\)\)/)
    expect(src).not.toMatch(/kind=eq\.day_plan&or=\(/)   // no unpaged read left
  })
  it('the insert returns the HTTP status and ignores duplicates', () => {
    expect(src).toMatch(/plan_results\?on_conflict=plan_key', \{ method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal'/)
    expect(src).toMatch(/return \{ status: r\.status, code: typeof code === 'string' \? code : null \}/)
    expect(src).toMatch(/code = \(JSON\.parse\(text\) as \{ code\?: unknown \}\)\.code/)
  })
})
