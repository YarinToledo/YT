import { describe, expect, it } from 'vitest'
import {
  asOfTime, avgDailyVolume, bars15, bars30, dayStats, expectedFraction, groupBars, isDelayed, lagSeconds, pacedVolume,
  parseSessionRow, sessionPace, smaLast, smaSeries, toMinuteBar, type MinuteBar, type RawBar,
} from './intraday'
import type { Bar } from './indicators'

const t = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
/** n 5-minute bars from 09:30 with a rising price. */
const m5 = (n: number, from = 570, vol = 1000): MinuteBar[] =>
  Array.from({ length: n }, (_, i) => ({ time: t(from + 5 * i), min: from + 5 * i, open: 10 + i, high: 10.5 + i, low: 9.5 + i, close: 10.2 + i, volume: vol }))
const daily = (n: number, vol = 1_000_000, last = '2026-11-30'): Bar[] => {
  const end = Date.parse(`${last}T00:00:00Z`)
  return Array.from({ length: n }, (_, i) => ({ date: new Date(end - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10), open: 10, high: 11, low: 9, close: 10, volume: vol }))
}

describe('30- and 15-minute candles', () => {
  it('six 5-minute bars make one 30-minute bar; a partial group is dropped', () => {
    const b = bars30(m5(10))
    expect(b).toHaveLength(1)
    expect(b[0]).toEqual({ time: '09:30', min: 570, open: 10, high: 15.5, low: 9.5, close: 15.2, volume: 6000 })
    expect(bars30(m5(5))).toEqual([])
    expect(bars30(m5(12)).map(x => x.time)).toEqual(['09:30', '10:00'])
  })
  it('15-minute candles for IPO day 2', () => {
    expect(bars15(m5(7)).map(x => [x.time, x.high, x.low])).toEqual([['09:30', 12.5, 9.5], ['09:45', 15.5, 12.5]])
  })
  it('a group with a missing bar counts once a later bar exists (no-trade bars are left out, A)', () => {
    const xs = m5(8).filter(b => b.time !== '09:40')
    expect(bars30(xs)).toHaveLength(1)
    expect(bars30(xs.slice(0, 5))).toHaveLength(0)
    expect(groupBars(m5(6), 7)).toEqual([])
    expect(groupBars(m5(6), 25)).toHaveLength(1)
  })
})

describe('paced volume', () => {
  it('expected share of the day at 30/60/120 minutes', () => {
    expect(expectedFraction(30)).toBeCloseTo(0.2)
    expect(expectedFraction(60)).toBeCloseTo(0.3)
    expect(expectedFraction(120)).toBeCloseTo(0.4)
    expect(expectedFraction(390)).toBe(1)
    expect(expectedFraction(500)).toBe(1)
    expect(expectedFraction(15)).toBeCloseTo(0.1)
  })
  it('scales minutes on half days (210-minute session)', () => {
    expect(expectedFraction(105, 210)).toBeCloseTo(expectedFraction(195))
    expect(expectedFraction(210, 210)).toBe(1)
    expect(expectedFraction(30, 210)).toBeGreaterThan(expectedFraction(30))
  })
  it('1× the average volume after 30 minutes paces 5×', () => {
    expect(pacedVolume(1_000_000, 1_000_000, 30)).toBeCloseTo(5)
    expect(pacedVolume(1, null, 30)).toBeNull()
    // minutes are counted to the end of the last completed bar: six bars → 30 minutes
    const p = sessionPace(m5(6, 570, 1_000_000 / 6), daily(70), '2026-12-01')
    expect(p.minutes).toBe(30)
    expect(p.paced).toBeCloseTo(5)
  })
  it('63-session average before the day', () => {
    const d = [...daily(80, 1000), { date: '2026-12-01', open: 1, high: 1, low: 1, close: 1, volume: 9e9 }]
    expect(avgDailyVolume(d, '2026-12-01')).toBe(1000)
    expect(avgDailyVolume(daily(5), '2026-12-01')).toBeNull()
  })
})

describe('delay', () => {
  it('is delayed at a 915 s lag and not at 150 s', () => {
    expect(isDelayed(915)).toBe(true)
    expect(isDelayed(150)).toBe(false)
    expect(isDelayed(null)).toBe(false)
  })
  it('lag is the fetch time minus the end of the last completed bar', () => {
    // §2's example pairs 10:20:21 with 915 s; 10:20:21 − 10:05:00 is 921 s
    expect(lagSeconds('2026-12-02T10:20:21-05:00', '2026-12-02', '10:05')).toBe(921)
    expect(lagSeconds('nonsense', '2026-12-02', '10:05')).toBeNull()
    expect(asOfTime(m5(8))).toBe('10:10')
    expect(asOfTime([])).toBeNull()
  })
})

describe('session_bars rows', () => {
  const payload = {
    v: 1, fetched_at: '2026-12-02T10:20:21-05:00', name: 'ABC Corp', stock_type: 'COMMON', sources: ['TOP_PERC_GAIN'],
    prev_close: 12.4, prev_close_src: 'daily',
    daily: [['2026-12-01', 12.1, 12.6, 11.9, 12.4, 1830000], ['2026-12-02', 1, 1, 1, 1, 1], ['bad', 1, 1, 1, 1, 1]],
    prev_first5: [['2026-11-30', 11.9, 12.1, 11.8, 12.0, 85000]],
    m5: [['09:30', 13.2, 13.5, 13.0, 13.4, 250000], ['09:35', 13.4, 13.3, 13.5, 13.4, 1], ['04:00', 13, 13, 13, 13, 1], ['10:00', 13.4, 13.6, 13.3, 13.5, 90000]] as RawBar[],
    m5_live: ['10:05', 13.6, 13.7, 13.5, 13.6, 40000], m1: [], m1_live: null,
  }
  it('drops bad and pre-market bars, derives as_of and lag, keeps the forming bar apart', () => {
    const r = parseSessionRow('ABC', '2026-12-02', payload)!
    expect(r.m5.map(b => b.time)).toEqual(['09:30', '10:00'])   // high < low and pre-market bars dropped
    expect(r.m5Live?.time).toBe('10:05')
    expect(r.daily.map(b => b.date)).toEqual(['2026-12-01'])   // today's and malformed daily bars dropped
    expect(r.asOf).toBe('10:05')
    expect(r.lagS).toBe(921)
    expect(r.delayed).toBe(true)
    expect(r.prevClose).toBe(12.4)
    expect(r.stockType).toBe('COMMON')
  })
  it('uses the worker values when present and rejects non-objects', () => {
    const r = parseSessionRow('ABC', '2026-12-02', { ...payload, as_of: '10:00', lag_s: 100, delayed: false })!
    expect([r.asOf, r.lagS, r.delayed]).toEqual(['10:00', 100, false])
    expect(parseSessionRow('ABC', '2026-12-02', null)).toBeNull()
    expect(parseSessionRow('ABC', '2026-12-02', [])).toBeNull()
    expect(parseSessionRow('ABC', 'x', {})).toBeNull()
  })
  it('a forming bar older than the last completed bar is ignored', () => {
    const r = parseSessionRow('ABC', '2026-12-02', { ...payload, m5_live: ['09:30', 13, 13, 13, 13, 1] })!
    expect(r.m5Live).toBeNull()
    expect(toMinuteBar(['9:30', 1, 1, 1, 1, 1])).toBeNull()
  })
})

describe('SMA and day stats', () => {
  it('SMA9 matches a hand calculation', () => {
    const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    expect(smaSeries(xs, 9)).toEqual([null, null, null, null, null, null, null, null, 5, 6])
    expect(smaLast(xs, 9)).toBe(6)
    expect(smaLast(xs.slice(0, 3), 9)).toBeNull()
  })
  it('high, low and their times include the forming bar', () => {
    const s = dayStats(m5(3), { time: '09:45', min: 585, open: 12, high: 20, low: 11, close: 19, volume: 5 })!
    expect(s).toMatchObject({ open: 10, high: 20, low: 9.5, last: 19, highMin: 585, lowMin: 570, volume: 3005 })
    expect(dayStats([])).toBeNull()
  })
})
