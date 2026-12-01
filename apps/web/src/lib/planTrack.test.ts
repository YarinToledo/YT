import { describe, expect, it } from 'vitest'
import type { Bar } from './indicators'
import type { MinuteBar } from './intraday'
import { advanceDailyPlan, planR, trackPlan } from './planTrack'
import { makePlan, type Plan } from './planTypes'

const bar = (time: string, open: number, high: number, low: number, close: number, volume = 1000): MinuteBar => {
  const [h, m] = time.split(':').map(Number)
  return { time, min: h * 60 + m, open, high, low, close, volume }
}
const dbar = (date: string, open: number, high: number, low: number, close: number): Bar => ({ date, open, high, low, close, volume: 1e6 })
const DAY = '2026-12-02'

/** Gap long from §2: entry 13.51, stop 12.99, 2R target 14.55. */
const gapLong = (over: Partial<Plan> = {}) => makePlan({
  symbol: 'ABC', strategy: 'gap', side: 'long', entryDay: DAY, order: { type: 'STP', entry: 13.51, limit: null, tif: 'DAY' },
  stop: 12.99, target: 14.55, targetR: 2, risk: 0.52, armedAt: '09:35', entryUntil: '15:55', exitBy: '15:55', ...over,
})
const gapShort = (over: Partial<Plan> = {}) => makePlan({
  symbol: 'PGR', strategy: 'gap', side: 'short', entryDay: DAY, order: { type: 'STP', entry: 119.75, limit: null, tif: 'DAY' },
  stop: 124.32, target: 110.61, targetR: 2, risk: 4.57, armedAt: '09:35', entryUntil: '15:55', exitBy: '15:55', ...over,
})

const morning = [
  bar('09:30', 13.2, 13.5, 13.0, 13.4),     // the trigger candle itself: before armedAt, never fills
  bar('09:35', 13.4, 13.45, 13.3, 13.4),
  bar('09:40', 13.45, 13.7, 13.4, 13.6),    // triggers at 13.51
  bar('09:45', 13.6, 14.0, 13.5, 13.9),
  bar('09:50', 13.9, 14.6, 13.9, 14.5),     // target 14.55
]

describe('trackPlan', () => {
  it('waiting → triggered → target', () => {
    const p1 = trackPlan(gapLong(), morning.slice(0, 2), { day: DAY })
    expect(p1.status).toBe('waiting')
    const p2 = trackPlan(gapLong(), morning.slice(0, 4), { day: DAY })
    expect(p2.status).toBe('triggered')
    expect(p2.fill).toEqual({ price: 13.51, day: DAY, time: '09:40' })
    expect(p2.triggeredAt).toBe('09:40')
    expect(p2.rNow).toBeCloseTo(0.75, 2)
    const p3 = trackPlan(gapLong(), morning, { day: DAY })
    expect(p3.status).toBe('target')
    expect(p3.exit).toMatchObject({ price: 14.55, reason: 'target', r: 2, time: '09:50' })
    expect(p3.rNow).toBe(2)
  })

  it('stop and target in one bar count as stopped; rMax stops counting at the stop', () => {
    const p = trackPlan(gapLong(), [...morning.slice(0, 4), bar('09:50', 13.9, 14.7, 12.9, 13.0)], { day: DAY })
    expect(p.status).toBe('stopped')
    expect(p.exit).toMatchObject({ price: 12.99, reason: 'stop', r: -1 })
    expect(p.rMax).toBeCloseTo((14.0 - 13.51) / 0.52, 2)
    // stop reached in the fill bar: stopped (worst case)
    const q = trackPlan(gapLong(), [bar('09:35', 13.4, 13.6, 12.9, 13.0)], { day: DAY })
    expect(q.status).toBe('stopped')
    expect(q.rMax).toBe(0)
  })

  it('a bar opening through the stop exits at the open (r < −1)', () => {
    const p = trackPlan(gapLong(), [...morning.slice(0, 3), bar('09:45', 12.5, 12.6, 12.4, 12.5)], { day: DAY })
    expect(p.status).toBe('stopped')
    expect(p.exit!.price).toBe(12.5)
    expect(p.exit!.r).toBeLessThan(-1)
  })

  it('a gap through the entry fills at the open', () => {
    const p = trackPlan(gapLong(), [bar('09:35', 13.8, 13.9, 13.7, 13.8)], { day: DAY })
    expect(p.fill!.price).toBe(13.8)
    expect(planR(p, 13.8 + 0.52)).toBe(1)
  })

  it('an STP LMT opening beyond its limit stays waiting, then fills inside it', () => {
    const p = gapLong({ strategy: 'scSwing', order: { type: 'STP LMT', entry: 3.38, limit: 3.45, tif: 'GTC' }, stop: 3.04, target: 4.4, risk: 0.34, armedAt: null, exitBy: null, entryUntil: null })
    const a = trackPlan(p, [bar('09:30', 3.5, 3.6, 3.48, 3.55)], { day: DAY })
    expect(a.status).toBe('waiting')
    expect(a.notes.map(n => n.key)).toContain('Opened beyond the limit {lim}: the stop-limit order may not fill')
    const b = trackPlan(p, [bar('09:30', 3.5, 3.6, 3.48, 3.55), bar('09:35', 3.44, 3.5, 3.4, 3.45)], { day: DAY })
    expect(b.status).toBe('triggered')
    expect(b.fill!.price).toBe(3.44)
    // once the limit is reached the 'may not fill' note goes
    expect(b.notes.map(n => n.key)).not.toContain('Opened beyond the limit {lim}: the stop-limit order may not fill')
  })

  it('an STP LMT that gaps over its limit rests as a limit and fills when price comes back to it (IBKR, A)', () => {
    const p = gapLong({ strategy: 'scSwing', order: { type: 'STP LMT', entry: 10, limit: 10.2, tif: 'GTC' }, stop: 9, target: 13, risk: 1, armedAt: null, exitBy: null, entryUntil: null })
    // the gap bar itself trades back to the limit: filled at 10.20 in the 09:30 bar
    const a = trackPlan(p, [bar('09:30', 10.5, 10.8, 10.1, 10.6), bar('09:35', 10.4, 10.5, 10.0, 10.1), bar('09:40', 10.1, 10.3, 10.05, 10.2)], { day: DAY })
    expect(a.status).toBe('triggered')
    expect(a.fill).toEqual({ price: 10.2, day: DAY, time: '09:30' })
    expect(a.rMax).toBe(0.4)                 // a limit fill: the bar's high (10.80) may have come first, so only the close counts
    expect(a.notes).toEqual([])
    // a later bar that opens above the limit and dips to it fills at the limit, not at its open
    const b = trackPlan(p, [bar('09:30', 10.5, 10.8, 10.3, 10.6), bar('09:35', 10.4, 10.5, 10.2, 10.3)], { day: DAY })
    expect(b.fill).toEqual({ price: 10.2, day: DAY, time: '09:35' })
    expect(b.track!.touched).toBe(true)
    // batches give the same result as one run (the touched flag is committed)
    const first = trackPlan(p, [bar('09:30', 10.5, 10.8, 10.3, 10.6)], { day: DAY })
    expect(first.status).toBe('waiting')
    expect(first.notes.map(n => n.key)).toContain('Opened beyond the limit {lim}: the stop-limit order may not fill')
    expect(trackPlan(first, [bar('09:30', 10.5, 10.8, 10.3, 10.6), bar('09:35', 10.4, 10.5, 10.2, 10.3)], { day: DAY }).fill).toEqual(b.fill)
    // a resting limit filled at an open beyond the stop exits at once at that fill (A)
    const c = trackPlan(p, [bar('09:30', 10.5, 10.8, 10.3, 10.6), bar('09:35', 8.5, 8.7, 8.4, 8.6)], { day: DAY })
    expect(c.status).toBe('stopped')
    expect(c.exit).toMatchObject({ price: 8.5, r: 0 })
    // shorts mirror longs
    const short = gapShort({ strategy: 'scSwing', order: { type: 'STP LMT', entry: 10, limit: 9.8, tif: 'GTC' }, stop: 11, target: 8, risk: 1, armedAt: null, exitBy: null, entryUntil: null })
    expect(trackPlan(short, [bar('09:30', 9.5, 9.9, 9.4, 9.6)], { day: DAY }).fill).toEqual({ price: 9.8, day: DAY, time: '09:30' })
  })

  it('shorts mirror longs', () => {
    const bars = [
      bar('09:30', 121, 124.31, 119.76, 120),
      bar('09:35', 120, 120.5, 119.8, 120),
      bar('09:40', 120, 120.1, 119.0, 119.2),   // sells at 119.75
      bar('09:45', 119.2, 119.5, 110.5, 111),   // target 110.61
    ]
    const p = trackPlan(gapShort(), bars, { day: DAY })
    expect(p.fill!.price).toBe(119.75)
    expect(p.status).toBe('target')
    expect(p.exit!.r).toBe(2)
    const q = trackPlan(gapShort(), [...bars.slice(0, 3), bar('09:45', 125, 126, 124, 125)], { day: DAY })
    expect(q.status).toBe('stopped')
    expect(q.exit!.price).toBe(125)
    expect(q.exit!.r).toBeLessThan(-1)
  })

  it('closes at the 15:50 bar (12:50 on a half day): triggered → eod, waiting → expired', () => {
    const late = [bar('15:45', 13.7, 13.8, 13.6, 13.7), bar('15:50', 13.7, 13.9, 13.6, 13.8), bar('15:55', 13.8, 14.6, 13.8, 14.5)]
    const p = trackPlan(gapLong(), [...morning.slice(0, 4), ...late], { day: DAY })
    expect(p.status).toBe('eod')
    expect(p.exit).toMatchObject({ price: 13.8, time: '15:50', reason: 'eod' })
    const flat = [bar('15:45', 13.3, 13.4, 13.2, 13.3), bar('15:50', 13.3, 13.4, 13.2, 13.3), bar('15:55', 13.3, 13.9, 13.2, 13.8)]
    const w = trackPlan(gapLong(), [...morning.slice(0, 2), ...flat], { day: DAY })
    expect(w.status).toBe('expired')
    const half = '2026-11-27'
    const h = gapLong({ entryDay: half, exitBy: '12:55', entryUntil: '12:55' })
    const hb = [bar('09:40', 13.45, 13.7, 13.4, 13.6), bar('12:45', 13.6, 13.7, 13.5, 13.6), bar('12:50', 13.6, 13.7, 13.5, 13.65)]
    expect(trackPlan(h, hb, { day: half }).exit).toMatchObject({ price: 13.65, time: '12:50', reason: 'eod' })
    expect(trackPlan(h, hb.slice(0, 2), { day: half }).status).toBe('triggered')
    expect(trackPlan(h, hb.slice(0, 2), { day: half, final: true }).exit).toMatchObject({ price: 13.6, reason: 'eod' })
  })

  it('two batches of bars give the same result as one', () => {
    const all = [...morning.slice(0, 4), bar('09:50', 13.9, 14.2, 13.8, 14.1), bar('09:55', 14.1, 14.3, 14.0, 14.2)]
    const once = trackPlan(gapLong(), all, { day: DAY })
    const split = trackPlan(trackPlan(gapLong(), all.slice(0, 3), { day: DAY }), all.slice(3), { day: DAY })
    const overlap = trackPlan(trackPlan(gapLong(), all.slice(0, 3), { day: DAY }), all, { day: DAY })
    expect(split).toEqual(once)
    expect(overlap).toEqual(once)
  })

  it('the forming bar shows on the plan but is not committed', () => {
    const live = bar('09:40', 13.45, 13.6, 13.4, 13.55)
    const p = trackPlan(gapLong(), morning.slice(0, 2), { day: DAY, live })
    expect(p.status).toBe('triggered')
    expect(p.track!.status).toBe('waiting')
    expect(p.track!.through).toBe(`${DAY} 09:35`)
    // the completed version of that bar arrives: counted once
    const q = trackPlan(p, morning.slice(0, 4), { day: DAY })
    expect(q).toEqual(trackPlan(gapLong(), morning.slice(0, 4), { day: DAY }))
  })

  it('SCM-style partial: 75% at 2R, the rest exits at the end of the day', () => {
    const p = gapLong({ strategy: 'scm', target: null, targetKind: 'none', partial: { fraction: 0.75, r: 2, price: 14.55, done: false, time: null } })
    const bars = [...morning, bar('15:50', 14.0, 14.1, 13.9, 14.03)]
    const t = trackPlan(p, bars, { day: DAY })
    expect(t.partial).toMatchObject({ done: true, time: '09:50' })
    expect(t.status).toBe('eod')
    expect(t.exit!.r).toBeCloseTo(0.75 * 2 + 0.25 * 1, 2)
  })

  it('forming, near and blocked plans without a snapshot are not tracked', () => {
    for (const status of ['forming', 'near', 'blocked'] as const) expect(trackPlan(gapLong({ status }), morning, { day: DAY }).status).toBe(status)
  })
})

describe('advanceDailyPlan', () => {
  const swing = (over: Partial<Plan> = {}) => makePlan({
    symbol: 'SCS', strategy: 'scSwing', side: 'long', entryDay: '2026-12-01', lastEntryDay: '2026-12-03',
    order: { type: 'STP LMT', entry: 3.38, limit: 3.45, tif: 'GTC' }, stop: 3.04, target: 4.4, targetR: 3, risk: 0.34, ...over,
  })

  it('fills on a daily bar, trails the stop to each session low − 1¢ and stops out', () => {
    const d = [dbar('2026-11-30', 3.2, 3.37, 3.05, 3.3), dbar('2026-12-01', 3.3, 3.6, 3.25, 3.5), dbar('2026-12-02', 3.5, 3.9, 3.42, 3.8), dbar('2026-12-03', 3.7, 3.75, 3.3, 3.35)]
    const p = advanceDailyPlan(swing(), d.slice(0, 3))
    expect(p.fill).toEqual({ price: 3.38, day: '2026-12-01', time: null })
    expect(p.stop).toBe(3.41)
    expect(p.sessionsHeld).toBe(2)
    const q = advanceDailyPlan(swing(), d)
    expect(q.status).toBe('stopped')
    expect(q.exit).toMatchObject({ price: 3.41, day: '2026-12-03' })
  })

  it('an STP LMT that opens a session over its limit fills on that daily bar at the limit when the low reaches it', () => {
    const p = swing({ order: { type: 'STP LMT', entry: 10, limit: 10.2, tif: 'GTC' }, stop: 9, target: 13, risk: 1 })
    const d = [dbar('2026-12-01', 10.5, 11, 10.1, 10.9), dbar('2026-12-02', 10.9, 11.1, 10.15, 11), dbar('2026-12-03', 11.2, 11.4, 10.6, 11.3)]
    const q = advanceDailyPlan(p, d)
    expect(q.status).toBe('triggered')
    expect(q.fill).toEqual({ price: 10.2, day: '2026-12-01', time: null })
    expect(q.stop).toBe(10.59)               // trailed to each session low − 1¢
    // never reaching the limit again: the order rests until its last entry day, then lapses
    const r = advanceDailyPlan(p, [dbar('2026-12-01', 10.5, 11, 10.3, 10.9), dbar('2026-12-02', 10.9, 11.1, 10.4, 11), dbar('2026-12-03', 11.2, 11.4, 10.6, 11.3)])
    expect(r.status).toBe('expired')
    expect(r.fill).toBeNull()
  })

  it('an unfilled order expires after its last entry day, or when a close leaves the range', () => {
    const d = ['2026-12-01', '2026-12-02', '2026-12-03'].map(x => dbar(x, 3.2, 3.3, 3.1, 3.2))
    expect(advanceDailyPlan(swing(), d.slice(0, 2)).status).toBe('waiting')
    expect(advanceDailyPlan(swing(), d).status).toBe('expired')
    expect(advanceDailyPlan(swing({ refs: { cancelBelow: 3.15 } }), [dbar('2026-12-01', 3.2, 3.3, 3.0, 3.1)]).status).toBe('expired')
  })

  it('Bollinger option 2: no stop until the fill day closes, then dayLow − 1¢ and the middle band', () => {
    const closes = Array.from({ length: 19 }, (_, i) => dbar(`2026-10-${String(i + 1).padStart(2, '0')}`, 200, 201, 199, 200))
    const p = makePlan({ symbol: 'SPY', strategy: 'boll2', side: 'long', entryDay: '2026-12-01', order: { type: 'LMT', entry: 196, limit: 196, tif: 'DAY' },
      stop: null, target: null, targetKind: 'mid', risk: 1.96, holdSessions: 10 })
    const live = trackPlan(p, [bar('10:00', 197, 197.5, 195.5, 196.5)], { day: '2026-12-01' })
    expect(live.status).toBe('triggered')
    expect(live.stop).toBeNull()
    const after = advanceDailyPlan(p, [...closes, dbar('2026-12-01', 197, 198, 195.2, 197)])
    expect(after.stop).toBe(195.19)
    expect(after.risk).toBe(0.81)
    expect(after.target).toBeCloseTo(199.85, 2)   // 20-day mean incl. the fill day
  })

  it('exits at the close of the last session of a hold limit, and continues on today’s bars', () => {
    const p = swing({ strategy: 'boll1', holdSessions: 2, order: { type: 'STP', entry: 3.38, limit: null, tif: 'DAY' }, target: 9 })
    const d = [dbar('2026-12-01', 3.3, 3.6, 3.25, 3.5), dbar('2026-12-02', 3.5, 3.7, 3.3, 3.6)]
    expect(advanceDailyPlan(p, d).exit).toMatchObject({ reason: 'hold', price: 3.6, day: '2026-12-02' })
    const t = advanceDailyPlan(p, d.slice(0, 1), { day: '2026-12-02', m5: [bar('09:30', 3.5, 3.55, 3.45, 3.5)] })
    expect(t.status).toBe('triggered')
    expect(t.track!.through).toBe('2026-12-02 09:30')
    // the next evening the daily bar of 12-02 continues from 09:30 without counting it twice
    expect(advanceDailyPlan(t, d).exit).toMatchObject({ reason: 'hold', day: '2026-12-02' })
  })

  it('the fill session’s daily bar does not stop a plan on prices from before the fill (A)', () => {
    const p = swing({ strategy: 'boll1', holdSessions: 10, order: { type: 'STP', entry: 3.38, limit: null, tif: 'DAY' }, stop: 3.2, target: 9, risk: 0.18 })
    // 09:30 dips to 3.10 (under the stop, before any fill), 09:35 fills at 3.38
    const t = advanceDailyPlan(p, [], { day: '2026-12-01', m5: [bar('09:30', 3.3, 3.35, 3.1, 3.3), bar('09:35', 3.3, 3.45, 3.3, 3.4)] })
    expect(t.status).toBe('triggered')
    const next = advanceDailyPlan(t, [dbar('2026-12-01', 3.3, 3.5, 3.1, 3.45)])
    expect(next.status).toBe('triggered')
    expect(next.sessionsHeld).toBe(1)
    // a later session's daily bar is checked in full
    expect(advanceDailyPlan(next, [dbar('2026-12-01', 3.3, 3.5, 3.1, 3.45), dbar('2026-12-02', 3.4, 3.5, 3.15, 3.2)]).status).toBe('stopped')
  })
})
