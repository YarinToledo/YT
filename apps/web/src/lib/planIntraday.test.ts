import { describe, expect, it } from 'vitest'
import type { Bar } from './indicators'
import type { MinuteBar, SessionRow } from './intraday'
import { addSessions, minToTime } from './marketClock'
import { gapPlans, intradayPlans, ipoDay2Plans, reversalPlans, scmPlans, scrPlans, springBox, springPlans, stallLength } from './planIntraday'
import { DEFAULT_PLAN_SETTINGS } from './planRisk'
import type { Plan } from './planTypes'

const DAY = '2026-12-02'
const S = DEFAULT_PLAN_SETTINGS
const bar = (time: string, open: number, high: number, low: number, close: number, volume = 100_000): MinuteBar => {
  const [h, m] = time.split(':').map(Number)
  return { time, min: h * 60 + m, open, high, low, close, volume }
}
/** 5-minute bar number i (0 = 09:30). */
const b5 = (i: number, open: number, high: number, low: number, close: number, volume = 100_000) => bar(minToTime(570 + 5 * i), open, high, low, close, volume)
const daily = (n: number, close: number, volume: number, last = addSessions(DAY, -1)): Bar[] =>
  Array.from({ length: n }, (_, i) => ({ date: addSessions(last, i - (n - 1)), open: close, high: close * 1.01, low: close * 0.99, close, volume }))
const row = (over: Partial<SessionRow>): SessionRow => ({
  v: 1, symbol: 'TST', day: DAY, fetchedAt: null, asOf: null, lagS: null, delayed: false, name: null, stockType: 'COMMON', sources: [],
  prevClose: 100, prevCloseSrc: 'daily', daily: daily(70, 100, 1_000_000), prevFirst5: [], m5: [], m5Live: null, m1: [], m1Live: null, ...over,
})
const fails = (p: Plan) => p.checks.filter(c => c.level === 'required' && c.pass === false).map(c => c.key)

describe('Gap', () => {
  const prevFirst5 = [{ date: addSessions(DAY, -2), open: 1, high: 1, low: 1, close: 1, volume: 40_000 }, { date: addSessions(DAY, -1), open: 1, high: 1, low: 1, close: 1, volume: 50_000 }]
  const gapRow = (first: MinuteBar, more: MinuteBar[] = [], over: Partial<SessionRow> = {}) => row({ prevClose: 20, daily: daily(70, 20, 2e6), prevFirst5, m5: [first, ...more], ...over })

  it('a 4.9% gap gives no plan; a 6% gap up arms a long at 09:35 a cent over the first candle', () => {
    expect(gapPlans({ row: gapRow(b5(0, 20.98, 21.2, 20.9, 21.1, 150_000)), settings: S })).toEqual([])
    const [p] = gapPlans({ row: gapRow(b5(0, 21.2, 21.5, 21.0, 21.4, 150_000)), settings: S })
    expect([p.strategy, p.side, p.status, p.quality]).toEqual(['gap', 'long', 'waiting', 'A'])
    expect([p.order.entry, p.stop, p.risk, p.target, p.armedAt, p.exitBy, p.order.tif]).toEqual([21.51, 20.99, 0.52, 22.55, '09:35', '15:55', 'DAY'])
    expect(p.key).toBe('2026-12-02:gap:TST:long:1')
    expect(p.checks.every(c => /@\d?:?\d\d:\d\d/.test(c.cite))).toBe(true)
  })

  it('a −6% gap is a short: sell STP a cent under the first low, stop a cent over its high (lesson3 §4.1)', () => {
    const [p] = gapPlans({ row: gapRow(b5(0, 18.8, 18.9, 18.6, 18.7, 150_000)), settings: S })
    expect([p.side, p.order.entry, p.stop, p.risk, p.target]).toEqual(['short', 18.59, 18.91, 0.32, 17.95])
    expect(p.notes.map(n => n.key)).toContain('Short: check shortable shares and the short-sale rule (SSR) in TWS')
  })

  it('first bar at 1.9× the previous first-5-minute volume is a near miss; unknown history is not computable (B)', () => {
    const [near] = gapPlans({ row: gapRow(b5(0, 21.2, 21.5, 21.0, 21.4, 95_000)), settings: S })
    expect(near.status).toBe('near')
    expect(fails(near)).toEqual(['First 5 minutes at least 2× the volume of the previous sessions’ first 5 minutes'])
    const [b] = gapPlans({ row: gapRow(b5(0, 21.2, 21.5, 21.0, 21.4, 95_000), [], { prevFirst5: [] }), settings: S })
    expect([b.status, b.quality]).toEqual(['waiting', 'B'])
  })

  it('lesson3 hard filters: entry under $10, an ETF or a first candle over 5% wide are near misses', () => {
    const cheap = gapPlans({ row: gapRow(b5(0, 9.6, 9.7, 9.5, 9.65, 150_000), [], { prevClose: 9 }), settings: S })[0]
    expect(fails(cheap)).toEqual(['Entry at least $10'])
    const etf = gapPlans({ row: gapRow(b5(0, 21.2, 21.5, 21.0, 21.4, 150_000), [], { stockType: 'ETF' }), settings: S })[0]
    expect([etf.status, fails(etf)]).toEqual(['near', ['Not an ETF']])
    const wide = gapPlans({ row: gapRow(b5(0, 21.2, 22.5, 21.2, 22.4, 150_000)), settings: S })[0]
    expect(fails(wide)).toEqual(['First 5-minute candle range at most 5%'])
  })

  it('grade A needs both preferred checks: gap ≤ 10% and entry > $15', () => {
    const big = gapPlans({ row: gapRow(b5(0, 22.4, 22.6, 22.3, 22.5, 150_000)), settings: S })[0]   // +12%
    expect([big.status, big.quality]).toEqual(['waiting', 'B'])
    const low = gapPlans({ row: gapRow(b5(0, 12.7, 12.8, 12.6, 12.75, 150_000), [], { prevClose: 12 }), settings: S })[0]   // entry 12.81
    expect([low.status, low.quality]).toEqual(['waiting', 'B'])
  })

  it('the 70% stop keeps the target price', () => {
    const [full] = gapPlans({ row: gapRow(b5(0, 21.2, 21.5, 21.0, 21.4, 150_000)), settings: S })
    const [p] = gapPlans({ row: gapRow(b5(0, 21.2, 21.5, 21.0, 21.4, 150_000)), settings: S, gapStop70: true })
    expect(p.target).toBe(full.target)
    expect(p.stop).toBe(Math.round((21.51 - 0.7 * (21.51 - 21.0)) * 100) / 100)
    expect(p.targetR).toBeGreaterThan(2)
  })

  it('a late fill counts and the plan is tracked to its target; a rerun on the same bars gives the same plan', () => {
    const more = [b5(1, 21.4, 21.45, 21.2, 21.3), b5(2, 21.3, 21.4, 21.1, 21.35), b5(3, 21.35, 21.6, 21.3, 21.55), b5(4, 21.55, 22.7, 21.5, 22.6)]
    const r = gapRow(b5(0, 21.2, 21.5, 21.0, 21.4, 150_000), more)
    const [p] = gapPlans({ row: r, settings: S })
    expect([p.status, p.fill?.time, p.exit?.reason, p.exit?.r]).toEqual(['target', '09:45', 'target', 2])
    expect(gapPlans({ row: r, settings: S })).toEqual([p])
  })
})

describe('SCR', () => {
  // small cap: prev close 4.00, run to 5.60 by 10:10 on 200K bars, then a pullback
  const run = [
    b5(0, 4.5, 4.8, 4.4, 4.7), b5(1, 4.7, 4.9, 4.6, 4.85), b5(2, 4.85, 5.0, 4.8, 4.95), b5(3, 4.95, 5.1, 4.9, 5.05), b5(4, 5.05, 5.2, 5.0, 5.15),
    b5(5, 5.15, 5.3, 5.1, 5.25), b5(6, 5.25, 5.4, 5.2, 5.35), b5(7, 5.35, 5.5, 5.3, 5.45), b5(8, 5.45, 5.6, 5.4, 5.55),
  ].map(b => ({ ...b, volume: 200_000 }))
  const stall = [b5(9, 5.55, 5.55, 5.4, 5.45), b5(10, 5.45, 5.5, 5.38, 5.42), b5(11, 5.42, 5.48, 5.36, 5.4), b5(12, 5.4, 5.46, 5.35, 5.39), b5(13, 5.39, 5.44, 5.34, 5.38), b5(14, 5.38, 5.42, 5.33, 5.37)]
    .map(b => ({ ...b, volume: 200_000 }))
  const scrRow = (m5: MinuteBar[]) => row({ prevClose: 4, daily: daily(70, 4, 1_000_000), m5 })

  it('one stall bar gives nothing; two arm a buy a cent over the last stall high, above the first 5m high and SMA9', () => {
    expect(stallLength([...run, ...stall], 9)).toBe(1)
    expect(scrPlans({ row: scrRow([...run, stall[0]]), settings: S })).toEqual([])
    const [p] = scrPlans({ row: scrRow([...run, ...stall.slice(0, 2)]), settings: S })
    expect([p.status, p.quality, p.order.entry, p.stop, p.risk, p.target, p.targetR, p.armedAt, p.entryUntil]).toEqual(['waiting', 'A', 5.51, 5.37, 0.14, 6.07, 4, '10:25', '12:05'])
    expect(p.checks.find(c => c.key === 'Entry above the first 5-minute high')!.pass).toBe(true)
    expect(p.checks.find(c => c.key === 'Entry above the 9-bar average')!.pass).toBe(true)
  })

  it('a longer stall moves the order down; the sixth stall bar cancels it', () => {
    const [p5] = scrPlans({ row: scrRow([...run, ...stall.slice(0, 5)]), settings: S })
    expect([p5.status, p5.order.entry, p5.stop, p5.refs.updates, p5.armedAt]).toEqual(['waiting', 5.45, 5.33, 3, '10:25'])
    expect(stallLength([...run, ...stall], 14)).toBe(6)
    const [p6] = scrPlans({ row: scrRow([...run, ...stall]), settings: S })
    expect(p6.status).toBe('expired')
    expect(p6.notes.map(n => n.key)).toContain('The pattern broke before the trigger, so the rule cancels the order (A)')
  })

  it('the stop is at least 6¢ under the entry', () => {
    const tight = [b5(9, 5.55, 5.55, 5.52, 5.53, 200_000), b5(10, 5.53, 5.54, 5.53, 5.535, 200_000)]
    const [p] = scrPlans({ row: scrRow([...run, ...tight]), settings: S })
    expect([p.order.entry, p.stop, p.risk]).toEqual([5.55, 5.49, 0.06])
    expect(p.quality).toBe('B')   // preferred: stop ≥ 10¢
  })

  it('an entry under the first 5-minute high is a near miss', () => {
    const spiked = [{ ...run[0], high: 5.8 }, ...run.slice(1), ...stall.slice(0, 2)]
    const [p] = scrPlans({ row: scrRow(spiked), settings: S })
    expect([p.status, fails(p)]).toEqual(['near', ['Entry above the first 5-minute high']])
  })

  it('nothing arms on a bar ending after 12:00; an unfilled order lapses at 12:05', () => {
    // a slow climb all morning, the stall completes on the 11:55 bar (ends 12:00) or the 12:00 bar (ends 12:05)
    const climb = (n: number) => Array.from({ length: n }, (_, i) => b5(i, 4.5 + i * 0.02, 4.52 + i * 0.02 + 0.03, 4.48 + i * 0.02, 4.51 + i * 0.02, 400_000))
    const late = (n: number) => { const c = climb(n); const top = c[n - 1].high; return [...c, b5(n, top - 0.02, top - 0.01, top - 0.08, top - 0.05, 400_000), b5(n + 1, top - 0.05, top - 0.02, top - 0.09, top - 0.06, 400_000)] }
    const at1200 = late(29)   // stall bars 11:55 and 12:00 → ends 12:05
    expect(at1200[at1200.length - 1].time).toBe('12:00')
    expect(scrPlans({ row: row({ prevClose: 3.9, daily: daily(70, 3.9, 1e6), m5: at1200 }), settings: S })).toEqual([])
    const at1155 = late(28)
    const [p] = scrPlans({ row: row({ prevClose: 3.9, daily: daily(70, 3.9, 1e6), m5: [...at1155, b5(30, 5, 5.0, 4.9, 4.95, 400_000)] }), settings: S })
    expect([p.armedAt, p.status]).toEqual(['12:00', 'expired'])
  })
})

describe('SCM', () => {
  // 1-minute bars: a rise from 3.40 to 4.26, a flat stretch, a spike to 4.74, a pullback to the 20-bar average and a base
  const m1 = (i: number, o: number, h: number, l: number, c: number) => bar(minToTime(570 + i), o, h, l, c, 60_000)
  const bars: MinuteBar[] = []
  let c = 3.4
  for (let i = 0; i < 30; i++) { const n = Math.round((3.4 + (i * 0.86) / 29) * 100) / 100; bars.push(m1(i, c, n + 0.02, Math.min(c, n) - 0.02, n)); c = n }
  for (let i = 30; i < 50; i++) bars.push(m1(i, 4.26, 4.28, 4.24, 4.26))
  bars.push(m1(50, 4.26, 4.74, 4.26, 4.45), m1(51, 4.45, 4.46, 4.28, 4.32), m1(52, 4.32, 4.34, 4.25, 4.3), m1(53, 4.3, 4.36, 4.27, 4.31))
  const scmRow = (m: MinuteBar[]) => row({ prevClose: 3.2, daily: daily(70, 3.2, 300_000), m1: m })

  it('the lesson example: marked high 4.74 → buy 4.75, stop 4.28 (scm-examples-1@01:24-02:13)', () => {
    const [p] = scmPlans({ row: scmRow(bars), settings: S })
    expect([p.status, p.quality, p.order.entry, p.stop, p.risk, p.armedAt]).toEqual(['waiting', 'A', 4.75, 4.28, 0.47, '10:24'])
    expect(p.partial).toEqual({ fraction: 0.75, r: 2, price: 5.69, done: false, time: null })
    expect([p.target, p.targetKind, p.targetR]).toEqual([null, 'none', 2])
  })

  it('nothing before 09:45; a break of the marked high fills and the 75% partial is taken at 2R', () => {
    expect(scmPlans({ row: scmRow(bars.filter(b => b.min < 585)), settings: S })).toEqual([])
    const after = [...bars, m1(54, 4.31, 4.8, 4.3, 4.78), m1(55, 4.78, 5.75, 4.76, 5.6)]
    const [p] = scmPlans({ row: scmRow(after), settings: S })
    expect([p.status, p.fill?.price, p.partial?.done]).toEqual(['triggered', 4.75, true])
  })

  it('the stop is at least 15¢ under the entry', () => {
    const plans = scmPlans({ row: scmRow(bars), settings: S })
    expect(plans.every(p => p.risk >= 0.15)).toBe(true)
  })
})

describe('Reversal', () => {
  // up 12% from 50: run to 56 by the 10:25 bar, then a 30-minute candle under the previous high
  const runBars = [
    b5(0, 51, 51.5, 50.8, 51.4), b5(1, 51.4, 52, 51.3, 51.9), b5(2, 51.9, 52.5, 51.8, 52.4), b5(3, 52.4, 53, 52.3, 52.9), b5(4, 52.9, 53.4, 52.8, 53.3), b5(5, 53.3, 53.5, 53.1, 53.4),
    b5(6, 53.4, 54, 53.4, 53.9), b5(7, 53.9, 54.6, 53.8, 54.5), b5(8, 54.5, 55.2, 54.4, 55.1), b5(9, 55.1, 55.6, 55, 55.5), b5(10, 55.5, 55.9, 55.4, 55.8), b5(11, 55.8, 56, 55.5, 55.7),
  ].map(b => ({ ...b, volume: 150_000 }))
  const pull = (low: number, high = 55.6) => [b5(12, 55.7, high, 55, 55.2), b5(13, 55.2, 55.3, low, 55), b5(14, 55, 55.2, 54.8, 55.1), b5(15, 55.1, 55.3, 54.9, 55), b5(16, 55, 55.2, 54.9, 55.1), b5(17, 55.1, 55.3, 55, 55.2)]
    .map(b => ({ ...b, volume: 60_000 }))
  const revRow = (m5: MinuteBar[]) => row({ prevClose: 50, daily: daily(70, 50, 1_000_000), m5 })

  it('arms at 11:00 a cent over the pullback candle, stop a cent under it, 2R', () => {
    const [p] = reversalPlans({ row: revRow([...runBars, ...pull(54.5)]), settings: S })
    expect([p.side, p.status, p.order.entry, p.stop, p.risk, p.target, p.armedAt]).toEqual(['long', 'waiting', 55.61, 54.49, 1.12, 57.85, '11:00'])
    expect(p.quality).toBe('B')   // SPY not supplied
    expect(fails(p)).toEqual([])
  })

  it('rejects a 41% pullback (near miss) and an entry below 60% of the range (no plan)', () => {
    const [p41] = reversalPlans({ row: revRow([...runBars, ...pull(53.54)]), settings: S })
    expect([p41.status, fails(p41)]).toEqual(['near', ['Pullback at most 40% of the move']])
    expect(reversalPlans({ row: revRow([...runBars, ...pull(52.6, 53.4).map(b => ({ ...b, high: Math.min(b.high, 53.4) }))]), settings: S })).toEqual([])
  })

  it('SPY moving the same way completes grade A', () => {
    const spy = row({ symbol: 'SPY', prevClose: 600, m5: [b5(0, 600, 602, 599, 601), b5(17, 603, 604, 602, 603)] })
    const [p] = reversalPlans({ row: revRow([...runBars, ...pull(54.5)]), settings: S, spy })
    expect(p.quality).toBe('A')
  })
})

describe('Spring', () => {
  // up from 100: run to 110 by 09:55, then a box under 110 touched twice
  const up = [
    b5(0, 104, 105, 103.8, 104.8, 200_000), b5(1, 104.8, 106, 104.6, 105.9, 200_000), b5(2, 105.9, 107.2, 105.8, 107, 200_000), b5(3, 107, 108.4, 106.9, 108.2, 200_000),
    b5(4, 108.2, 109.5, 108.1, 109.3, 200_000), b5(5, 109.3, 110, 109, 109.6, 200_000), b5(6, 109.6, 109.7, 109, 109.2, 80_000), b5(7, 109.2, 109.5, 108.9, 109.3, 80_000),
    b5(8, 109.3, 109.95, 109.1, 109.8, 80_000), b5(9, 109.8, 109.9, 109.3, 109.5, 80_000), b5(10, 109.5, 109.6, 109, 109.1, 80_000),
  ]
  const springRow = (m5: MinuteBar[], over: Partial<SessionRow> = {}) => row({ prevClose: 100, daily: daily(70, 100, 2_000_000), m5, ...over })
  const mirror = (b: MinuteBar): MinuteBar => ({ ...b, open: 200 - b.open, high: 200 - b.low, low: 200 - b.high, close: 200 - b.close })

  it('8 bars in a tight box with two touches of its high arm a long a cent over it; stop under the last 6 lows', () => {
    expect(springBox(up, 10, 'long', 10)).toMatchObject({ bars: 8, top: 110, touches: 4 })
    expect(springBox(up, 9, 'long', 10)).toBeNull()   // 7 bars
    const climb = Array.from({ length: 12 }, (_, i) => b5(i, 100 + i * 0.1, 100.12 + i * 0.1, 99.98 + i * 0.1, 100.1 + i * 0.1))
    expect(springBox(climb, 11, 'long', 10)).toBeNull()   // a new high every bar is not a pause
    const [p] = springPlans({ row: springRow(up), settings: S })
    expect([p.strategy, p.side, p.status, p.order.entry, p.stop, p.risk, p.target, p.armedAt]).toEqual(['spring', 'long', 'waiting', 110.01, 108.89, 1.12, 112.25, '10:25'])
    expect(p.checks.find(c => c.level === 'manual')!.pass).toBeNull()
    expect(fails(p)).toEqual([])
  })

  it('the breakout fills and the 2R target is reached', () => {
    const [p] = springPlans({ row: springRow([...up, b5(11, 109.1, 110.6, 109, 110.5, 300_000), b5(12, 110.5, 112.4, 110.4, 112.3, 300_000)]), settings: S })
    expect([p.status, p.fill?.price, p.exit?.price, p.exit?.r]).toEqual(['target', 110.01, 112.25, 2])
  })

  it('shorts mirror longs', () => {
    const [p] = springPlans({ row: springRow(up.map(mirror)), settings: S })
    expect([p.side, p.order.entry, p.stop, p.target]).toEqual(['short', 89.99, 91.11, 87.75])
    expect(p.notes.map(n => n.key)).toContain('Short: check shortable shares and the short-sale rule (SSR) in TWS')
  })

  it('one touch is not a spring; light volume by 10:00 is a near miss; a tight box keeps a 25¢ stop', () => {
    const oneTouch = up.map(b => (b.min >= 600 ? { ...b, high: Math.min(b.high, 109.5) } : b))
    expect(springPlans({ row: springRow(oneTouch), settings: S })).toEqual([])
    const [light] = springPlans({ row: springRow(up, { daily: daily(70, 100, 5_000_000) }), settings: S })
    expect([light.status, fails(light)]).toEqual(['near', ['Volume by 10:00 NY at least half the daily average']])
    const tight = up.map((b, i) => (i >= 5 ? { ...b, high: i % 3 === 0 ? 110 : 109.95, low: 109.9, open: 109.92, close: 109.93 } : b))
    const [t] = springPlans({ row: springRow(tight), settings: S })
    expect([t.order.entry, t.stop, t.risk]).toEqual([110.01, 109.76, 0.25])
  })
})

describe('Spring breakout time (lesson5-options@1:30:10-1:30:43)', () => {
  const up = [
    b5(0, 104, 105, 103.8, 104.8, 200_000), b5(1, 104.8, 106, 104.6, 105.9, 200_000), b5(2, 105.9, 107.2, 105.8, 107, 200_000), b5(3, 107, 108.4, 106.9, 108.2, 200_000),
    b5(4, 108.2, 109.5, 108.1, 109.3, 200_000), b5(5, 109.3, 110, 109, 109.6, 200_000), b5(6, 109.6, 109.7, 109, 109.2, 80_000), b5(7, 109.2, 109.5, 108.9, 109.3, 80_000),
    b5(8, 109.3, 109.95, 109.1, 109.8, 80_000), b5(9, 109.8, 109.9, 109.3, 109.5, 80_000), b5(10, 109.5, 109.6, 109, 109.1, 80_000),
  ]
  const springRow = (m5: MinuteBar[]) => row({ prevClose: 100, daily: daily(70, 100, 2_000_000), m5 })
  const check = (p: Plan) => p.checks.find(c => c.key === 'Breakout before 15:00 ET')!

  it('is a preferred assumption check: met at 10:25, not met once the box still waits at 15:00 ET', () => {
    const [early] = springPlans({ row: springRow(up), settings: S })
    expect(check(early)).toMatchObject({ pass: true, level: 'preferred', value: '10:25', assumption: true, cite: 'lesson5-options@1:30:10-1:30:43' })
    const flat = Array.from({ length: 56 }, (_, k) => b5(11 + k, 109.3, 109.5, 109.1, 109.3, 80_000))   // bars to 15:00–15:05
    const [late] = springPlans({ row: springRow([...up, ...flat]), settings: S })
    expect(late.status).toBe('waiting')
    expect(check(late)).toMatchObject({ pass: false, value: '15:05' })
    expect(fails(late)).toEqual([])
  })
})

describe('IPO day 2', () => {
  const listing = [{ date: addSessions(DAY, -1), open: 20, high: 23, low: 19.5, close: 21, volume: 9e6 }]
  const first15 = (low: number) => [b5(0, 21, 21.4, low, 21.3, 20_000), b5(1, 21.3, 21.53, 21.1, 21.4, 20_000), b5(2, 21.4, 21.5, 21.2, 21.45, 20_000)]

  it('arms at 09:45 over the first 15-minute candle when high × 0.95 < low and ≥ 50K shares traded', () => {
    const [p] = ipoDay2Plans({ row: row({ symbol: 'NEWCO', prevClose: 21, daily: listing, m5: first15(20.6) }), settings: S })
    expect([p.strategy, p.status, p.order.entry, p.stop, p.risk, p.target, p.armedAt]).toEqual(['ipoDay2', 'waiting', 21.54, 20.59, 0.95, 23.44, '09:45'])
    expect(p.checks.find(c => c.key === 'Not a clinical-stage biotech (check by hand)')!.level).toBe('manual')
  })

  it('a candle wider than 5% is a near miss; only day 2 counts', () => {
    const [p] = ipoDay2Plans({ row: row({ prevClose: 21, daily: listing, m5: first15(20.4) }), settings: S })
    expect([p.status, fails(p)]).toEqual(['near', ['Stop within 5%: high × 0.95 is below the low']])
    expect(ipoDay2Plans({ row: row({ prevClose: 21, daily: [...listing, { ...listing[0], date: DAY }].slice(0, 1).concat([{ ...listing[0], date: addSessions(DAY, -2) }]), m5: first15(20.6) }), settings: S })).toEqual([])
  })
})

describe('intradayPlans', () => {
  it('a quiet large cap gives nothing; plans keep their rule order', () => {
    const quiet = Array.from({ length: 30 }, (_, i) => b5(i, 100, 100.3, 99.8, 100.1))
    expect(intradayPlans({ row: row({ m5: quiet }), settings: S })).toEqual([])
    expect(intradayPlans({ row: row({ m5: [] }), settings: S })).toEqual([])
  })
})
