import { afterEach, describe, expect, it, vi } from 'vitest'
import { addSessions, etInstant } from './marketClock'
import { DEMO_LABEL } from './planDemo'
import { DEFAULT_PLAN_SETTINGS } from './planRisk'
import { makePlan, type DayPlanRow, type Plan } from './planTypes'
import {
  ACT_NOW_MIN, loadDayPlan, loadHeartbeat, loadPlanView, loadScanInputs, loadSessionBars, markUntracked, mergeDayPlan, parseDayPlan, parseHeartbeat,
  planFromScan, planState, scanClock, sectionOf, toSections, tradesOpenedOn, UNTRACKED_NO_BARS, UNTRACKED_NOTE, workerChip, type Db, type LimitTrade,
  type PlanView, type StoredDayPlan,
} from './sessionData'

const DAY = '2026-12-02'
const S = DEFAULT_PLAN_SETTINGS
const at = (time: string, day = DAY) => etInstant(day, time)

type Call = [string, unknown[]]
type Result = { data: unknown; error: unknown }
/** A PostgREST stub: every from() starts a query that records its chain; `route` answers from the chain. */
function routeDb(route: (calls: Call[]) => Result) {
  const log: Call[][] = []
  const db = {
    from: (table: string) => {
      const calls: Call[] = [['from', [table]]]
      log.push(calls)
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'in', 'eq', 'gt', 'gte', 'lt', 'order', 'limit']) q[m] = (...args: unknown[]) => { calls.push([m, args]); return q }
      q.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve().then(() => route(calls)).then(ok, bad)
      return q
    },
  } as unknown as Db
  return { db, log }
}
const arg = (calls: Call[], m: string, col: string) => calls.find(c => c[0] === m && c[1][0] === col)?.[1][1]
const kindOf = (calls: Call[]) => arg(calls, 'eq', 'kind')
const ok = (data: unknown): Result => ({ data, error: null })
const fail: Result = { data: null, error: { code: '42703', message: 'column market_signals.updated_at does not exist' } }

/** The §2 example `day_plan` payload. */
const examplePayload = () => ({
  v: 1, symbol: 'ABC', day: DAY, as_of: '10:05', delayed: true, halted: false, price: { last: 13.6, prev_close: 12.4, high: 13.7, low: 13.0 },
  plans: [{
    key: `${DAY}:gap:ABC:long:1`, strategy: 'gap', side: 'long', seq: 1, status: 'waiting', quality: 'A',
    order: { type: 'STP', entry: 13.51, limit: null, tif: 'DAY' }, stop: 12.99, target: 14.55, targetR: 2, targetKind: 'R',
    partial: null, risk: 0.52, armedAt: '09:35', entryUntil: '15:55', exitBy: '15:55', holdSessions: null, sessionN: null,
    refs: { first5High: 13.5, first5Low: 13.0 }, checks: [{ key: 'Gap of at least {pct} at the open', vars: { pct: '5%' }, pass: true, level: 'required', value: '+6.5%', cite: 'gaps@01:37', assumption: false }],
    fill: null, triggeredAt: null, exit: null, rNow: null, rMax: null, notes: [],
  }, { key: 'x', strategy: 'unknownRule', side: 'long', status: 'waiting', order: { type: 'STP', entry: 1 } }],
})

const plan = (over: Partial<Plan> & Pick<Plan, 'strategy'>): Plan => makePlan({
  symbol: 'ABC', side: 'long', entryDay: DAY, order: { type: 'STP', entry: 10, limit: null, tif: 'DAY' }, stop: 9.5, target: 11, risk: 0.5, ...over,
})
const dayRow = (symbol: string, plans: Plan[], as_of: string | null = '10:30'): DayPlanRow =>
  ({ v: 1, symbol, day: DAY, as_of, delayed: true, halted: false, price: null, plans: plans.map(p => ({ ...p, symbol })) })

afterEach(() => { vi.unstubAllGlobals() })

describe('day_plan rows', () => {
  it('parses the §2 example, takes entryDay from the key and drops plans of unknown rules', () => {
    const r = parseDayPlan('ABC', DAY, examplePayload())!
    expect([r.as_of, r.delayed, r.halted, r.price]).toEqual(['10:05', true, false, { last: 13.6, prev_close: 12.4, high: 13.7, low: 13.0 }])
    expect(r.plans).toHaveLength(1)
    const p = r.plans[0]
    expect([p.symbol, p.entryDay, p.lastEntryDay, p.status, p.order.entry, p.stop, p.armedAt, p.refs.first5High, p.checks.length]).toEqual(['ABC', DAY, DAY, 'waiting', 13.51, 12.99, '09:35', 13.5, 1])
    expect(parseDayPlan('ABC', DAY, 'x')).toBeNull()
    expect(parseDayPlan('ABC', DAY, { plans: 'x' })!.plans).toEqual([])
  })

  it('merges by updated_at: the newer row of a symbol wins, new symbols are added', () => {
    const row = (s: string, entry: number) => parseDayPlan(s, DAY, { plans: [{ key: `${DAY}:gap:${s}:long:1`, strategy: 'gap', side: 'long', status: 'waiting', order: { type: 'STP', entry } }] })!
    const st = (s: string, t: string, e: number): StoredDayPlan => ({ symbol: s, updatedAt: t, row: row(s, e) })
    const held = [st('AAA', '2026-12-02T15:00:00Z', 1), st('BBB', '2026-12-02T15:05:00Z', 2)]
    const m = mergeDayPlan(held, [st('BBB', '2026-12-02T15:01:00Z', 99), st('AAA', '2026-12-02T15:10:00Z', 3), st('CCC', '2026-12-02T15:10:00Z', 4)])
    expect(m.map(x => [x.symbol, x.row.plans[0].order.entry])).toEqual([['AAA', 3], ['BBB', 2], ['CCC', 4]])
  })

  it('loads day_plan rows of the day after `since`, with the newest updated_at as the next watermark', async () => {
    const { db, log } = routeDb(() => ok([
      { symbol: 'ABC', payload: examplePayload(), updated_at: '2026-12-02T15:20:00Z' },
      { symbol: 'XYZ', payload: { plans: [] }, updated_at: '2026-12-02T15:25:00Z' },
      { symbol: null, payload: {}, updated_at: 'x' },
    ]))
    const r = (await loadDayPlan(DAY, '2026-12-02T15:00:00Z', db))!
    expect(log[0]).toEqual([['from', ['market_signals']], ['select', ['symbol, payload, updated_at']], ['eq', ['kind', 'day_plan']], ['eq', ['trading_day', DAY]],
      ['gt', ['updated_at', '2026-12-02T15:00:00Z']], ['order', ['updated_at', { ascending: true }]], ['limit', [1000]]])
    expect(r.rows.map(x => x.symbol)).toEqual(['ABC', 'XYZ'])
    expect(r.updatedAt).toBe('2026-12-02T15:25:00Z')
  })

  it('returns null, never throws, when the data or the migration is missing', async () => {
    expect(await loadDayPlan(DAY, null, routeDb(() => fail).db)).toBeNull()
    expect(await loadDayPlan(DAY, null, routeDb(() => ok([])).db)).toBeNull()
    expect(await loadDayPlan(DAY, null, null)).toBeNull()
    const throwing = { from: () => { throw new Error('boom') } } as unknown as Db
    expect(await loadDayPlan(DAY, null, throwing)).toBeNull()
    // with a watermark, nothing new is an empty update, not a missing table
    expect(await loadDayPlan(DAY, '2026-12-02T15:00:00Z', routeDb(() => ok([])).db)).toEqual({ day: DAY, rows: [], updatedAt: '2026-12-02T15:00:00Z' })
  })
})

describe('session bars and heartbeat', () => {
  it('loads session_bars by kind and symbols, parsed and sorted', async () => {
    const { db, log } = routeDb(() => ok([
      { symbol: 'ZZZ', payload: { m5: [['09:30', 1, 1.2, 0.9, 1.1, 100]], prev_close: 1 } },
      { symbol: 'AAA', payload: { m5: [] } },
      { symbol: 'BAD', payload: 'x' },
    ]))
    const rows = (await loadSessionBars(DAY, ['AAA', 'ZZZ'], db))!
    expect(log[0]).toEqual([['from', ['market_signals']], ['select', ['symbol, payload']], ['eq', ['kind', 'session_bars']], ['eq', ['trading_day', DAY]], ['in', ['symbol', ['AAA', 'ZZZ']]], ['limit', [500]]])
    expect(rows.map(r => [r.symbol, r.m5.length, r.asOf])).toEqual([['AAA', 0, null], ['ZZZ', 1, '09:35']])
    expect(await loadSessionBars(DAY, null, routeDb(() => fail).db)).toBeNull()
  })

  it('parses heartbeat v1 and v2', () => {
    expect(parseHeartbeat({ connected: true, at: '2026-12-02T15:00:00Z' })).toMatchObject({ v: 1, at: '2026-12-02T15:00:00Z', connected: true, phase: null, focus: {} })
    const v2 = parseHeartbeat({
      v: 2, connected: true, at: '2026-12-02T10:20:21-05:00', phase: 'open', lag_s: 915, delayed: true, as_of: '10:05', stale: false, focus: { ABC: 5, BAD: 'x' },
      budget: { used_10m: 31, cap_10m: 54, deferred: ['XYZ', 3] }, jobs: { gap: { at: '09:36', n: 7 } }, errors: ['162 pacing', { code: '1100' }, 5],
    }, '2026-12-02T15:20:30Z')!
    expect(v2).toEqual({
      v: 2, at: '2026-12-02T15:20:30Z', workerAt: '2026-12-02T10:20:21-05:00', connected: true, phase: 'open', lagS: 915, delayed: true, asOf: '10:05', stale: false, blocked: null, focus: { ABC: 5 },
      budget: { used10m: 31, cap10m: 54, deferred: ['XYZ'] }, jobs: { gap: { at: '09:36', n: 7 } }, errors: ['162 pacing', '1100'],
    })
    expect(parseHeartbeat({ connected: true })).toBeNull()
    expect(parseHeartbeat(null, '2026-12-02T15:00:00Z')).toBeNull()
  })

  it('loads the newest heartbeat only', async () => {
    const { db, log } = routeDb(() => ok([{ payload: { connected: false }, created_at: '2026-12-02T15:00:00Z' }]))
    expect((await loadHeartbeat(db))!.connected).toBe(false)
    expect(log[0]).toEqual([['from', ['market_signals']], ['select', ['payload, created_at']], ['eq', ['kind', 'heartbeat']], ['order', ['created_at', { ascending: false }]], ['limit', [1]]])
    expect(await loadHeartbeat(routeDb(() => ok([])).db)).toBeNull()
  })

  it('worker chip: online, idle, disconnected, offline after 20 min, unknown', () => {
    const hb = (p: Record<string, unknown>) => parseHeartbeat(p, '2026-12-02T15:00:00Z')
    const now = Date.parse('2026-12-02T15:10:00Z')
    expect(workerChip(hb({ connected: true, phase: 'open' }), now)).toEqual({ state: 'online', ageMin: 10 })
    expect(workerChip(hb({ connected: true, phase: 'idle' }), now).state).toBe('idle')
    expect(workerChip(hb({ connected: false }), now).state).toBe('disconnected')
    expect(workerChip(hb({ connected: true }), Date.parse('2026-12-02T15:21:00Z'))).toEqual({ state: 'offline', ageMin: 21 })
    expect(workerChip(null, now)).toEqual({ state: 'unknown', ageMin: null })
  })
})

// D0: an SC Swing (big bar +80% on 5M shares two sessions back, then an inside bar) and a Day After (+30% on 4× volume)
const flat = (n: number, close: number, volume: number, last: string) =>
  Array.from({ length: n }, (_, i) => [addSessions(last, i - (n - 1)), close, close * 1.01, close * 0.99, close, volume])
const scBars = (scanDay: string) => [...flat(30, 2, 200_000, addSessions(scanDay, -2)), [addSessions(scanDay, -1), 2.1, 3.6, 2.0, 3.3, 5_000_000], [scanDay, 3.2, 3.37, 3.05, 3.2, 1_500_000]]
const daBars = (scanDay: string) => {
  const big = addSessions(scanDay, -1)
  return [...flat(68, 12.5, 1e6, addSessions(big, -1)), [big, 15, 17, 14.8, 16.25, 4e6], [scanDay, 16.2, 16.8, 15.9, 16.5, 2e6]]
}
const opening = [['09:30', 16.5, 16.9, 16.4, 16.8, 3e5], ['09:35', 16.8, 17, 16.7, 16.9, 2e5], ['09:40', 16.9, 17.1, 16.8, 17, 2e5], ['09:45', 17, 17.05, 16.6, 16.7, 2e5], ['09:50', 16.7, 16.9, 16.5, 16.85, 2e5], ['09:55', 16.85, 17.0, 16.8, 16.95, 2e5]]

type Signal = { symbol: string; payload: Record<string, unknown>; created_at?: string }
/** market_signals for D0: daily_scan of `scanDay`, opening_bars of `openDay`, optionally day_plan rows. A select of
 * `payload->>at` (the freshness stamp) gets only symbol and at, as PostgREST would answer it. `scanAt` re-stamps the
 * scan (a re-run by the worker). */
function marketDb(o: { scanDay: string | null; openDay?: string | null; dayPlan?: Record<string, unknown[]>; failDayPlan?: boolean; heartbeat?: unknown; scanAt?: string }) {
  const stamped = (calls: Call[], rows: Signal[]) =>
    String(calls.find(c => c[0] === 'select')?.[1][0] ?? '').includes('payload->>at') ? rows.map(r => ({ symbol: r.symbol, at: r.payload.at ?? null })) : rows
  return routeDb(calls => {
    const kind = kindOf(calls)
    if (kind === 'day_plan') return o.failDayPlan ? fail : ok(o.dayPlan?.[arg(calls, 'eq', 'trading_day') as string] ?? [])
    if (kind === 'heartbeat') return ok(o.heartbeat ? [o.heartbeat] : [])
    if (kind === 'daily_scan') {
      const lt = arg(calls, 'lt', 'trading_day') as string | undefined
      if (lt !== undefined) return ok(o.scanDay && o.scanDay < lt ? [{ trading_day: o.scanDay }] : [])
      const d = arg(calls, 'eq', 'trading_day') as string
      return ok(d === o.scanDay ? stamped(calls, [
        { symbol: 'SCSW', payload: { sources: ['RECENT_MOVER'], stock_type: 'COMMON', at: o.scanAt ?? `${d}T21:35:00Z`, bars: scBars(d) }, created_at: `${d}T21:36:00Z` },
        { symbol: 'DAFT', payload: { sources: ['RECENT_MOVER'], bars: daBars(d) }, created_at: `${d}T21:36:00Z` },
        { symbol: 'NOBARS', payload: {}, created_at: `${d}T21:36:00Z` },
      ] as Signal[]) : [])
    }
    if (kind === 'opening_bars') return ok(arg(calls, 'eq', 'trading_day') === o.openDay ? stamped(calls, [{ symbol: 'DAFT', payload: { bars: opening, at: `${o.openDay}T15:12:00Z` } }]) : [])
    return fail
  })
}
/** The full payload downloads in a log (the stamp queries select only symbol and at). */
const fullLoads = (log: Call[][], kind: string) => log.filter(c => kindOf(c) === kind && arg(c, 'eq', 'trading_day') !== undefined
  && String(c.find(x => x[0] === 'select')?.[1][0]).includes('payload') && !String(c.find(x => x[0] === 'select')?.[1][0]).includes('->>')).length

describe('D0: the plan built in the browser from daily_scan and opening_bars', () => {
  it('loads the newest scan before the day and that day’s opening bars', async () => {
    const prev = addSessions(DAY, -1)
    const { db, log } = marketDb({ scanDay: prev, openDay: DAY })
    const s = (await loadScanInputs(DAY, db))!
    expect([s.scanDay, s.at, s.openingDay, s.candidates.map(c => c.symbol), [...s.opening!.keys()]]).toEqual([prev, `${prev}T21:36:00Z`, DAY, ['DAFT', 'SCSW'], ['DAFT']])
    expect(log[0]).toEqual([['from', ['market_signals']], ['select', ['trading_day']], ['eq', ['kind', 'daily_scan']], ['lt', ['trading_day', DAY]], ['order', ['trading_day', { ascending: false }]], ['limit', [1]]])
    // the worker's IBKR stock_type is read when present; an older payload without it stays unknown
    expect(s.candidates.map(c => [c.symbol, c.stock_type])).toEqual([['DAFT', null], ['SCSW', 'COMMON']])
    expect(await loadScanInputs(DAY, marketDb({ scanDay: null }).db)).toBeNull()
    expect(await loadScanInputs(DAY, routeDb(() => fail).db)).toBeNull()
  })

  it('planFromScan: the evening gives the SC Swing GTC order; at 11:00 the Day After has its 10:00 levels', async () => {
    const prev = addSessions(DAY, -1)
    const inputs = (await loadScanInputs(DAY, marketDb({ scanDay: prev, openDay: DAY }).db))!
    const evening = planFromScan({ ...inputs, opening: null, openingDay: null }, { day: DAY, now: at('20:00', prev), settings: S })
    expect([evening.stale, evening.scanDay, evening.openingDay, evening.result.phase]).toEqual([false, prev, null, 'pre'])
    const sc = evening.result.plans.find(p => p.strategy === 'scSwing')!
    expect([sc.symbol, sc.status, sc.order.type, sc.order.tif, sc.order.entry]).toEqual(['SCSW', 'waiting', 'STP LMT', 'GTC', 3.38])
    expect(sc.checks.find(k => k.key === 'Not an ETF')!.pass).toBe(true)
    expect(evening.result.plans.find(p => p.strategy === 'dayAfter')!.status).toBe('forming')
    const late = planFromScan(inputs, { day: DAY, now: at('11:00'), settings: S })
    const da = late.result.plans.find(p => p.strategy === 'dayAfter')!
    expect([late.openingDay, da.status, da.order.entry, da.stop, da.armedAt]).toEqual([DAY, 'waiting', 17.11, 16.39, '10:00'])
    // a scan older than the previous session is flagged
    expect(planFromScan({ ...inputs, scanDay: addSessions(DAY, -2) }, { day: DAY, now: at('11:00'), settings: S }).stale).toBe(true)
  })

  it('a poll reuses the scan and the opening bars held while their stamps are unchanged (spec §5 Refresh)', async () => {
    const prev = addSessions(DAY, -1)
    const { db, log } = marketDb({ scanDay: prev, openDay: DAY })
    const first = (await loadScanInputs(DAY, db))!
    expect([fullLoads(log, 'daily_scan'), fullLoads(log, 'opening_bars')]).toEqual([1, 1])
    const again = (await loadScanInputs(DAY, db, first))!
    expect([fullLoads(log, 'daily_scan'), fullLoads(log, 'opening_bars')]).toEqual([1, 1])
    expect(again.candidates).toBe(first.candidates)
    expect(again.opening).toBe(first.opening)
    expect(log.slice(-2).map(c => c.find(x => x[0] === 'select')![1][0])).toEqual(['symbol, at:payload->>at', 'symbol, at:payload->>at'])
    // the worker re-ran the scan: its rows are downloaded again
    const rerun = marketDb({ scanDay: prev, openDay: DAY, scanAt: `${prev}T22:05:00Z` })
    const fresh = (await loadScanInputs(DAY, rerun.db, first))!
    expect(fullLoads(rerun.log, 'daily_scan')).toBe(1)
    expect(fresh.at).toBe(`${prev}T22:05:00Z`)
  })

  it('loadPlanView polls in scan mode download the scan once (the after-close view included)', async () => {
    const { db, log } = marketDb({ scanDay: addSessions(DAY, -1), openDay: DAY, failDayPlan: true })
    let v: PlanView | null = null
    for (const t of ['10:20', '10:21', '10:22']) v = await loadPlanView({ now: at(t), settings: S, db, demo: false, prev: v })
    expect([v!.source, fullLoads(log, 'daily_scan'), fullLoads(log, 'opening_bars')]).toEqual(['scan', 1, 1])
    // after the close today's session is shown from the same scan: still one download of it
    const late = marketDb({ scanDay: addSessions(DAY, -1), openDay: DAY, failDayPlan: true })
    let w: PlanView | null = null
    for (const t of ['16:10', '16:11']) w = await loadPlanView({ now: at(t), settings: S, db: late.db, demo: false, prev: w })
    expect([w!.source, w!.day, fullLoads(late.log, 'daily_scan')]).toEqual(['scan', DAY, 1])
  })
})

describe('sections', () => {
  it('puts each plan in its section by status, rule and the data clock', () => {
    const c = '10:30'
    const sec = (p: Partial<Plan> & Pick<Plan, 'strategy'>) => sectionOf(plan(p), DAY, c)
    expect(sec({ strategy: 'gap', status: 'triggered', fill: { price: 10, day: DAY, time: '09:40' } })).toBe('now')
    expect(sec({ strategy: 'scr', status: 'waiting', armedAt: '10:20' })).toBe('now')
    expect(sec({ strategy: 'scr', status: 'waiting', armedAt: '10:10' })).toBe('live')
    expect(sec({ strategy: 'gap', status: 'waiting', armedAt: '09:35' })).toBe('open')
    expect(sec({ strategy: 'dayAfter', status: 'forming' })).toBe('preopen')
    expect(sec({ strategy: 'dayAfter', status: 'waiting', armedAt: '10:00' })).toBe('open')
    expect(sec({ strategy: 'boll1', status: 'forming' })).toBe('preopen')
    expect(sec({ strategy: 'scSwing', status: 'waiting', order: { type: 'STP LMT', entry: 3.38, limit: 3.45, tif: 'GTC' } })).toBe('preopen')
    expect(sec({ strategy: 'scSwing', status: 'triggered', fill: { price: 3.38, day: addSessions(DAY, -2), time: null } })).toBe('preopen')
    expect(sec({ strategy: 'boll2', status: 'waiting' })).toBe('preopen')
    expect(sec({ strategy: 'spring', status: 'waiting', armedAt: '10:00' })).toBe('live')
    expect(sec({ strategy: 'reversal', status: 'blocked', armedAt: '10:00' })).toBe('live')
    for (const s of ['stopped', 'target', 'eod', 'expired'] as const) expect(sec({ strategy: 'gap', status: s })).toBe('closed')
    expect(sec({ strategy: 'gap', status: 'near' })).toBe('near')
    expect(ACT_NOW_MIN).toBe(15)
  })

  it('toSections returns all six sections in page order, closed and near collapsed, items in engine order', () => {
    const rows = [
      dayRow('BBB', [plan({ strategy: 'gap', status: 'target' }), plan({ strategy: 'scr', status: 'waiting', armedAt: '10:25' })]),
      dayRow('AAA', [plan({ strategy: 'gap', status: 'near' }), plan({ strategy: 'scr', status: 'triggered', fill: { price: 10, day: DAY, time: '10:05' } })], '10:20'),
    ]
    const secs = toSections(rows, { day: DAY })
    expect(secs.map(s => [s.id, s.title, s.collapsed, s.items.map(i => `${i.row.symbol}:${i.plan.strategy}:${i.plan.status}`)])).toEqual([
      ['now', 'Act now', false, ['AAA:scr:triggered', 'BBB:scr:waiting']],
      ['preopen', 'Before the open', false, []],
      ['open', 'At the open', false, []],
      ['live', 'Live', false, []],
      ['closed', 'Closed today', true, ['BBB:gap:target']],
      ['near', 'Near misses', true, ['AAA:gap:near']],
    ])
    // an explicit clock wins over the rows' as_of
    expect(toSections(rows, { day: DAY, clock: '11:00' })[3].items.map(i => i.row.symbol)).toEqual(['BBB'])
  })

  it('scan mode: the clock is the wall clock less the data delay, never before the data, the close once it is over', () => {
    expect(scanClock(DAY, at('10:20'), '10:00')).toBe('10:05')
    expect(scanClock(DAY, at('10:05'), '10:00')).toBe('10:00')
    expect(scanClock(DAY, at('10:20'), '10:00', 0)).toBe('10:20')               // the heartbeat's lag when known
    expect(scanClock(DAY, at('10:05'), null)).toBe('09:50')
    expect(scanClock(DAY, at('16:30'), '10:00')).toBe('16:00')
    expect(scanClock(DAY, at('09:00', addSessions(DAY, 1)), '10:00')).toBe('16:00')
    expect(scanClock(DAY, at('20:00', addSessions(DAY, -1)), null)).toBeNull()  // the evening before: no clock yet
    expect(scanClock(DAY, at('09:40'), null)).toBeNull()                        // 09:25 is before the open
  })

  it('scan mode: plans whose window passed after the last bar held are labelled and leave Act now', () => {
    const rows = [dayRow('AAA', [
      plan({ strategy: 'gap', status: 'triggered', fill: { price: 10, day: DAY, time: '09:45' }, exitBy: '15:55' }),
      plan({ strategy: 'dayAfter', status: 'waiting', armedAt: '10:00', entryUntil: '15:55', exitBy: '15:55' }),
      plan({ strategy: 'scSwing', status: 'waiting', exitBy: null, lastEntryDay: addSessions(DAY, 2) }),
      plan({ strategy: 'scr', status: 'expired', exitBy: '15:55' }),
    ], '10:00')]
    expect(markUntracked(rows, { day: DAY, clock: '15:30', asOf: '10:00' })).toEqual(rows)
    const late = markUntracked(rows, { day: DAY, clock: '16:00', asOf: '10:00' })
    const notes = late[0].plans.map(p => p.notes.map(n => n.key))
    expect(notes).toEqual([[UNTRACKED_NOTE], [UNTRACKED_NOTE], [UNTRACKED_NOTE], []])
    expect(late[0].plans[0].notes[0].vars).toEqual({ et: '10:00', israel: '17:00' })
    expect(markUntracked(late, { day: DAY, clock: '16:00', asOf: '10:00' })).toEqual(late)            // no second note
    expect(late[0].plans.map(p => sectionOf(p, DAY, '16:00'))).toEqual(['open', 'open', 'preopen', 'closed'])
    // between: the filled gap plan stays in Act now until its exitBy, the day-after order until its entry window ends
    expect(markUntracked(rows, { day: DAY, clock: '15:56', asOf: '10:00' })[0].plans.map(p => p.notes.length)).toEqual([1, 1, 0, 0])
    expect(markUntracked(rows, { day: DAY, clock: '16:00', asOf: null })[0].plans[1].notes[0].key).toBe(UNTRACKED_NO_BARS)
  })
})

describe('page states', () => {
  const ids = (b: { id: string }[]) => b.map(x => x.id)

  it('labels the demo, the browser-built plan, a stale scan, no data and the empty result', () => {
    expect(planState({ source: 'demo', day: DAY, now: at('13:42'), plans: 9 })).toEqual([{ id: 'demo', key: DEMO_LABEL, tone: 'info' }])
    const scan = planState({ source: 'scan', day: DAY, now: at('11:00'), plans: 0, scanDay: '2026-11-27', staleScan: true })
    expect(ids(scan)).toEqual(['scan', 'staleScan', 'empty'])
    expect(scan[0].key).toMatch(/^Live tracking not active/)
    expect(scan[1].vars).toEqual({ day: '2026-11-27' })
    expect(scan[2].key).toBe('No stock meets the rules right now. Zero is a normal result.')
    expect(ids(planState({ source: 'none', day: DAY, now: at('11:00'), plans: 0 }))).toEqual(['none'])
  })

  it('holiday, half day and an unknown calendar year', () => {
    const xmas = planState({ source: 'scan', day: '2026-12-28', now: at('12:00', '2026-12-25'), plans: 1 })
    expect(xmas.find(b => b.id === 'holiday')).toEqual({ id: 'holiday', key: 'NYSE closed: {holiday}. Next session {day}, {israel} Israel', vars: { holiday: 'Christmas', day: '2026-12-28', israel: '16:30' }, tone: 'info' })
    const half = planState({ source: 'scan', day: '2026-11-27', now: at('09:00', '2026-11-27'), plans: 1 })
    expect(half.find(b => b.id === 'halfDay')!.vars).toEqual({ reason: 'Day after Thanksgiving', et: '13:00', israel: '20:00' })
    expect(ids(planState({ source: 'scan', day: '2028-03-01', now: at('09:00', '2028-03-01'), plans: 1 }))).toContain('calendar')
  })

  it('worker states: disconnected, stale heartbeat or bars during the session, delayed data', () => {
    const hb = (p: Record<string, unknown>, t: string) => parseHeartbeat(p, new Date(at(t)).toISOString())
    const fresh = hb({ connected: true, lag_s: 900, phase: 'open' }, '11:00')
    expect(ids(planState({ source: 'live', day: DAY, now: at('11:05'), heartbeat: fresh, asOf: '10:45', delayed: true, plans: 3 }))).toEqual(['delayed'])
    const delayed = planState({ source: 'live', day: DAY, now: at('11:05'), heartbeat: fresh, asOf: '10:45', delayed: true, plans: 3 })[0]
    expect([delayed.key, delayed.vars]).toEqual(['IBKR data {min} min delayed · as of {et} NY / {israel} Israel', { et: '10:45', israel: '17:45', min: 15 }])
    // no new bar for lag + 20 min, while the heartbeat is fresh and connected (the plan symbols got no bars)
    const noBars = planState({ source: 'live', day: DAY, now: at('11:20'), heartbeat: hb({ connected: true, lag_s: 900 }, '11:15'), asOf: '10:40', plans: 3 })
    expect(noBars.find(b => b.id === 'stale')!.vars).toEqual({ min: 40 })
    // a normal 10-minute poll gap is not stale: lag 20 min, the next poll's rows not in yet a minute after it was due
    const gap = hb({ connected: true, lag_s: 1220 }, '12:20')
    expect(ids(planState({ source: 'live', day: DAY, now: at('12:31'), heartbeat: gap, asOf: '12:00', plans: 3 }))).toEqual([])
    expect(ids(planState({ source: 'live', day: DAY, now: at('12:41'), heartbeat: hb({ connected: true, lag_s: 1220 }, '12:35'), asOf: '12:00', plans: 3 }))).toEqual(['stale'])
    // the plan's clock is the rows with an open plan: a fresh worker clock (other symbols' bars) does not hide a frozen plan
    const busy = hb({ connected: true, lag_s: 900, as_of: '11:05', stale: false }, '11:15')
    expect(planState({ source: 'live', day: DAY, now: at('11:20'), heartbeat: busy, asOf: '11:05', trackedAsOf: '10:40', plans: 3 })
      .find(b => b.id === 'stale')!.vars).toEqual({ min: 40 })
    // no open plan left (stopped, near misses): their rows are not polled any more, so the worker's own check decides
    expect(ids(planState({ source: 'live', day: DAY, now: at('11:20'), heartbeat: busy, asOf: '10:40', trackedAsOf: null, plans: 3 }))).toEqual([])
    const frozen = hb({ connected: true, lag_s: 900, as_of: '10:35', stale: true }, '11:15')
    expect(planState({ source: 'live', day: DAY, now: at('11:20'), heartbeat: frozen, asOf: '10:40', trackedAsOf: null, plans: 3 })
      .find(b => b.id === 'stale')!.vars).toEqual({ min: 45 })
    expect(parseHeartbeat({ as_of: '10:35', stale: true }, '2026-12-02T16:15:00Z')).toMatchObject({ asOf: '10:35', stale: true })
    expect(parseHeartbeat({ as_of: 'soon', stale: 'yes' }, '2026-12-02T16:15:00Z')).toMatchObject({ asOf: null, stale: null })
    // blocked: the account is open on another device (worker BLOCK), a different banner text than a TWS disconnect
    const blockedHb = hb({ connected: false, blocked: true }, '11:15')
    expect(planState({ source: 'live', day: DAY, now: at('11:20'), heartbeat: blockedHb, asOf: '11:05', plans: 3 }).find(b => b.id === 'disconnected')!.key)
      .toBe('The IBKR account is open on another device: no new data and statuses are frozen until you sign out there')
    expect(parseHeartbeat({ connected: false, blocked: true }, '2026-12-02T16:15:00Z')).toMatchObject({ connected: false, blocked: true })
    expect(parseHeartbeat({ connected: false, blocked: 'yes' }, '2026-12-02T16:15:00Z')).toMatchObject({ blocked: null })
    // heartbeat older than 20 min
    const old = planState({ source: 'live', day: DAY, now: at('11:30'), heartbeat: hb({ connected: true }, '11:00'), asOf: '11:25', plans: 3 })
    expect(old.find(b => b.id === 'stale')!.vars).toEqual({ min: 30 })
    expect(ids(planState({ source: 'live', day: DAY, now: at('11:05'), heartbeat: hb({ connected: false }, '11:00'), asOf: '11:00', plans: 3 }))).toEqual(['disconnected'])
    // outside the session a quiet worker is not stale
    expect(ids(planState({ source: 'live', day: DAY, now: at('20:00', addSessions(DAY, -1)), heartbeat: null, plans: 3 }))).toEqual([])
  })
})

describe('loadPlanView', () => {
  it('demo: the fictional day through the engine, with no network at all', async () => {
    const fetch = vi.fn(() => { throw new Error('network') })
    vi.stubGlobal('fetch', fetch)
    const from = vi.fn()
    const v = await loadPlanView({ now: at('12:00'), settings: S, demo: true, db: { from } as unknown as Db })
    expect([v.source, v.day, v.asOf, v.phase]).toEqual(['demo', DAY, '13:40', 'open'])
    expect(v.banners[0]).toEqual({ id: 'demo', key: DEMO_LABEL, tone: 'info' })
    expect(v.sections.every(s => s.items.length > 0)).toBe(true)
    expect(from).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('live: the stale check reads only rows with an open plan, else the worker\'s own check', async () => {
    const view = async (status: string, stale: boolean) => {
      const base = examplePayload()
      const row = { ...base, plans: [{ ...base.plans[0], status }] }  // as_of 10:05, no new bar since
      const { db } = routeDb(calls => {
        const kind = kindOf(calls)
        if (kind === 'heartbeat') return ok([{ payload: { connected: true, lag_s: 900, as_of: stale ? '10:05' : '10:50', stale }, created_at: '2026-12-02T15:55:00Z' }])
        if (kind === 'day_plan') return ok([{ symbol: 'ABC', payload: row, updated_at: '2026-12-02T15:06:00Z' }])
        return fail
      })
      return (await loadPlanView({ now: at('11:00'), settings: S, db, demo: false })).banners.map(b => b.id)
    }
    expect(await view('waiting', false)).toContain('stale')    // an open plan whose bars stopped: frozen
    expect(await view('stopped', false)).not.toContain('stale') // closed: its row is not polled any more
    expect(await view('stopped', true)).toContain('stale')     // …but the worker itself has no new bars
  })

  it('live: day_plan rows, then incremental polls merged by updated_at', async () => {
    let rows: unknown[] = [{ symbol: 'ABC', payload: examplePayload(), updated_at: '2026-12-02T15:20:00Z' }]
    const { db, log } = routeDb(calls => {
      const kind = kindOf(calls)
      if (kind === 'heartbeat') return ok([{ payload: { connected: true, lag_s: 900 }, created_at: '2026-12-02T15:21:00Z' }])
      if (kind === 'day_plan') return ok(rows)
      return fail
    })
    const v1 = await loadPlanView({ now: at('10:22'), settings: S, db, demo: false })
    expect([v1.source, v1.day, v1.updatedAt, v1.asOf, v1.delayed]).toEqual(['live', DAY, '2026-12-02T15:20:00Z', '10:05', true])
    expect(v1.sections.find(s => s.id === 'open')!.items.map(i => i.plan.key)).toEqual([`${DAY}:gap:ABC:long:1`])
    const base = examplePayload()
    const moved = { ...base, plans: [{ ...base.plans[0], status: 'triggered', fill: { price: 13.51, day: DAY, time: '10:05' } }] }
    rows = [{ symbol: 'ABC', payload: moved, updated_at: '2026-12-02T15:26:00Z' }]
    const v2 = await loadPlanView({ now: at('10:27'), settings: S, db, demo: false, prev: v1 })
    const dp = log.filter(c => kindOf(c) === 'day_plan')
    expect(arg(dp[dp.length - 1], 'gt', 'updated_at')).toBe('2026-12-02T15:20:00Z')
    expect([v2.updatedAt, v2.sections[0].items.map(i => i.plan.status)]).toEqual(['2026-12-02T15:26:00Z', ['triggered']])
    // nothing new: the rows held stay
    rows = []
    const v3 = await loadPlanView({ now: at('10:28'), settings: S, db, demo: false, prev: v2 })
    expect([v3.source, v3.rows.length, v3.updatedAt]).toEqual(['live', 1, '2026-12-02T15:26:00Z'])
  })

  it('falls back to the evening scan (D0) when day_plan is missing, labelled live tracking not active', async () => {
    const prev = addSessions(DAY, -1)
    const v = await loadPlanView({ now: at('11:00'), settings: S, db: marketDb({ scanDay: prev, openDay: DAY, failDayPlan: true }).db, demo: false })
    expect([v.source, v.day, v.scanDay, v.openingDay, v.banners[0].id]).toEqual(['scan', DAY, prev, DAY, 'scan'])
    expect(v.result!.plans.map(p => [p.symbol, p.strategy, p.status])).toEqual(expect.arrayContaining([['DAFT', 'dayAfter', 'waiting'], ['SCSW', 'scSwing', 'waiting']]))
  })

  it('after the close, shows today while the next session’s scan is missing; then the next session', async () => {
    const tomorrow = addSessions(DAY, 1)
    const before = await loadPlanView({ now: at('16:10'), settings: S, db: marketDb({ scanDay: addSessions(DAY, -1), openDay: DAY }).db, demo: false })
    expect([before.source, before.day, before.banners.map(b => b.id)]).toEqual(['scan', DAY, ['scan', 'today']])
    const after = await loadPlanView({ now: at('16:45'), settings: S, db: marketDb({ scanDay: DAY, openDay: DAY }).db, demo: false })
    expect([after.source, after.day, after.phase]).toEqual(['scan', tomorrow, 'pre'])
    expect(after.result!.plans.find(p => p.strategy === 'dayAfter')).toBeDefined()
  })

  it('the daily limit counts the trades of the session shown: tonight’s plans for the next session are not blocked', async () => {
    const prev = addSessions(DAY, -1)
    // 16:40 ET on the session before DAY (23:40 Israel): the page shows DAY; two trades were opened that evening's session
    const evening = await loadPlanView({ now: at('16:40', prev), settings: S, db: marketDb({ scanDay: prev, failDayPlan: true }).db, demo: false, tradesToday: 2 })
    expect([evening.source, evening.day, evening.tradesToday]).toEqual(['scan', DAY, 0])
    expect(evening.result!.plans.filter(p => p.status !== 'near').map(p => p.status)).toEqual(expect.arrayContaining(['waiting']))
    expect(evening.result!.plans.some(p => p.status === 'blocked')).toBe(false)
    // during the session the same count blocks the orders that have not filled, also on a symbol the journal traded
    // today: re-entering it is a new trade (risk-full@15:38-15:50)
    const session = await loadPlanView({ now: at('11:00'), settings: S, db: marketDb({ scanDay: prev, openDay: DAY, failDayPlan: true }).db, demo: false,
      tradesToday: 2, takenToday: ['SCSW:long'] })
    expect(session.tradesToday).toBe(2)
    expect(session.result!.plans.filter(p => p.status !== 'near').map(p => [p.symbol, p.status])).toEqual(expect.arrayContaining([['DAFT', 'blocked'], ['SCSW', 'blocked']]))
    // the backend's rows get the journal's limit too
    const live = await loadPlanView({ now: at('10:22'), settings: S, db: marketDb({ scanDay: null, dayPlan: { [DAY]: [{ symbol: 'ABC', payload: examplePayload(), updated_at: '2026-12-02T15:20:00Z' }] } }).db,
      demo: false, tradesToday: 2 })
    expect([live.source, live.rows[0].plans[0].status, live.tradesToday]).toEqual(['live', 'blocked', 2])
  })

  it('tradesOpenedOn counts the journal’s trades opened on an ET session, with their symbol and side', () => {
    const tr = (symbol: string, status: LimitTrade['status'], opened_at: string | null, direction: LimitTrade['direction'] = 'LONG'): LimitTrade => ({ symbol, status, opened_at, direction })
    const trades = [
      tr('ABC', 'OPEN', '2026-12-02T14:40:00Z'),             // 09:40 ET on DAY
      tr('xyz', 'CLOSED', '2026-12-03T04:30:00Z', 'SHORT'),   // 23:30 ET on DAY (06:30 Israel the next morning)
      tr('ABC', 'CLOSED', '2026-12-02T15:10:00Z'),            // a second ABC long: counted, its own key
      tr('OLD', 'CLOSED', '2026-12-01T20:00:00Z'),            // the session before
      tr('PLN', 'PLANNED', null), tr('CXL', 'CANCELLED', '2026-12-02T15:00:00Z'), tr('BAD', 'OPEN', 'not a date'),
      { ...tr('QQQ', 'OPEN', '2026-12-02T14:31:00Z'), investment_horizon: 'LONG_TERM' as const }, // a long-term buy: not a day trade
      { ...tr('DEF', 'OPEN', '2026-12-02T14:32:00Z'), investment_horizon: 'SHORT_TERM' as const },
    ]
    expect(tradesOpenedOn(trades, DAY)).toEqual({ n: 4, taken: ['ABC:long', 'ABC:long', 'DEF:long', 'XYZ:short'] })
    expect(tradesOpenedOn(trades, addSessions(DAY, 1))).toEqual({ n: 0, taken: [] })
  })

  it('scan mode over the day: a 10:00 Day After sits in Act now for 15 minutes of data, then at the open; after the close it is labelled', async () => {
    const db = () => marketDb({ scanDay: addSessions(DAY, -1), openDay: DAY, failDayPlan: true }).db
    const ids = (v: PlanView, id: string) => v.sections.find(s => s.id === id)!.items.map(i => `${i.plan.symbol}:${i.plan.strategy}`)
    const v1 = await loadPlanView({ now: at('10:20'), settings: S, db: db(), demo: false })
    expect(ids(v1, 'now')).toEqual(['DAFT:dayAfter'])
    const v2 = await loadPlanView({ now: at('15:30'), settings: S, db: db(), demo: false })
    expect([ids(v2, 'now'), ids(v2, 'open')]).toEqual([[], ['DAFT:dayAfter']])
    const v3 = await loadPlanView({ now: at('16:30'), settings: S, db: db(), demo: false })
    expect([v3.day, ids(v3, 'now')]).toEqual([DAY, []])
    const da = v3.rows.flatMap(r => r.plans).find(p => p.strategy === 'dayAfter')!
    expect([da.status, da.notes.find(n => n.key === UNTRACKED_NOTE)?.vars]).toEqual(['waiting', { et: '10:00', israel: '17:00' }])
  })

  it('nothing at all gives the none state; a failing client never throws', async () => {
    const none = await loadPlanView({ now: at('11:00'), settings: S, db: marketDb({ scanDay: null }).db, demo: false })
    expect([none.source, none.banners.map(b => b.id), none.sections.every(s => s.items.length === 0)]).toEqual(['none', ['none'], true])
    const throwing = { from: () => { throw new Error('boom') } } as unknown as Db
    const v = await loadPlanView({ now: at('11:00'), settings: S, db: throwing, demo: false })
    expect(v.source).toBe('none')
    const kept = await loadPlanView({ now: at('11:00'), settings: S, db: null, demo: false, prev: null as PlanView | null })
    expect(kept.source).toBe('none')
  })
})
