import { describe, expect, it } from 'vitest'
import type { Bar } from './indicators'
import type { MinuteBar, SessionRow } from './intraday'
import { addSessions, etInstant, minToTime } from './marketClock'
import { clipRow, evaluateSession, mergeCarried, phaseFor, planDayAt, sessionRowsFromScan, sortPlans, watchHints, type ScanCandidate } from './planEngine'
import { applyDailyLimit, DEFAULT_PLAN_SETTINGS } from './planRisk'
import { scSwingPlan } from './planDaily'
import { makePlan, type Plan } from './planTypes'

const DAY = '2026-12-02'
const S = DEFAULT_PLAN_SETTINGS
const at = (time: string, day = DAY) => etInstant(day, time)
const b5 = (i: number, open: number, high: number, low: number, close: number, volume = 100_000): MinuteBar =>
  ({ time: minToTime(570 + 5 * i), min: 570 + 5 * i, open, high, low, close, volume })
const flat = (n: number, close: number, volume: number, last = addSessions(DAY, -1)): Bar[] =>
  Array.from({ length: n }, (_, i) => ({ date: addSessions(last, i - (n - 1)), open: close, high: close * 1.01, low: close * 0.99, close, volume }))
const row = (symbol: string, over: Partial<SessionRow>): SessionRow => ({
  v: 1, symbol, day: DAY, fetchedAt: null, asOf: null, lagS: null, delayed: false, name: null, stockType: 'COMMON', sources: [],
  prevClose: null, prevCloseSrc: 'daily', daily: [], prevFirst5: [], m5: [], m5Live: null, m1: [], m1Live: null, ...over,
})

/** GAPUP: +6% gap over 20.00 on heavy first-5-minute volume; fills at 09:45 and reaches 2R at 09:50. */
const gapBars = [b5(0, 21.2, 21.5, 21.0, 21.4, 150_000), b5(1, 21.4, 21.45, 21.2, 21.3), b5(2, 21.3, 21.4, 21.1, 21.35), b5(3, 21.35, 21.6, 21.3, 21.55), b5(4, 21.55, 22.7, 21.5, 22.6),
  ...Array.from({ length: 25 }, (_, i) => b5(5 + i, 22.6, 22.7, 22.5, 22.6))]
const prevFirst5 = [{ date: addSessions(DAY, -2), open: 1, high: 1, low: 1, close: 1, volume: 40_000 }, { date: addSessions(DAY, -1), open: 1, high: 1, low: 1, close: 1, volume: 50_000 }]
const gapRow = () => row('GAPUP', { prevClose: 20, daily: flat(70, 20, 2e6), prevFirst5, m5: gapBars, asOf: '12:00' })
/** SCSW: an SC Swing (big bar +80% on 5M shares, then an inside bar 3.05–3.37). */
const scDaily = (last = addSessions(DAY, -1)): Bar[] => [...flat(30, 2, 200_000, addSessions(last, -2)),
  { date: addSessions(last, -1), open: 2.1, high: 3.6, low: 2.0, close: 3.3, volume: 5_000_000 }, { date: last, open: 3.2, high: 3.37, low: 3.05, close: 3.2, volume: 1_500_000 }]
const quiet = () => row('QUIET', { prevClose: 100, daily: flat(70, 100, 1e6), m5: Array.from({ length: 30 }, (_, i) => b5(i, 100, 100.2, 99.9, 100.1)) })

describe('evaluateSession', () => {
  it('is deterministic and survives a JSON round trip of its input', () => {
    const input = { day: DAY, now: at('12:00'), rows: [gapRow(), quiet()], settings: S, tradesToday: 0 }
    const a = evaluateSession(input)
    expect(evaluateSession(input)).toEqual(a)
    expect(evaluateSession({ ...JSON.parse(JSON.stringify(input)), settings: S })).toEqual(a)
    expect(a.plans.filter(p => p.status !== 'near').map(p => [p.symbol, p.strategy, p.status, p.armedAt])).toEqual([['GAPUP', 'reversal', 'waiting', '11:30'], ['GAPUP', 'gap', 'target', '09:35']])
    expect(a.plans.some(p => p.strategy === 'boll1')).toBe(false)   // a small cap is outside the Bollinger universe
  })

  it('a start at 11:00 rebuilds the 09:35 gap plan with the same key and levels', () => {
    const early = evaluateSession({ day: DAY, now: at('09:36'), rows: [gapRow()], settings: S })
    const late = evaluateSession({ day: DAY, now: at('11:00'), rows: [gapRow()], settings: S })
    const [e] = early.plans, [l] = late.plans
    expect([e.key, e.status, e.armedAt]).toEqual(['2026-12-02:gap:GAPUP:long:1', 'waiting', '09:35'])
    expect([l.key, l.armedAt, l.order, l.stop, l.target]).toEqual([e.key, e.armedAt, e.order, e.stop, e.target])
    expect([l.status, l.fill?.time]).toEqual(['target', '09:45'])
    expect(early.rows[0].as_of).toBe('09:35')
  })

  it('one symbol alone gives the same plans as the full set', () => {
    const one = evaluateSession({ day: DAY, now: at('12:00'), rows: [gapRow()], settings: S })
    const all = evaluateSession({ day: DAY, now: at('12:00'), rows: [quiet(), gapRow(), row('SCSW', { prevClose: 3.2, daily: scDaily() })], settings: S })
    expect(all.plans.filter(p => p.symbol === 'GAPUP')).toEqual(one.plans)
    expect(all.rows.find(r => r.symbol === 'GAPUP')).toEqual(one.rows[0])
  })

  it('runs the daily rules from daily bars alone (D0 evening): an SC Swing GTC order for the next session', () => {
    const r = evaluateSession({ day: DAY, now: at('20:00', addSessions(DAY, -1)), rows: [row('SCSW', { prevClose: 3.2, daily: scDaily() })], settings: S })
    expect(r.phase).toBe('pre')
    const [p] = r.plans
    expect([p.strategy, p.status, p.order.type, p.order.tif, p.order.entry]).toEqual(['scSwing', 'waiting', 'STP LMT', 'GTC', 3.38])
    expect(r.rows[0].price).toEqual({ last: 3.2, prev_close: 3.2, high: null, low: null })
  })

  it('a carried SC Swing survives: kept without a row, advanced with one, and it wins over today’s rebuild', () => {
    const yesterday = addSessions(DAY, -1)
    const base = scSwingPlan({ symbol: 'SCSW', daily: scDaily(addSessions(DAY, -2)), day: yesterday, settings: S, stockType: 'COMMON' })!
    const filled = makePlan({ ...base, status: 'triggered', fill: { price: 3.38, day: yesterday, time: null }, track: null })
    const alone = evaluateSession({ day: DAY, now: at('12:00'), rows: [], carried: [filled], settings: S })
    expect(alone.plans.map(p => [p.key, p.status])).toEqual([[base.key, 'triggered']])
    // with a row: yesterday's daily bar (low 3.30) trails the stop; today's rebuild of the same rule yields to it
    const daily = [...scDaily(addSessions(DAY, -2)), { date: yesterday, open: 3.35, high: 3.6, low: 3.3, close: 3.5, volume: 2e6 }]
    const withRow = evaluateSession({ day: DAY, now: at('12:00'), rows: [row('SCSW', { prevClose: 3.5, daily })], carried: [filled], settings: S })
    const sc = withRow.plans.filter(p => p.strategy === 'scSwing')
    expect(sc.map(p => [p.key, p.status, p.stop])).toEqual([[base.key, 'triggered', 3.29]])
  })

  it('a carried order still waiting yields to the re-priced order; a closed one is dropped', () => {
    const fresh = makePlan({ symbol: 'X', strategy: 'scSwing', side: 'long', entryDay: DAY, order: { type: 'STP LMT', entry: 5, limit: 5.1, tif: 'GTC' }, stop: 4.5, target: 6.5, risk: 0.5 })
    const old = makePlan({ ...fresh, key: undefined, entryDay: addSessions(DAY, -1), order: { ...fresh.order, entry: 5.2 } })
    expect(mergeCarried([fresh], [old], DAY)).toEqual([fresh])
    const closed = { ...old, status: 'stopped' as const, exit: { price: 4.5, day: addSessions(DAY, -1), time: null, reason: 'stop' as const, r: -1 } }
    expect(mergeCarried([], [closed], DAY)).toEqual([])
  })

  it('two trades today block every order that has not filled', () => {
    const r = evaluateSession({ day: DAY, now: at('09:36'), rows: [gapRow()], settings: S, tradesToday: 2 })
    expect(r.plans.map(p => p.status)).toEqual(['blocked'])
    expect(r.plans[0].notes.map(n => n.key)).toContain('Daily limit: {n} trades opened today (the lesson allows {max})')
  })

  it('two trades today also block a plan the rule fills later that day; the journal’s own trade on it is left as it is', () => {
    const r = evaluateSession({ day: DAY, now: at('09:51'), rows: [gapRow()], settings: S, tradesToday: 2 })
    const g = r.plans.find(p => p.strategy === 'gap')!
    expect([g.status, g.fill?.time, g.track?.status]).toEqual(['blocked', '09:45', 'triggered'])
    const mine = evaluateSession({ day: DAY, now: at('09:51'), rows: [gapRow()], settings: S, tradesToday: 2, takenToday: ['GAPUP:long'] })
    expect(mine.plans.find(p => p.strategy === 'gap')!.status).toBe('triggered')
  })

  it('a carried order blocked by yesterday’s limit resumes today; one the rule filled after the limit ends with its day', () => {
    const yesterday = addSessions(DAY, -1)
    const base = scSwingPlan({ symbol: 'SCSW', daily: scDaily(addSessions(DAY, -2)), day: yesterday, settings: S, stockType: 'COMMON' })!
    const [blocked] = applyDailyLimit([base], 2, undefined, { day: yesterday })
    expect(blocked.status).toBe('blocked')
    const r = evaluateSession({ day: DAY, now: at('12:00'), rows: [], carried: [blocked], settings: S })
    expect(r.plans.map(p => [p.key, p.status])).toEqual([[base.key, base.status]])
    expect(r.plans[0].notes.map(n => n.key)).not.toContain('Daily limit: {n} trades opened today (the lesson allows {max})')
    const filled = makePlan({ ...base, status: 'triggered', fill: { price: 3.38, day: yesterday, time: '10:00' }, track: null })
    const [blockedFill] = applyDailyLimit([filled], 2, undefined, { day: yesterday })
    expect(blockedFill.status).toBe('blocked')
    expect(evaluateSession({ day: DAY, now: at('12:00'), rows: [], carried: [blockedFill], settings: S }).plans).toEqual([])
    // also when the symbol has a row today: the snapshot does not bring it back as a held position
    const withRow = evaluateSession({ day: DAY, now: at('12:00'), rows: [{ ...gapRow(), symbol: 'SCSW', daily: scDaily(addSessions(DAY, -2)) }], carried: [blockedFill], settings: S })
    expect(withRow.plans.some(p => p.key === blockedFill.key)).toBe(false)
  })

  it('a carried order the rule fills today after the limit is tracked again on later runs, as a run from yesterday’s plan tracks it', () => {
    const yesterday = addSessions(DAY, -1)
    const base = scSwingPlan({ symbol: 'SCSW', daily: scDaily(addSessions(DAY, -2)), day: yesterday, settings: S, stockType: 'COMMON' })!
    const daily = [...scDaily(addSessions(DAY, -2)), { date: yesterday, open: 3.2, high: 3.3, low: 3.1, close: 3.2, volume: 1e6 }]
    const m5 = [b5(0, 3.2, 3.25, 3.15, 3.2), b5(1, 3.3, 3.45, 3.3, 3.42), ...Array.from({ length: 20 }, (_, i) => b5(2 + i, 3.42, 3.5 + 0.05 * i, 3.4, 3.45 + 0.05 * i))]
    const scRow = (n: number) => row('SCSW', { prevClose: 3.2, daily, m5: m5.slice(0, n) })
    const first = evaluateSession({ day: DAY, now: at('09:45'), rows: [scRow(3)], carried: [base], settings: S, tradesToday: 2 })
    const p1 = first.plans.find(p => p.key === base.key)!
    expect([p1.status, p1.fill?.day, p1.track?.status]).toEqual(['blocked', DAY, 'triggered'])
    // the next run reads it back from today's own stored row: it is not dropped, and its track moves on
    const later = evaluateSession({ day: DAY, now: at('11:20'), rows: [scRow(22)], carried: [JSON.parse(JSON.stringify(p1))], settings: S, tradesToday: 2 })
    const fromYesterday = evaluateSession({ day: DAY, now: at('11:20'), rows: [scRow(22)], carried: [base], settings: S, tradesToday: 2 })
    const p2 = later.plans.find(p => p.key === base.key)!
    expect(p2.status).toBe('blocked')
    expect(p2.track?.through).not.toBe(p1.track?.through)
    expect([p2.track, p2.rNow, p2.exit]).toEqual((({ track, rNow, exit }) => [track, rNow, exit])(fromYesterday.plans.find(p => p.key === base.key)!))
    expect(later.rows.find(r => r.symbol === 'SCSW')!.as_of).toBe(fromYesterday.rows.find(r => r.symbol === 'SCSW')!.as_of)
  })

  it('an ETF gets no Gap plan and no near miss, also without a stock type (lesson3@1:28:57-1:29:10)', () => {
    const etf = evaluateSession({ day: DAY, now: at('09:36'), rows: [{ ...gapRow(), symbol: 'TQQQ', stockType: null }], settings: S })
    expect(etf.plans).toEqual([])
    // an unknown stock keeps its plan, graded B (the check is not computable)
    const unknown = evaluateSession({ day: DAY, now: at('09:36'), rows: [{ ...gapRow(), stockType: null }], settings: S })
    expect(unknown.plans.map(p => [p.strategy, p.status, p.quality])).toEqual([['gap', 'waiting', 'B']])
  })

  it('a closed day has no plans and no watch', () => {
    const r = evaluateSession({ day: '2026-12-25', now: at('12:00', '2026-12-24'), rows: [{ ...gapRow(), day: '2026-12-25' }], settings: S })
    expect([r.phase, r.plans, r.rows]).toEqual(['closed', [], []])
    expect(r.watch).toEqual([{ s: 'GAPUP', every: 0, score: null }])
  })

  it('D0: daily_scan candidates plus the opening bars give the Day After its levels at 10:00', () => {
    // +30% on 4× volume above $12 two sessions ago → day 3 today
    const big = addSessions(DAY, -2)
    const daily = [...flat(68, 12.5, 1e6, addSessions(big, -1)), { date: big, open: 15, high: 17, low: 14.8, close: 16.25, volume: 4e6 }, { date: addSessions(DAY, -1), open: 16.2, high: 16.8, low: 15.9, close: 16.5, volume: 2e6 }]
    const raw = daily.map(b => [b.date, b.open, b.high, b.low, b.close, b.volume])
    const opening = new Map([['DAFT', [['09:30', 16.5, 16.9, 16.4, 16.8, 3e5], ['09:35', 16.8, 17, 16.7, 16.9, 2e5], ['09:40', 16.9, 17.1, 16.8, 17, 2e5], ['09:45', 17, 17.05, 16.6, 16.7, 2e5], ['09:50', 16.7, 16.9, 16.5, 16.85, 2e5], ['09:55', 16.85, 17.0, 16.8, 16.95, 2e5]]]])
    const rows = sessionRowsFromScan([{ symbol: 'DAFT', bars: raw, sources: ['RECENT_MOVER'] }, { symbol: 'BAD', bars: 'x' }], opening, DAY)
    expect(rows.map(r => [r.symbol, r.daily.length, r.m5.length, r.asOf])).toEqual([['BAD', 0, 0, null], ['DAFT', 70, 6, '10:00']])
    const r = evaluateSession({ day: DAY, now: at('11:00'), rows, settings: S })
    const p = r.plans.find(x => x.strategy === 'dayAfter')!
    expect([p.status, p.sessionN, p.order.entry, p.stop, p.armedAt]).toEqual(['waiting', 3, 17.11, 16.39, '10:00'])
    // before 10:00 the same rows only know the forming plan
    expect(evaluateSession({ day: DAY, now: at('09:50'), rows, settings: S }).plans.find(x => x.strategy === 'dayAfter')!.status).toBe('forming')
  })

  it('D0: a daily_scan candidate carries its IBKR stock_type into the "Not an ETF" check (SC Swing, evening)', () => {
    const raw = scDaily().map(b => [b.date, b.open, b.high, b.low, b.close, b.volume])
    const run = (extra: Record<string, unknown>) => {
      const rows = sessionRowsFromScan([{ symbol: 'SCSW', bars: raw, sources: ['TOP_PERC_GAIN'], ...extra } as ScanCandidate], null, DAY)
      const plans = evaluateSession({ day: DAY, now: at('20:00', addSessions(DAY, -1)), rows, settings: S }).plans.filter(p => p.strategy === 'scSwing')
      const etf = plans.map(p => p.checks.find(k => k.key === 'Not an ETF')?.pass)
      return { stockType: rows[0].stockType, plans, etf }
    }
    // absent (old payloads), null and '' stay unknown: the check is not computable and the plan is graded B, as before
    for (const extra of [{}, { stock_type: null }, { stock_type: '' }]) {
      const r = run(extra)
      expect([r.stockType, r.etf, r.plans.map(p => p.quality)]).toEqual([null, [null], ['B']])
    }
    // COMMON: the check passes and nothing else holds the grade down
    const common = run({ stock_type: 'COMMON' })
    expect([common.stockType, common.etf, common.plans.map(p => [p.status, p.quality])]).toEqual(['COMMON', [true], [['waiting', 'A']]])
    // ETF: the required check fails, so there is no SC Swing plan
    const etf = run({ stock_type: 'ETF' })
    expect([etf.stockType, etf.plans]).toEqual(['ETF', []])
  })
})

describe('clipRow and phases', () => {
  it('keeps only bars that ended by now; the forming bar only once it started', () => {
    const r = { ...gapRow(), m5Live: b5(30, 22.6, 22.7, 22.5, 22.6) }
    const c = clipRow(r, at('09:47'))
    expect(c.m5.map(b => b.time)).toEqual(['09:30', '09:35', '09:40'])
    expect([c.m5Live, c.asOf]).toEqual([null, '09:45'])
    expect(clipRow(r, at('20:00'))).toBe(r)
    expect(clipRow(r, at('20:00', addSessions(DAY, -1))).m5).toEqual([])
  })

  it('planDayAt shows today before and during the session, then the next session', () => {
    expect(planDayAt(Date.parse('2026-11-30T19:00:00Z'))).toBe('2026-11-30')   // 14:00 NY, 21:00 Israel
    expect(planDayAt(Date.parse('2026-11-30T21:30:00Z'))).toBe('2026-12-01')   // 16:30 NY
    expect(planDayAt(Date.parse('2026-11-26T15:00:00Z'))).toBe('2026-11-27')   // Thanksgiving
    expect([phaseFor(DAY, at('09:00')), phaseFor(DAY, at('10:00')), phaseFor(DAY, at('16:00')), phaseFor('2026-12-25', at('10:00'))]).toEqual(['pre', 'open', 'post', 'closed'])
  })
})

describe('watch hints', () => {
  it('dead symbols get 0; plans, SPY and movers 10; small-cap runners 5; nothing after the close', () => {
    const runner = row('RUNR', { prevClose: 4, daily: flat(70, 4, 1e6), m5: [b5(0, 4.5, 5.2, 4.4, 5.1, 9e5), b5(1, 5.1, 5.3, 5.0, 5.2, 9e5)] })
    const mover = row('MOVR', { prevClose: 50, daily: flat(70, 50, 1e6), m5: [b5(0, 51, 54.5, 50.8, 54.2)] })
    const spy = row('SPY', { prevClose: 600, m5: [b5(0, 600, 601, 599, 600)] })
    const r = evaluateSession({ day: DAY, now: at('09:41'), rows: [gapRow(), quiet(), runner, mover], spy, settings: S })
    const every = Object.fromEntries(r.watch.map(w => [w.s, w.every]))
    expect(every).toEqual({ GAPUP: 10, QUIET: 0, RUNR: 5, MOVR: 10, SPY: 10 })
    expect(watchHints([gapRow()], [], { day: DAY, now: at('16:30') })).toEqual([{ s: 'GAPUP', every: 0, score: expect.any(Number) }])
  })
})

describe('sortPlans', () => {
  it('orders triggered, waiting, blocked, forming, closed, expired, near', () => {
    const mk = (symbol: string, status: Plan['status']) => makePlan({ symbol, strategy: 'gap', side: 'long', entryDay: DAY, order: { type: 'STP', entry: 1, limit: null, tif: 'DAY' }, stop: 0.9, target: 1.2, risk: 0.1, status })
    const xs = (['near', 'expired', 'target', 'forming', 'blocked', 'waiting', 'triggered'] as const).map(s => mk('A', s))
    expect(sortPlans(xs).map(p => p.status)).toEqual(['triggered', 'waiting', 'blocked', 'forming', 'target', 'expired', 'near'])
  })
})
