import { describe, expect, it } from 'vitest'
import type { Bar } from './indicators'
import type { MinuteBar } from './intraday'
import { addSessions } from './marketClock'
import {
  bollingerLimitPlans, bollingerOpenPlan, bollingerOpenSide, bollingerThresholds, bollingerWatch, dailyPlans, dayAfterPlan,
  dayAfterSessionN, ipoSwingPlan, isEtf, scSwingPlan, twoThirdsLevels,
} from './planDaily'
import { DEFAULT_PLAN_SETTINGS, parsePlanSettings } from './planRisk'
import { advanceDailyPlan, trackPlan } from './planTrack'
import type { PlanSettings } from './planTypes'

const S: PlanSettings = DEFAULT_PLAN_SETTINGS
/** n sessions ending on `last`, built from a per-index function. */
function series(n: number, last: string, f: (i: number) => Omit<Bar, 'date'>): Bar[] {
  return Array.from({ length: n }, (_, i) => ({ date: addSessions(last, i - (n - 1)), ...f(i) }))
}
const flat = (price: number, volume: number) => () => ({ open: price, high: price * 1.01, low: price * 0.99, close: price, volume })
const m = (time: string, open: number, high: number, low: number, close: number): MinuteBar => {
  const [h, mm] = time.split(':').map(Number)
  return { time, min: h * 60 + mm, open, high, low, close, volume: 1000 }
}
/** Six 5-minute bars 09:30–09:55 spanning [low, high], then optional later bars. */
const first30 = (high: number, low: number, open = (high + low) / 2): MinuteBar[] =>
  ['09:30', '09:35', '09:40', '09:45', '09:50', '09:55'].map((t, i) => m(t, i === 0 ? open : (high + low) / 2, i === 2 ? high : (high + low) / 2 + 0.01, i === 4 ? low : (high + low) / 2 - 0.01, (high + low) / 2))

describe('SC Swing', () => {
  // big day: +80% to the high on 5M shares, then one inside bar 3.05–3.37
  const daily = (last = '2026-11-30') => {
    const base = series(30, addSessions(last, -2), flat(2, 200_000))
    return [...base, { date: addSessions(last, -1), open: 2.1, high: 3.6, low: 2.0, close: 3.3, volume: 5_000_000 },
      { date: last, open: 3.2, high: 3.37, low: 3.05, close: 3.2, volume: 1_500_000 }]
  }
  const day = '2026-12-01'

  it('GTC stop-limit a cent over the inside bar, limit = entry × 1.02, stop under it, 3R', () => {
    const p = scSwingPlan({ symbol: 'SCS', daily: daily(), day, settings: S, stockType: 'COMMON' })!
    expect(p.order).toEqual({ type: 'STP LMT', entry: 3.38, limit: 3.45, tif: 'GTC' })
    expect(p.order.limit).toBe(Math.round(3.38 * 1.02 * 100) / 100)
    expect([p.stop, p.risk, p.target, p.targetR]).toEqual([3.04, 0.34, 4.4, 3])
    expect(p.status).toBe('waiting')
    expect(p.quality).toBe('A')
    expect(p.key).toBe('2026-12-01:scSwing:SCS:long:1')
    expect(p.lastEntryDay).toBe('2026-12-03')
    expect(p.checks.every(c => /@(\d:)?\d\d:\d\d/.test(c.cite))).toBe(true)
  })

  it('unknown contract type is not computable (grade B); an ETF is a near miss', () => {
    expect(scSwingPlan({ symbol: 'SCS', daily: daily(), day, settings: S })!.quality).toBe('B')
    expect(scSwingPlan({ symbol: 'SCS', daily: daily(), day, settings: S, stockType: 'ETF' })!.status).toBe('near')
  })

  it('a stop more than 25% under the entry fails a preferred assumption check: grade B, the plan stays (APUS)', () => {
    const base = series(30, addSessions('2026-11-30', -2), flat(2, 200_000))
    const wide = [...base, { date: '2026-11-27', open: 2.2, high: 10, low: 2.1, close: 4.5, volume: 5_000_000 },
      { date: '2026-11-30', open: 4.2, high: 4.58, low: 2.95, close: 3.6, volume: 1_500_000 }]
    const p = scSwingPlan({ symbol: 'APUS', daily: wide, day, settings: S, stockType: 'COMMON' })!
    expect([p.order.entry, p.stop]).toEqual([4.59, 2.94])
    const c = p.checks.find(x => x.key === 'Stop within {v} of the entry (≤{max}%)')!
    expect(c).toMatchObject({ pass: false, level: 'preferred', assumption: true, value: '35.9%', cite: 'lesson3@0:28:08-0:29:02' })
    expect(c.vars).toEqual({ v: '35.9%', max: 25 })
    expect(p.status).toBe('waiting')
    expect(p.quality).toBe('B')
    // a looser setting lets it pass
    expect(scSwingPlan({ symbol: 'APUS', daily: wide, day, settings: { ...S, scSwingMaxStopPct: 0.4 }, stockType: 'COMMON' })!.quality).toBe('A')
  })

  it('a normal inside bar passes the stop-distance check', () => {
    const p = scSwingPlan({ symbol: 'SCS', daily: daily(), day, settings: S, stockType: 'COMMON' })!
    expect(p.checks.find(x => x.key === 'Stop within {v} of the entry (≤{max}%)')).toMatchObject({ pass: true, value: '10.1%' })
  })

  it('the stop trails to each session low; an unfilled order expires after 3 sessions', () => {
    const p = scSwingPlan({ symbol: 'SCS', daily: daily(), day, settings: S, stockType: 'COMMON' })!
    const held = advanceDailyPlan(p, [{ date: '2026-12-01', open: 3.3, high: 3.6, low: 3.25, close: 3.5, volume: 1 }, { date: '2026-12-02', open: 3.5, high: 3.9, low: 3.42, close: 3.8, volume: 1 }])
    expect(held.status).toBe('triggered')
    expect(held.stop).toBe(3.41)
    const quiet = ['2026-12-01', '2026-12-02', '2026-12-03'].map(date => ({ date, open: 3.2, high: 3.3, low: 3.1, close: 3.2, volume: 1 }))
    expect(advanceDailyPlan(p, quiet.slice(0, 2)).status).toBe('waiting')
    expect(advanceDailyPlan(p, quiet).status).toBe('expired')
  })
})

describe('Day After', () => {
  // big day Wed 2026-11-25 (+30% close to close above $12 on 4× volume); Thanksgiving 11-26 is closed
  const daily = series(70, '2026-11-25', i => (i === 69 ? { open: 15, high: 17, low: 14.8, close: 16.25, volume: 4_000_000 } : flat(12.5, 1_000_000)()))
  const at = (day: string, m5?: MinuteBar[], settings = S) => dayAfterPlan({ symbol: 'DAF', daily, day, settings, m5, stockType: 'COMMON' })

  it('counts days across the holiday: 11-27 is day 2, 12-01 day 4, nothing on day 5', () => {
    expect(dayAfterSessionN(0, '2026-11-25', '2026-11-27')).toBe(2)
    expect(at('2026-11-27')!.sessionN).toBe(2)
    expect(at('2026-11-30')!.sessionN).toBe(3)
    expect(at('2026-12-01')!.sessionN).toBe(4)
    expect(at('2026-12-02')).toBeNull()
  })

  it('is forming until the first 30-minute candle closes, then arms at 10:00 with 1.7R', () => {
    const f = at('2026-11-27')!
    expect(f.status).toBe('forming')
    expect(f.stop).toBeNull()
    expect(f.exitBy).toBe('12:55')   // half day after Thanksgiving
    const p = at('2026-11-30', first30(13.5, 12.8))!
    expect(p.status).toBe('waiting')
    expect([p.order.entry, p.stop, p.target, p.armedAt, p.exitBy]).toEqual([13.51, 12.79, 14.73, '10:00', '15:55'])
    expect(p.checks.find(c => c.level === 'manual')!.pass).toBeNull()
    expect(p.quality).toBe('A')
  })

  it('two-thirds stop keeps the R multiple: target = entry + 1.7 × risk′', () => {
    const p = at('2026-11-30', first30(13.5, 12.8), parsePlanSettings({ dayAfterStop: 'twoThirds' }))!
    const rr = Math.max(Math.round(0.72 * (2 / 3) * 100) / 100, 0.65 * 0.72)
    expect(p.risk).toBe(0.48)
    expect(p.stop).toBe(Math.round((13.51 - rr) * 100) / 100)
    expect(p.target).toBe(Math.round((13.51 + 1.7 * rr) * 100) / 100)
    expect(twoThirdsLevels(10, 0.03, 1.7).risk).toBe(0.02)
  })

  it('an untriggered plan expires at exitBy', () => {
    const p = at('2026-11-30', first30(13.5, 12.8))!
    const t = trackPlan(p, [...first30(13.5, 12.8), m('10:00', 13.2, 13.4, 13.1, 13.2), m('15:50', 13.2, 13.3, 13.1, 13.2)], { day: '2026-11-30' })
    expect(t.status).toBe('expired')
  })
})

describe('Bollinger', () => {
  const closes = [100, 101, 99, 102, 98, 100, 103, 97, 101, 99, 100, 102, 98, 101, 99, 100, 103, 97, 100, 99]
  const daily = (sym = 'SPY') => {
    const vol = sym === 'SPY' ? 80_000_000 : 100
    return closes.map((c, i) => ({ date: addSessions('2026-11-30', i - (closes.length - 1)), open: c, high: c + 1, low: c - 1, close: c, volume: vol }))
  }
  const longer = () => [...series(40, addSessions('2026-11-30', -20), flat(100, 80_000_000)), ...daily().slice(1)]

  it('open thresholds: x < lower(x) just under L*, not at the next cent; mirrored for U*', () => {
    const th = bollingerThresholds(closes, 2.1)!
    const lowerWith = (x: number) => { const xs = [...closes.slice(-19), x]; const mu = xs.reduce((a, b) => a + b) / 20; return mu - 2.1 * Math.sqrt(xs.reduce((s, v) => s + (v - mu) ** 2, 0) / 20) }
    const upperWith = (x: number) => { const xs = [...closes.slice(-19), x]; const mu = xs.reduce((a, b) => a + b) / 20; return mu + 2.1 * Math.sqrt(xs.reduce((s, v) => s + (v - mu) ** 2, 0) / 20) }
    const L = Math.floor(th.lowerOpen! * 100) / 100, U = Math.ceil(th.upperOpen! * 100) / 100
    expect(L).toBeLessThan(lowerWith(L))
    expect(L + 0.01).toBeGreaterThanOrEqual(lowerWith(L + 0.01))
    expect(U).toBeGreaterThan(upperWith(U))
    expect(U - 0.01).toBeLessThanOrEqual(upperWith(U - 0.01))
    expect(th.lowerOpen!).toBeLessThan(th.lower)   // the open drags the band down with it
    expect(bollingerOpenSide(th, L)).toBe('long')
    expect(bollingerOpenSide(th, U)).toBe('short')
    expect(bollingerOpenSide(th, 100)).toBeNull()
  })

  it('evening watch rows only for large, liquid names within 3% of a threshold', () => {
    const near = [...daily().slice(0, 19), { ...daily()[19], close: 96.5, low: 95.5, open: 97, high: 97.5 }]
    const w = bollingerWatch({ symbol: 'SPY', daily: near, day: '2026-12-01', settings: S })
    expect(w.map(p => [p.strategy, p.side, p.status])).toEqual([['boll1', 'long', 'forming']])
    expect(w[0].refs.lowerOpen).toBeGreaterThan(0)
    expect(bollingerWatch({ symbol: 'TINY', daily: near.map(b => ({ ...b, volume: 100 })), day: '2026-12-01', settings: S })).toEqual([])
  })

  it('option 1: an open below L* arms a long above the first 30-minute candle; the trigger follows unbroken candles', () => {
    const th = bollingerThresholds(longer().map(b => b.close))!
    const open = Math.floor(th.lowerOpen! * 100) / 100 - 0.5
    const bars = first30(open + 0.4, open - 0.6, open)
    const p = bollingerOpenPlan({ symbol: 'SPY', daily: longer(), day: '2026-12-01', settings: S, m5: bars })!
    expect(p).toMatchObject({ strategy: 'boll1', side: 'long', armedAt: '10:00', entryUntil: '15:55', exitBy: null, holdSessions: 10, lastEntryDay: '2026-12-01' })
    expect(p.order.entry).toBe(Math.round((open + 0.41) * 100) / 100)
    // the 10:00 candle stays under the first candle's high: the trigger moves to it
    const next = ['10:00', '10:05', '10:10', '10:15', '10:20', '10:25'].map(t => m(t, open, open + 0.2, open - 0.3, open))
    const q = bollingerOpenPlan({ symbol: 'SPY', daily: longer(), day: '2026-12-01', settings: S, m5: [...bars, ...next] })!
    expect(q.armedAt).toBe('10:30')
    expect(q.order.entry).toBe(Math.round((open + 0.21) * 100) / 100)
    expect(q.notes[0].vars).toEqual({ t: '10:00' })
    // open inside the band: nothing; first candle not complete: nothing
    expect(bollingerOpenPlan({ symbol: 'SPY', daily: longer(), day: '2026-12-01', settings: S, m5: first30(100.5, 99.5, 100) })).toBeNull()
    expect(bollingerOpenPlan({ symbol: 'SPY', daily: longer(), day: '2026-12-01', settings: S, m5: bars.slice(0, 3) })).toBeNull()
  })

  it('option 1 short: an open above U* sells a cent under the first 30-minute low (lesson3 TSLA)', () => {
    const th = bollingerThresholds(longer().map(b => b.close))!
    const open = Math.ceil(th.upperOpen! * 100) / 100 + 0.5
    const p = bollingerOpenPlan({ symbol: 'SPY', daily: longer(), day: '2026-12-01', settings: S, m5: first30(open + 0.6, open - 0.4, open) })!
    expect(p.side).toBe('short')
    expect(p.order.entry).toBe(Math.round((open - 0.41) * 100) / 100)
    expect(p.stop).toBe(Math.round((open + 0.61) * 100) / 100)
    expect(p.target!).toBeLessThan(p.order.entry)
    // valid only that session: not filled by exitBy → expired
    const t = trackPlan(p, [...first30(open + 0.6, open - 0.4, open), m('15:50', open, open + 0.1, open - 0.1, open)], { day: '2026-12-01' })
    expect(t.status).toBe('expired')
  })

  it('option 2: a limit 1% under the lower band for an index ETF, no stop before the close, the middle band as target', () => {
    const d = [...daily().slice(0, 19), { ...daily()[19], close: 96.5, low: 95.5, open: 97, high: 97.5 }]
    const [p] = bollingerLimitPlans({ symbol: 'SPY', daily: d, day: '2026-12-01', settings: S })
    const closes2 = d.map(b => b.close), mu = closes2.reduce((a, b) => a + b) / 20
    const sd = Math.sqrt(closes2.reduce((s, v) => s + (v - mu) ** 2, 0) / 20)
    expect(p.order).toEqual({ type: 'LMT', entry: Math.round((mu - 2.1 * sd) * 0.99 * 100) / 100, limit: Math.round((mu - 2.1 * sd) * 0.99 * 100) / 100, tif: 'DAY' })
    expect(p.stop).toBeNull()
    expect(p.targetKind).toBe('mid')
    expect(p.target).toBe(Math.round(mu * 100) / 100)
    expect(p.risk).toBe(Math.round(p.order.entry * 0.01 * 100) / 100)
    // filled intraday: still no stop; at the close the stop goes a cent under the day's low
    const filled = trackPlan(p, [m('10:00', p.order.entry + 0.2, p.order.entry + 0.3, p.order.entry - 0.5, p.order.entry - 0.2)], { day: '2026-12-01' })
    expect(filled.status).toBe('triggered')
    expect(filled.stop).toBeNull()
    const closed = advanceDailyPlan(p, [...d, { date: '2026-12-01', open: 95, high: 96, low: p.order.entry - 1, close: 95.5, volume: 1 }])
    expect(closed.stop).toBe(Math.round((p.order.entry - 1.01) * 100) / 100)
    // a close in the middle of the band lists nothing; a close already under the band is still listed (A)
    const wide = daily().map((b, i) => ({ ...b, close: i === 19 ? 100 : i % 2 ? 110 : 90, high: 111, low: 89 }))
    expect(bollingerLimitPlans({ symbol: 'SPY', daily: wide, day: '2026-12-01', settings: S })).toEqual([])
    const under = [...daily().slice(0, 19), { ...daily()[19], close: 90, low: 89.5, open: 92, high: 92.5 }]
    expect(bollingerLimitPlans({ symbol: 'SPY', daily: under, day: '2026-12-01', settings: S }).map(x => x.side)).toEqual(['long'])
    // a stock uses 2%
    const stock = bollingerLimitPlans({ symbol: 'BIG', daily: d.map(b => ({ ...b, volume: 80_000_000 })), day: '2026-12-01', settings: S, stockType: 'COMMON' })
    expect(stock[0].refs.offsetPct).toBe(2)
  })

  it('no ETF but the index ETFs, even without a stock type: leveraged and known funds are outside the universe (lesson3@0:06:27-0:06:39)', () => {
    const d = [...daily().slice(0, 19), { ...daily()[19], close: 96.5, low: 95.5, open: 97, high: 97.5 }].map(b => ({ ...b, volume: 40_000_000 }))
    const input = (symbol: string, over: { stockType?: string | null; name?: string | null } = {}) => ({ symbol, daily: d, day: '2026-12-01', settings: S, ...over })
    expect(isEtf('SOXL', null)).toBe(true)                    // leveraged.ts
    expect(isEtf('XLK', undefined)).toBe(true)                // the known list
    expect(isEtf('ABCD', null, 'Some Daily 2X Long ABC ETF')).toBe(true)   // the name
    expect(isEtf('BIG', null)).toBeNull()
    expect(isEtf('SOXL', 'COMMON')).toBe(false)               // the contract type decides when known
    for (const s of ['SOXL', 'TQQQ', 'XLK']) {
      expect(bollingerLimitPlans(input(s)), s).toEqual([])
      expect(bollingerWatch(input(s)), s).toEqual([])
    }
    expect(bollingerLimitPlans(input('ABCD', { name: 'Some Daily 2X Long ABC ETF' }))).toEqual([])
    // a large cap of unknown type is listed, with 'Not an ETF' not computable: grade B, never A
    const [big] = bollingerLimitPlans(input('BIG'))
    expect(big.checks.find(c => c.key === 'Not an ETF')).toMatchObject({ pass: null, level: 'required' })
    expect(big.quality).toBe('B')
    expect(bollingerLimitPlans(input('BIG', { stockType: 'COMMON' }))[0].quality).toBe('A')
    expect(bollingerWatch(input('BIG')).length).toBeGreaterThan(0)
    // the index ETFs need no such check
    expect(bollingerLimitPlans(input('SPY'))[0].checks.some(c => c.key === 'Not an ETF')).toBe(false)
  })
})

describe('IPO swing', () => {
  const ipo = (d1: Omit<Bar, 'date'>, more: Omit<Bar, 'date'>[] = []) => series(1 + more.length, addSessions('2026-11-20', more.length), i => (i === 0 ? d1 : more[i - 1]))

  it('from day 2: a cent over the day-1 high, a cent under its low, 2R; biotech is a manual check', () => {
    const daily = ipo({ open: 40, high: 43.87, low: 37.01, close: 41, volume: 9e6 })
    const p = ipoSwingPlan({ symbol: 'TEM', daily, day: '2026-11-23', settings: S, stockType: 'COMMON' })!
    expect([p.order.entry, p.stop, p.targetR, p.entryDay, p.lastEntryDay]).toEqual([43.88, 37, 2, '2026-11-23', null])
    expect(p.order.tif).toBe('GTC')
    expect(p.checks.find(c => c.key === 'Stop within 25% of the entry')!.pass).toBe(true)   // 43.88 × 0.75 = 32.91 < 37
    expect(p.checks.find(c => c.level === 'manual')!.pass).toBeNull()
  })

  it('rejects a stop more than 25% under the entry; skips long histories; walks earlier sessions', () => {
    expect(ipoSwingPlan({ symbol: 'X', daily: ipo({ open: 10, high: 12, low: 8, close: 9, volume: 1e6 }), day: '2026-11-23', settings: S })!.status).toBe('near')
    expect(ipoSwingPlan({ symbol: 'X', daily: series(41, '2026-11-20', flat(10, 1e6)), day: '2026-11-23', settings: S })).toBeNull()
    const walked = ipoSwingPlan({ symbol: 'TEM', daily: ipo({ open: 40, high: 43.87, low: 37.01, close: 41, volume: 9e6 }, [{ open: 42, high: 45, low: 41.5, close: 44.5, volume: 5e6 }]), day: '2026-11-24', settings: S })!
    expect(walked.status).toBe('triggered')
    expect(walked.fill).toEqual({ price: 43.88, day: '2026-11-23', time: null })
    const done = ipoSwingPlan({ symbol: 'TEM', daily: ipo({ open: 40, high: 43.87, low: 37.01, close: 41, volume: 9e6 }, [{ open: 42, high: 45, low: 36, close: 36.5, volume: 5e6 }, { open: 36, high: 37, low: 35, close: 36, volume: 1e6 }]), day: '2026-11-25', settings: S })
    expect(done).toBeNull()
  })
})

describe('dailyPlans', () => {
  it('collects the plans of one symbol and keeps keys unique', () => {
    // 60 sessions: a shorter history would also read as a recent listing (IPO swing, A)
    const d = series(60, '2026-11-30', flat(100, 80_000_000))
    const ps = dailyPlans({ symbol: 'SPY', daily: [...d.slice(0, 59), { ...d[59], close: 98.2, low: 98, open: 99, high: 99.5 }], day: '2026-12-01', settings: S })
    expect(ps.length).toBeGreaterThan(0)
    expect(new Set(ps.map(p => p.key)).size).toBe(ps.length)
    expect(ps.every(p => p.strategy === 'boll1' || p.strategy === 'boll2')).toBe(true)
  })
})
