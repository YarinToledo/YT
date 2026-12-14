import { describe, expect, it } from 'vitest'
import { addSessions, etInstant } from '../_shared/scan/marketClock.ts'
import {
  alertRowsAfterHead, canon, carriedPlans, contextFrom, DAILY_MESSAGE_CAP, freeMsgSlots, holdingsPath, holdingSymbols, MAX_KEEP_HOLDINGS, messagesSentOn, msgSlotKey, nextSessionSymbols, parseRequest, parseStored,
  readHoldings, runLive, runPreopen, splitUpserts, tradesOn, upsertBatches, type LiveInput, type PreopenInput, type RunContext, type SignalRow, type StoredAlert,
} from './run.ts'
import type { Plan } from '../_shared/scan/planTypes.ts'
import { LOSS_NOTE_KEY, lossState } from './loss.ts'
import { NOTE_KEY as EARN_NOTE } from './earnings.ts'

const DAY = '2026-12-02'
const PREV = addSessions(DAY, -1)
const at = (time: string, day = DAY) => etInstant(day, time)
const CTX: RunContext = contextFrom(null, 'https://app.example')
const r2 = (n: number) => Math.round(n * 100) / 100

type Raw = [string, number, number, number, number, number]
const b5 = (i: number, o: number, h: number, l: number, c: number, v = 100_000): Raw =>
  [`${String(9 + Math.floor((30 + 5 * i) / 60)).padStart(2, '0')}:${String((30 + 5 * i) % 60).padStart(2, '0')}`, o, h, l, c, v]
const flat = (n: number, close: number, volume: number, last = PREV): Raw[] =>
  Array.from({ length: n }, (_, i) => [addSessions(last, i - (n - 1)), close, r2(close * 1.01), r2(close * 0.99), close, volume])

/** GAPUP (as planEngine.test): +6% gap over 20.00 on heavy first-5-minute volume; entry 21.51 fills at 09:45. */
const gapM5: Raw[] = [b5(0, 21.2, 21.5, 21.0, 21.4, 150_000), b5(1, 21.4, 21.45, 21.2, 21.3), b5(2, 21.3, 21.4, 21.1, 21.35), b5(3, 21.35, 21.6, 21.3, 21.55),
  b5(4, 21.55, 22.7, 21.5, 22.6), ...Array.from({ length: 25 }, (_, i) => b5(5 + i, 22.6, 22.7, 22.5, 22.6))]
const bars = (symbol: string, m5: Raw[], over: Record<string, unknown> = {}): SignalRow => ({
  symbol, trading_day: DAY,
  payload: {
    v: 1, fetched_at: null, as_of: null, lag_s: 0, delayed: false, name: null, stock_type: 'COMMON', sources: [], prev_close: 20, prev_close_src: 'daily',
    daily: flat(70, 20, 2e6), prev_first5: [[addSessions(DAY, -2), 1, 1, 1, 1, 40_000], [PREV, 1, 1, 1, 1, 50_000]], m5, m5_live: null, m1: [], m1_live: null, ...over,
  },
})
const spy = () => bars('SPY', Array.from({ length: 30 }, (_, i) => b5(i, 600, 600.5, 599.5, 600)), { prev_close: 600, daily: flat(70, 600, 5e7), prev_first5: [] })
const quiet = () => bars('QUIET', Array.from({ length: 30 }, (_, i) => b5(i, 100, 100.2, 99.9, 100.1)), { prev_close: 100, daily: flat(70, 100, 1e6), prev_first5: [] })

const live = (over: Partial<LiveInput>): LiveInput => ({
  mode: 'live', now: at('09:41'), bars: [bars('GAPUP', gapM5), quiet(), spy()], symbols: ['SPY', 'GAPUP', 'QUIET'], todayStored: [], earlierStored: [],
  earlierDay: null, sent: [], trades: [], ctx: CTX, ...over,
})
/** What PostgREST gives back after an upsert: jsonb (keys reordered) on the stored row. */
const stored = (ups: { trading_day: string; symbol: string; payload: unknown }[]): SignalRow[] =>
  ups.map(u => ({ symbol: u.symbol, trading_day: u.trading_day, payload: reorder(JSON.parse(JSON.stringify(u.payload))) }))
const reorder = (x: unknown): unknown => (Array.isArray(x) ? x.map(reorder) : x && typeof x === 'object'
  ? Object.fromEntries(Object.entries(x as Record<string, unknown>).reverse().map(([k, v]) => [k, reorder(v)])) : x)
const sentOf = (day: string, evs: { key: string; event: string }[]): StoredAlert[] => evs.map(e => ({ plan_key: e.key, event: e.event, trading_day: day }))

describe('runLive', () => {
  it('upserts only changed rows: a rerun on the same bars writes nothing, new bars rewrite only that symbol', () => {
    const first = runLive(live({}))
    expect(first.upserts.map(u => u.symbol).sort()).toEqual(expect.arrayContaining(['GAPUP']))
    expect(first.reply).toMatchObject({ ok: true, asOf: '09:40', evaluated: 3, upserted: first.upserts.length })
    const again = runLive(live({ todayStored: stored(first.upserts), sent: sentOf(DAY, first.events) }))
    expect(again.upserts).toEqual([])
    expect(again.events).toEqual([])
    // later bars for GAPUP only: its row is rewritten (the order filled and reached 2R); SPY and QUIET are not
    const noon = runLive(live({ now: at('12:00') }))
    const moved = gapM5.map((b, i): Raw => (i === 29 ? [b[0], 22.6, 22.9, 22.5, 22.8, 100_000] : b))
    const later = runLive(live({ now: at('12:00'), bars: [bars('GAPUP', moved), quiet(), spy()], todayStored: stored(noon.upserts) }))
    expect(later.upserts.map(u => u.symbol)).toEqual(['GAPUP'])
    expect(later.upserts[0].payload.plans.find(p => p.strategy === 'gap')!.status).toBe('target')
    expect(later.upserts[0].payload.price!.last).toBe(22.8)
  })

  it('raises the gap setup once and a rerun produces no new events', () => {
    const first = runLive(live({}))
    expect(first.events.map(e => [e.key, e.event])).toEqual([[`${DAY}:gap:GAPUP:long:1`, 'setup']])
    const rerun = runLive(live({ todayStored: stored(first.upserts), sent: sentOf(DAY, first.events) }))
    expect(rerun.events).toEqual([])
    // a start at 11:00 (worker late): the same plan, already alerted, raises nothing
    expect(runLive(live({ now: at('11:00'), todayStored: stored(first.upserts), sent: sentOf(DAY, first.events) })).events).toEqual([])
  })

  it('daily loss limit reached: the unfilled gap order is blocked, with no setup and no 2-trade limit alert', () => {
    const loss = lossState({ settings: { starting_capital: 4000, daily_loss_limit_pct: 3 }, trades: [{ direction: 'LONG', status: 'CLOSED', entry_price: 100, exit_price: 96, quantity: 10, fees: 0,
      closed_at: new Date(at('09:35')).toISOString() }], flows: [] }, DAY)
    expect(loss?.locked).toBe(true)
    const r = runLive(live({ loss }))
    const gap = r.upserts.find(u => u.symbol === 'GAPUP')!.payload.plans.find(p => p.strategy === 'gap')!
    expect(gap.status).toBe('blocked')
    expect(gap.notes.map(n => n.key)).toContain(LOSS_NOTE_KEY)
    expect(r.events).toEqual([])
    expect(r.loss).toBe(loss)
    expect(r.reply.lossUsed).toBeGreaterThanOrEqual(1)
    // a state for another day is ignored
    expect(runLive(live({ loss: { ...loss!, day: PREV } })).events.map(e => e.event)).toEqual(['setup'])
  })

  it('earnings: the gap plan gets the report note and the run reports it; no calendar, no note', () => {
    const r = runLive(live({ earnings: { GAPUP: [DAY] } }))
    const gap = r.upserts.find(u => u.symbol === 'GAPUP')!.payload.plans.find(p => p.strategy === 'gap')!
    expect(gap.notes).toContainEqual({ key: EARN_NOTE, vars: { date: DAY } })
    expect(r.reports?.get('GAPUP')).toBe(DAY)
    expect(r.events.map(e => e.event)).toEqual(['setup'])
    const none = runLive(live({}))
    expect(none.upserts.find(u => u.symbol === 'GAPUP')!.payload.plans.find(p => p.strategy === 'gap')!.notes.map(n => n.key)).not.toContain(EARN_NOTE)
    expect(none.reports?.size).toBe(0)
  })

  it('reply has the watch hints the worker reads ({s, every, score}), SPY every 10 minutes', () => {
    const r = runLive(live({}))
    const w = r.reply.watch as { s: string; every: number; score: number | null }[]
    expect(w.find(x => x.s === 'SPY')!.every).toBe(10)
    expect(w.find(x => x.s === 'GAPUP')!.every).toBe(10)
    for (const x of w) expect([0, 5, 10]).toContain(x.every)
  })

  it('evaluates only the requested symbols (and SPY)', () => {
    const r = runLive(live({ symbols: ['QUIET'] }))
    expect(r.reply.evaluated).toBe(2)
    expect(r.upserts.some(u => u.symbol === 'GAPUP')).toBe(false)
  })

  it('two trades today block the setup: only `limit` goes out', () => {
    const trades = [{ symbol: 'AAA', direction: 'LONG', status: 'CLOSED', opened_at: new Date(at('09:31')).toISOString() },
      { symbol: 'BBB', direction: 'SHORT', status: 'OPEN', opened_at: new Date(at('09:33')).toISOString() }]
    const r = runLive(live({ trades }))
    expect(r.events.map(e => e.event)).toEqual(['limit'])
  })

  it('eod closes the day: final statuses, one summary alert, and the reply shape', () => {
    const r = runLive(live({ mode: 'eod', now: at('16:21') }))
    expect(r.reply).toEqual({ ok: true, closed: expect.any(Number) })
    expect(r.extraAlerts).toEqual([{ plan_key: `eod:${DAY}`, event: 'summary', trading_day: DAY }])
    expect(r.fixedMessages[0]).toContain('לא הביצועים שלך')
    expect(r.events.filter(e => e.kind === 'setup')).toEqual([])   // no setups after close − 30 min
  })

  it('a day without a session is empty', () => {
    const r = runLive(live({ now: etInstant('2026-12-25', '10:00') }))
    expect([r.day, r.upserts, r.events, r.reply]).toEqual([null, [], [], { ok: true, asOf: null, evaluated: 0, upserted: 0, watch: [], reason: 'no session today' }])
  })
})

/** SCSW (as planEngine.test): an SC Swing, big bar +80% on 5M shares, then an inside bar 3.05–3.37. */
const scBars = (last: string): Raw[] => [...flat(30, 2, 200_000, addSessions(last, -2)),
  [addSessions(last, -1), 2.1, 3.6, 2.0, 3.3, 5_000_000], [last, 3.2, 3.37, 3.05, 3.2, 1_500_000]]
const scan = (day: string): SignalRow[] => [
  { symbol: 'SCSW', trading_day: day, payload: { sources: ['TOP_PERC_GAIN'], bars: scBars(day), at: `${day}T21:30:00Z` } },
  { symbol: 'FLAT', trading_day: day, payload: { sources: ['MOST_ACTIVE'], bars: flat(60, 50, 1e6, day), at: `${day}T21:30:00Z` } },
]
const pre = (over: Partial<PreopenInput>): PreopenInput => ({
  now: at('20:00', PREV), scanDay: PREV, scan: scan(PREV), nextStored: [], earlierStored: [], earlierDay: null, sent: [], ctx: CTX, ...over,
})

describe('nextSessionSymbols', () => {
  const plan = (symbol: string, strategy: Plan['strategy'], status: Plan['status'], quality: Plan['quality'] = 'A') =>
    ({ symbol, strategy, status, quality }) as Plan
  it('puts the plans that need intraday bars first, grade A before B, not alphabetical', () => {
    const out = nextSessionSymbols([
      plan('APUS', 'scSwing', 'waiting'), plan('BE', 'boll2', 'triggered'), plan('ZZZ', 'dayAfter', 'blocked'),
      plan('SMMT', 'dayAfter', 'forming', 'B'), plan('SHAZ', 'dayAfter', 'forming'), plan('SCRX', 'scr', 'waiting'),
    ])
    expect(out.map(x => x.s)).toEqual(['SCRX', 'SHAZ', 'SMMT', 'BE', 'APUS', 'ZZZ'])
    expect(out.find(x => x.s === 'SCRX')?.every).toBe(5)
  })
  it('a symbol with several plans takes its most-needed plan, once', () => {
    const out = nextSessionSymbols([plan('CBRS', 'boll2', 'triggered'), plan('CBRS', 'boll1', 'forming', 'B'), plan('AAA', 'scSwing', 'waiting')])
    expect(out).toEqual([{ s: 'CBRS', every: 10 }, { s: 'AAA', every: 10 }])
  })
  it('15 grade A Day After setups late in the alphabet are not cut by earlier GTC orders', () => {
    const gtc = 'ABCDEFGHIJKLM'.split('').map(c => plan(`A${c}`, 'scSwing', 'waiting'))
    const da = ['SHAZ', 'SLGL', 'SMMT'].map(s => plan(s, 'dayAfter', 'forming'))
    expect(nextSessionSymbols([...gtc, ...da]).slice(0, 13).map(x => x.s)).toEqual(expect.arrayContaining(['SHAZ', 'SLGL', 'SMMT']))
  })
})

describe('runPreopen', () => {
  it('builds the next session plan: rows, evening message, setups recorded, the reply the worker saves', () => {
    const r = runPreopen(pre({}))
    expect(r.day).toBe(DAY)
    expect(r.reply).toEqual({ ok: true, scanDay: PREV, nextDay: DAY, plans: 1, symbols: [{ s: 'SCSW', every: 10 }], keep: ['SCSW'] })
    expect(r.upserts.map(u => [u.symbol, u.trading_day])).toEqual([['SCSW', DAY]])
    expect(r.extraAlerts).toEqual([{ plan_key: `preopen:${DAY}`, event: 'plan', trading_day: DAY }, { plan_key: `${DAY}:scSwing:SCSW:long:1`, event: 'setup', trading_day: DAY }])
    expect(r.fixedMessages).toHaveLength(1)
    expect(r.fixedMessages[0]).toContain('STP LMT 3.38, לימיט 3.45, GTC')
    expect(r.fixedMessages[0]).toContain('לא המלצה')
  })

  it('keep also lists the open holdings (daily bars for the portfolio price), but not the intraday symbols', () => {
    const r = runPreopen(pre({ holdings: ['DRUG', 'vsxy', 'SCSW', 'bad symbol!', '1ABC'] }))
    expect(r.reply).toMatchObject({ nextDay: DAY, symbols: [{ s: 'SCSW', every: 10 }], keep: ['DRUG', 'SCSW', 'VSXY'] })
    expect(r.upserts.map(u => u.symbol)).toEqual(['SCSW'])
  })

  it('without holdings (or a failed read: null) keep is plan-only', () => {
    expect(runPreopen(pre({ holdings: null })).reply).toMatchObject({ keep: ['SCSW'] })
    expect(runPreopen(pre({ holdings: [] })).reply).toMatchObject({ keep: ['SCSW'] })
  })

  it('a daily_scan row tagged only KEEP for a holding gives no plan, no setup alert and no `symbols` entry', () => {
    const held: SignalRow = { symbol: 'HELD', trading_day: PREV, payload: { sources: ['KEEP'], bars: scBars(PREV), at: `${PREV}T21:30:00Z` } }
    // Without the holding the same KEEP row is a scanner candidate (an SC Swing): the filter is what stops it.
    const asPlan = runPreopen(pre({ scan: [...scan(PREV), held] }))
    expect(asPlan.reply.symbols).toContainEqual({ s: 'HELD', every: 10 })
    const r = runPreopen(pre({ scan: [...scan(PREV), held], holdings: ['HELD'] }))
    expect(r.reply).toMatchObject({ plans: 1, symbols: [{ s: 'SCSW', every: 10 }], keep: ['HELD', 'SCSW'] })
    expect(r.upserts.map(u => u.symbol)).toEqual(['SCSW'])
    expect(r.extraAlerts.map(a => a.plan_key)).toEqual([`preopen:${DAY}`, `${DAY}:scSwing:SCSW:long:1`])
    expect(r.fixedMessages.join('\n')).not.toContain('HELD')
    // A held symbol that a scanner also found stays a candidate, as before.
    const both: SignalRow = { ...held, payload: { ...(held.payload as object), sources: ['KEEP', 'TOP_PERC_GAIN'] } }
    expect(runPreopen(pre({ scan: [...scan(PREV), both], holdings: ['HELD'] })).reply.symbols).toContainEqual({ s: 'HELD', every: 10 })
  })

  it(`adds at most ${MAX_KEEP_HOLDINGS} holdings to keep`, () => {
    const many = Array.from({ length: MAX_KEEP_HOLDINGS + 10 }, (_, n) => `H${String(n).padStart(3, '0')}`)
    const keep = runPreopen(pre({ holdings: many })).reply.keep as string[]
    expect(keep.filter(s => s.startsWith('H'))).toHaveLength(MAX_KEEP_HOLDINGS)
    expect(keep).toContain('SCSW')
  })

  it('holdingsPath: OPEN trades, filtered to the single user when known (as the live trades read)', () => {
    expect(holdingsPath(null)).toBe('trades?select=symbol,status&status=eq.OPEN&limit=1000')
    expect(holdingsPath('u-1')).toBe('trades?select=symbol,status&status=eq.OPEN&user_id=eq.u-1&limit=1000')
  })

  it('readHoldings: reads the scoped path; a failed read is logged and gives null, and the preopen reply is still full', async () => {
    const paths: string[] = []
    expect(await readHoldings(async p => { paths.push(p); return [{ symbol: 'drug', status: 'OPEN' }] }, 'u-1')).toEqual(['DRUG'])
    expect(paths).toEqual([holdingsPath('u-1')])
    const logs: unknown[][] = []
    const h = await readHoldings(async () => { throw new Error('HTTP 500') }, null, (...a) => logs.push(a))
    expect(h).toBeNull()
    expect(logs).toEqual([['day-plan: open holdings read failed, keep is plan-only:', 'HTTP 500']])
    const r = runPreopen(pre({ holdings: h }))
    expect(r.reply).toEqual({ ok: true, scanDay: PREV, nextDay: DAY, plans: 1, symbols: [{ s: 'SCSW', every: 10 }], keep: ['SCSW'] })
  })

  it('holdingSymbols: OPEN trades only, checked with the worker pattern, deduped and sorted', () => {
    expect(holdingSymbols([
      { symbol: 'vsxy', status: 'OPEN' }, { symbol: 'DRUG', status: 'OPEN' }, { symbol: 'DRUG', status: 'OPEN' },
      { symbol: 'AAPL', status: 'CLOSED' }, { symbol: 'MSFT', status: 'PLANNED' }, { symbol: 'X', status: 'CANCELLED' },
      { symbol: '1ABC', status: 'OPEN' }, { symbol: 'TOO-LONG-SYMBOL', status: 'OPEN' }, { symbol: null, status: 'OPEN' }, { symbol: ' BRK.B ', status: 'OPEN' },
    ])).toEqual(['BRK.B', 'DRUG', 'VSXY'])
    expect(holdingSymbols(null)).toEqual([])
  })

  it('a rerun writes nothing new (the evening message and setups are deduped by plan_alerts)', () => {
    const first = runPreopen(pre({}))
    const again = runPreopen(pre({ nextStored: stored(first.upserts) }))
    expect(again.upserts).toEqual([])
    expect(again.extraAlerts).toEqual(first.extraAlerts)      // the same keys: plan_alerts' primary key drops them
    expect(again.events).toEqual([])
  })

  it('on 2026-12-25 (Christmas) it is empty', () => {
    const r = runPreopen(pre({ now: etInstant('2026-12-25', '20:00'), scanDay: '2026-12-25', scan: scan('2026-12-25') }))
    expect([r.day, r.upserts, r.extraAlerts, r.fixedMessages]).toEqual([null, [], [], []])
    expect(r.reply).toMatchObject({ ok: true, nextDay: null, plans: 0, symbols: [], keep: [] })
  })

  it('is empty without a scan, or when the scan’s next session has passed', () => {
    expect(runPreopen(pre({ scanDay: null, scan: [] })).reply).toMatchObject({ nextDay: null, plans: 0 })
    expect(runPreopen(pre({ now: at('20:00', addSessions(DAY, 2)) })).reply).toMatchObject({ nextDay: null, plans: 0 })
  })

  it('a live run the next morning keeps the evening setup (already alerted) and carries nothing twice', () => {
    const evening = runPreopen(pre({}))
    const r = runLive(live({ bars: [spy()], symbols: ['SPY'], todayStored: stored(evening.upserts), sent: evening.extraAlerts.map(a => ({ ...a })) }))
    expect(r.events).toEqual([])
    expect(r.upserts.some(u => u.symbol === 'SCSW')).toBe(false)   // not evaluated: its stored row stays
  })
})

describe('a carried plan across a missed evening', () => {
  const P2 = addSessions(DAY, -2)
  const key = `${PREV}:scSwing:SCSW:long:1`
  it('is written to today’s rows by live and eod when no preopen row exists, and the next evening still carries it', () => {
    // the evening of P2 plans an SC Swing for PREV; the evening of PREV is missed, so DAY has no SCSW row
    const evening = runPreopen(pre({ now: at('20:00', P2), scanDay: P2, scan: scan(P2) }))
    expect(evening.upserts.map(u => [u.symbol, u.trading_day])).toEqual([['SCSW', PREV]])
    const prevRows = stored(evening.upserts)
    const alerted = evening.extraAlerts.map(a => ({ ...a }))   // the evening message of P2 was its setup
    const morning = runLive(live({ bars: [spy()], symbols: ['SPY'], earlierStored: prevRows, earlierDay: PREV, sent: alerted }))
    const sc = morning.upserts.find(u => u.symbol === 'SCSW')!
    expect([sc.trading_day, sc.payload.plans.map(p => [p.key, p.status])]).toEqual([DAY, [[key, 'waiting']]])
    expect(morning.events).toEqual([])
    // once stored, a later run leaves that row alone; an eod run that finds no row writes it too
    const todayRows = stored(morning.upserts)
    expect(runLive(live({ now: at('11:00'), bars: [spy()], symbols: ['SPY'], todayStored: todayRows, earlierStored: prevRows, earlierDay: PREV, sent: alerted })).upserts.some(u => u.symbol === 'SCSW')).toBe(false)
    const eod = runLive(live({ mode: 'eod', now: at('16:21'), bars: [spy()], symbols: ['SPY'], earlierStored: prevRows, earlierDay: PREV, sent: alerted }))
    expect(eod.upserts.find(u => u.symbol === 'SCSW')!.payload.plans.map(p => p.key)).toEqual([key])
    // the evening of DAY: earlier() gives DAY's rows, which now hold SCSW
    const next = runPreopen(pre({ now: at('20:00'), scanDay: DAY, scan: scan(DAY).filter(r => r.symbol === 'FLAT'), earlierStored: todayRows, earlierDay: DAY }))
    expect(next.reply.keep).toContain('SCSW')
    expect(next.upserts.find(u => u.symbol === 'SCSW')!.payload.plans.map(p => p.key)).toEqual([key])
  })
})

describe('send bookkeeping', () => {
  it('rows with an update event are upserted only after the send', () => {
    const u = (symbol: string) => ({ kind: 'day_plan' as const, trading_day: DAY, symbol, payload: {} as never })
    const r = splitUpserts([u('A'), u('B'), u('C')], [{ kind: 'setup', symbol: 'A' }, { kind: 'update', symbol: 'B' }])
    expect([r.now.map(x => x.symbol), r.afterSend.map(x => x.symbol)]).toEqual([['A', 'C'], ['B']])
  })

  it('a failed send keeps the stored entry, so the next run raises the update again', () => {
    // run 1 alerts the gap setup at 09:36 (entry 21.51); by 09:41 the plan is re-priced only if bars change: simulate
    // a moved entry by rewriting the stored row's entry
    const first = runLive(live({ now: at('09:36') }))
    const sent = first.events.map(e => ({ plan_key: e.key, event: e.event, trading_day: DAY }))
    const movedStore = stored(first.upserts).map(r => (r.symbol !== 'GAPUP' ? r : {
      ...r, payload: { ...(r.payload as object), plans: (r.payload as { plans: { order: { entry: number } }[] }).plans.map(p => ({ ...p, order: { ...p.order, entry: 21.4 } })) },
    }))
    const run = runLive(live({ now: at('09:36'), todayStored: movedStore, sent }))
    const ups = run.events.filter(e => e.kind === 'update')
    expect(ups.map(e => e.event)).toEqual(['update:21.51'])
    const { now, afterSend } = splitUpserts(run.upserts, run.events)
    expect(afterSend.map(u => u.symbol)).toEqual(['GAPUP'])
    expect(now.some(u => u.symbol === 'GAPUP')).toBe(false)
    // the send fails: the update row is deleted and afterSend is not written, so the retry sees the same change
    const retry = runLive(live({ now: at('09:36'), todayStored: [...movedStore.filter(r => r.symbol === 'GAPUP'), ...stored(now)], sent }))
    expect(retry.events.map(e => e.event)).toEqual(['update:21.51'])
  })

  it('a preopen rerun records no setup rows when its evening message is not sent again', () => {
    const first = runPreopen(pre({}))
    expect(alertRowsAfterHead(first, true)).toEqual(first.extraAlerts.slice(1))
    expect(alertRowsAfterHead(first, false)).toEqual([])
    // the new plan of a rerun is then alerted by live as a normal setup
    const scsw = bars('SCSW', Array.from({ length: 6 }, (_, i) => b5(i, 3.2, 3.25, 3.15, 3.2)), { prev_close: 3.2, daily: scBars(PREV), prev_first5: [] })
    const r = runLive(live({ bars: [scsw, spy()], symbols: ['SPY', 'SCSW'], todayStored: stored(first.upserts), sent: [first.extraAlerts[0]] }))
    expect(r.events.map(e => [e.symbol, e.kind])).toContainEqual(['SCSW', 'setup'])
  })

  it('upsert batches get strictly later timestamps', () => {
    const rows = Array.from({ length: 120 }, (_, i) => ({ kind: 'day_plan' as const, trading_day: DAY, symbol: `S${i}`, payload: {} as never }))
    const b = upsertBatches(rows, () => 1_000_000)
    expect(b.map(x => x.length)).toEqual([50, 50, 20])
    const stamps = b.map(x => x[0].updated_at)
    expect(new Set(b[0].map(x => x.updated_at)).size).toBe(1)
    expect(stamps).toEqual([...stamps].sort())
    expect(new Set(stamps).size).toBe(3)
  })

  it('message slots: free keys up to the cap, skipping taken slots and counting old msg rows', () => {
    expect(freeMsgSlots([], DAY)).toHaveLength(DAILY_MESSAGE_CAP)
    const taken = [{ plan_key: msgSlotKey(DAY, 1), event: 'msg', trading_day: DAY }, { plan_key: 'msg:2026-12-02T15:00:00Z:1', event: 'msg', trading_day: DAY },
      { plan_key: msgSlotKey(PREV, 2), event: 'msg', trading_day: PREV }]
    const free = freeMsgSlots(taken, DAY)
    expect(free).toHaveLength(DAILY_MESSAGE_CAP - 2)
    expect(free[0]).toBe(msgSlotKey(DAY, 2))
    expect(free).not.toContain(msgSlotKey(DAY, 1))
    const full = Array.from({ length: DAILY_MESSAGE_CAP }, (_, i) => ({ plan_key: msgSlotKey(DAY, i + 1), event: 'msg', trading_day: DAY }))
    expect(freeMsgSlots(full, DAY)).toEqual([])
  })
})

describe('helpers', () => {
  it('parseRequest: modes, symbols upper-cased and deduped, more than 40 refused, send defaults to true', () => {
    expect(parseRequest({ mode: 'live', symbols: ['spy', 'abc'] })).toEqual({ ok: true, req: { mode: 'live', symbols: ['SPY', 'ABC'], send: true } })
    expect(parseRequest({ mode: 'test', send: false })).toEqual({ ok: true, req: { mode: 'test', symbols: null, send: false } })
    const many = (n: number) => Array.from({ length: n }, (_, i) => `S${i}`)
    expect(parseRequest({ mode: 'eod', symbols: many(60) })).toEqual({ ok: false, error: 'symbols must be a list of up to 40 symbols' })
    expect((parseRequest({ mode: 'eod', symbols: [...many(40), 'S0', 's1'] }) as { req: { symbols: string[] } }).req.symbols).toHaveLength(40)
    expect(parseRequest({ mode: 'live', symbols: ['1234'] }).ok).toBe(true)   // as ingest accepts it
    expect(parseRequest({ mode: 'x' }).ok).toBe(false)
    expect(parseRequest({ mode: 'live', symbols: ['a b'] }).ok).toBe(false)
    expect(parseRequest({ mode: 'live', send: 'yes' }).ok).toBe(false)
    expect(parseRequest(null).ok).toBe(false)
  })

  it('contextFrom: a dollar risk unit only from exactly one settings row', () => {
    const one = contextFrom([{ user_id: 'u1', prefs: { riskUnit: 'usd', riskUsd: '25', plan: { statusAlerts: true } } }], null)
    expect([one.msg.riskUnit, one.msg.riskUsd, one.settings.statusAlerts, one.userId]).toEqual(['usd', 25, true, 'u1'])
    const two = contextFrom([{ prefs: { riskUnit: 'usd', riskUsd: 25 } }, { prefs: {} }], null)
    expect([two.msg.riskUnit, two.msg.riskUsd, two.userId]).toEqual([null, null, null])
    expect(contextFrom([{ prefs: { riskUnit: 'pct', riskUsd: 25 } }], null).msg.riskUsd).toBeNull()
  })

  it('tradesOn counts OPEN/CLOSED trades opened on the ET session, not long-term buys', () => {
    const t = (opened: number, over: Record<string, unknown> = {}) => ({ symbol: 'abc', direction: 'LONG', status: 'OPEN', opened_at: new Date(opened).toISOString(), ...over })
    expect(tradesOn([t(at('09:40')), t(at('10:00'), { direction: 'SHORT' }), t(at('10:00'), { status: 'PLANNED' }), t(at('10:00'), { investment_horizon: 'LONG_TERM' }),
      t(at('23:30', PREV))], DAY)).toEqual({ n: 2, taken: ['ABC:long', 'ABC:short'] })
  })

  it('carriedPlans: the day’s own row wins over the earlier day’s; only multi-day plans with an earlier entry', () => {
    const evening = runPreopen(pre({}))
    const ups = stored(evening.upserts)
    const earlier = parseStored(ups, DAY)
    expect(carriedPlans(new Map(), earlier, addSessions(DAY, 1)).map(p => p.key)).toEqual([`${DAY}:scSwing:SCSW:long:1`])
    expect(carriedPlans(new Map(), earlier, DAY)).toEqual([])
  })

  it('canon ignores key order', () => {
    expect(canon({ a: 1, b: [{ c: 2, d: null }] })).toBe(canon({ b: [{ d: null, c: 2 }], a: 1 }))
    expect(canon({ a: 1 })).not.toBe(canon({ a: 2 }))
  })

  it('messagesSentOn counts the day’s message rows only', () => {
    expect(messagesSentOn([{ plan_key: 'msg:1', event: 'msg', trading_day: DAY }, { plan_key: 'msg:2', event: 'msg', trading_day: PREV }, { plan_key: 'k', event: 'setup', trading_day: DAY }], DAY)).toBe(1)
  })
})
