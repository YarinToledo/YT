import { describe, expect, it } from 'vitest'
import { LT_CRITERIA_V2 } from './ltCriteria'
import { barCloses, lotsFromTrades, marketDrop, periodReturns, toCloses, trackVsBenchmarks, tradeDay, trimCheck } from './ltTrack'
import type { Trade } from './types'

const trade = (id: string, symbol: string, quantity: number, entry: number, opened: string, patch: Partial<Trade> = {}): Trade => ({
  id, symbol, company: null, direction: 'LONG', status: 'OPEN', entry_price: entry, stop_loss: 0, take_profit: null, quantity, exit_price: null,
  fees: 0, opened_at: opened, closed_at: null, setup: null, notes: null, created_at: opened, investment_horizon: 'LONG_TERM', ...patch,
})
const closes = {
  QQQ: { '2026-01-05': 500, '2026-01-06': 510, '2026-01-07': 520, '2026-01-08': 515 },
  SPY: { '2026-01-05': 400, '2026-01-06': 404, '2026-01-07': 408, '2026-01-08': 410 },
  AAPL: { '2026-01-05': 101, '2026-01-06': 105, '2026-01-07': 110, '2026-01-08': 112 },
  MSFT: { '2026-01-05': 198, '2026-01-06': 200, '2026-01-07': 210, '2026-01-08': 220 },
}

describe('tracking against QQQ and SPY', () => {
  it('buy and sale vs fixed closes', () => {
    const trades = [
      trade('a', 'AAPL', 10, 100, '2026-01-05', { status: 'CLOSED', exit_price: 110, closed_at: '2026-01-07T19:30:00Z' }),
      trade('m', 'MSFT', 5, 200, '2026-01-06T15:00:00Z'),
      trade('s', 'TSLA', 1, 300, '2026-01-05', { investment_horizon: 'SHORT_TERM' }),   // not long term: ignored
    ]
    const r = trackVsBenchmarks(trades, closes, { today: '2026-01-08' })
    expect(r.points.map(p => p.day)).toEqual(['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08'])
    expect(r.points.map(p => p.invested)).toEqual([1000, 2000, 2000, 2000])
    expect(r.points.map(p => p.value)).toEqual([1010, 2050, 2150, 2200])
    expect(r.points.map(p => p.pct)).toEqual([1, 2.5, 7.5, 10].map(x => expect.closeTo(x, 9)))
    // Shadow QQQ: lot a buys 2 units at 500 and sells them at 520; lot m buys 1000/510 units.
    const u = 1000 / 510
    expect(r.points.map(p => p.bench.QQQ.value)).toEqual([1000, 1020 + u * 510, 1040 + u * 520, 1040 + u * 515].map(x => expect.closeTo(x, 9)))
    expect(r.points[3].bench.QQQ.pct).toBeCloseTo(((1040 + u * 515) / 2000 - 1) * 100, 9)
    // Shadow SPY: 2.5 units at 400 sold at 408; 1000/404 units.
    expect(r.points[3].bench.SPY.value).toBeCloseTo(2.5 * 408 + 1000 / 404 * 410, 9)
    expect(r.missing).toEqual([])
    expect(r.coveragePct).toBe(100)
  })

  it('missing close listed', () => {
    const trades = [
      trade('a', 'AAPL', 10, 100, '2026-01-05'),
      trade('x', 'NOPX', 3, 50, '2026-01-06'),                      // no closes at all
      trade('n', 'MSFT', 1, 200, ''),                               // no open day
      trade('c', 'MSFT', 1, 200, '2026-01-06', { status: 'CLOSED', exit_price: 210, closed_at: null }),
    ]
    const r = trackVsBenchmarks(trades, closes, { today: '2026-01-08' })
    expect(r.missing.map(m => [m.id, m.reason])).toEqual([['n', 'no_open_day'], ['c', 'no_close_day'], ['x', 'no_close']])
    expect(r.lots.map(l => l.id)).toEqual(['a'])
    expect(r.coveragePct).toBeCloseTo(1000 / (1000 + 150 + 200 + 200) * 100, 9)
    expect(r.points[0]).toMatchObject({ day: '2026-01-05', invested: 1000, value: 1010 })
  })

  it('uses the next session close for a weekend open and the close for a missing exit price', () => {
    const c = { ...closes, QQQ: { '2026-01-02': 490, ...closes.QQQ }, SPY: { '2026-01-02': 395, ...closes.SPY } }
    const trades = [trade('w', 'AAPL', 10, 100, '2026-01-03', { status: 'CLOSED', closed_at: '2026-01-07', exit_price: null })]
    const r = trackVsBenchmarks(trades, c, { today: '2026-01-06' })
    expect(r.points.map(p => p.day)).toEqual(['2026-01-05', '2026-01-06'])  // Saturday open → Monday close; stops at today
    expect(r.points[0].bench.QQQ.value).toBe(1000)
    expect(lotsFromTrades(trades).lots[0]).toMatchObject({ openDay: '2026-01-03', closeDay: '2026-01-07', proceeds: null })
    const full = trackVsBenchmarks(trades, c, { today: '2026-01-08' })
    expect(full.points[full.points.length - 1].value).toBe(1100)                            // 10 × the 2026-01-07 close
  })

  it('lists a lot older than the loaded bars instead of buying the benchmarks long after it (§3.12)', () => {
    // Bars only from 2025-12-01 (about one year of daily_scan); the lot was bought on 2024-06-03 at 190.
    const c = {
      QQQ: { '2025-12-01': 600, '2026-11-27': 660 },
      SPY: { '2025-12-01': 680, '2026-11-27': 700 },
      AAPL: { '2025-12-01': 280, '2026-11-27': 300 },
    }
    const r = trackVsBenchmarks([trade('a', 'AAPL', 10, 190, '2024-06-03')], c, { today: '2026-11-30' })
    expect(r.missing).toEqual([{ id: 'a', s: 'AAPL', reason: 'no_benchmark_close', day: '2024-06-03', benchmark: 'QQQ' }])
    expect(r.lots).toEqual([])
    expect(r.points).toEqual([])
    expect(r.coveragePct).toBe(0)
  })

  it('takes a close up to the next session after the trade day, one more where the calendar lists no holidays (A)', () => {
    const at = (days: string[]) => ({ QQQ: Object.fromEntries(days.map(d => [d, 500])), SPY: Object.fromEntries(days.map(d => [d, 400])),
      AAPL: Object.fromEntries(days.map(d => [d, 100])) })
    const reasons = (opened: string, days: string[], today: string) =>
      trackVsBenchmarks([trade('a', 'AAPL', 1, 100, opened)], at(days), { today }).missing.map(m => m.reason)
    // Saturday 2026-01-17; Monday 2026-01-19 is a listed holiday, so Tuesday is the next session and Wednesday is too late.
    expect(reasons('2026-01-17', ['2026-01-20', '2026-01-21'], '2026-01-21')).toEqual([])
    expect(reasons('2026-01-17', ['2026-01-21'], '2026-01-21')).toEqual(['no_benchmark_close'])
    // Friday 2026-01-16 with its bar missing: Tuesday's close (the next session) stands in for it.
    expect(reasons('2026-01-16', ['2026-01-20'], '2026-01-20')).toEqual([])
    // 2025 is not in the holiday list: Saturday 2025-01-18 still takes Tuesday 2025-01-21 (Monday was a holiday), not Wednesday's.
    expect(reasons('2025-01-18', ['2025-01-21'], '2025-01-21')).toEqual([])
    expect(reasons('2025-01-18', ['2025-01-22'], '2025-01-22')).toEqual(['no_benchmark_close'])
  })

  it('does not sell the shadow units at a close far from the sale day', () => {
    // Closes run to 2026-01-08; the lot was sold on 2026-03-02, so the last benchmark close is weeks before the sale.
    const sold = trade('a', 'AAPL', 10, 100, '2026-01-05', { status: 'CLOSED', exit_price: 130, closed_at: '2026-03-02T20:00:00Z' })
    const r = trackVsBenchmarks([sold], closes, { today: '2026-03-02' })
    expect(r.missing).toEqual([{ id: 'a', s: 'AAPL', reason: 'no_benchmark_close', day: '2026-03-02', benchmark: 'QQQ' }])
    // Sold today before today's close is in: the previous session's close stands in for it (A).
    const today = trade('t', 'AAPL', 10, 100, '2026-01-05', { status: 'CLOSED', exit_price: 115, closed_at: '2026-01-09T15:00:00Z' })
    const t = trackVsBenchmarks([today], closes, { today: '2026-01-09' })
    expect(t.missing).toEqual([])
    expect(t.points[t.points.length - 1].bench.QQQ.value).toBeCloseTo(2 * 515, 9)
    // No exit price and no close of the symbol near the sale day: listed, not valued at a stale close.
    const noExit = trade('n', 'AAPL', 10, 100, '2026-01-05', { status: 'CLOSED', exit_price: null, closed_at: '2026-03-02T20:00:00Z' })
    expect(trackVsBenchmarks([noExit], closes, { today: '2026-03-02' }).missing.map(m => [m.reason, m.day])).toEqual([['no_exit', '2026-03-02']])
  })

  it('reads timestamps as ET days and converts rows and bars', () => {
    expect(tradeDay('2026-01-06T03:00:00Z')).toBe('2026-01-05')                // 22:00 ET the evening before
    expect(tradeDay('2026-01-06')).toBe('2026-01-06')
    expect(tradeDay('2026-02-30')).toBeNull()                                   // not a real date
    expect(tradeDay('nonsense')).toBeNull()
    expect(tradeDay('0026-06-01T14:00:00Z')).toBeNull()                         // a two-digit year typed in the form
    expect(tradeDay('2026-02-30T14:00:00Z')).toBeNull()                         // Date.parse would roll it into March
    expect(toCloses([{ symbol: 'QQQ', day: '2026-01-05', close: 500 }, { symbol: 'QQQ', day: 'bad', close: 1 }])).toEqual({ QQQ: { '2026-01-05': 500 } })
    expect(barCloses([['2026-01-05', 1, 2, 0.5, 1.5, 100], { date: '2026-01-06', close: 1.7 }, ['x', 1, 1, 1, 1, 1]])).toEqual({ '2026-01-05': 1.5, '2026-01-06': 1.7 })
  })
})

describe('review: calendar-year returns, market-drop steps, trim condition', () => {
  it('yearly returns from fixed closes', () => {
    const c = {
      QQQ: { '2025-12-30': 500, '2025-12-31': 510, '2026-01-02': 520, '2026-12-31': 650 },
      SPY: { '2025-12-30': 400, '2025-12-31': 404, '2026-01-02': 400, '2026-12-31': 440 },
      AAPL: { '2025-12-30': 100, '2025-12-31': 105, '2026-01-02': 110, '2026-12-31': 126 },
      MSFT: { '2026-01-02': 200, '2026-12-31': 240 },
    }
    const trades = [trade('a', 'AAPL', 10, 100, '2025-12-30'), trade('m', 'MSFT', 5, 200, '2026-01-02')]
    const r = trackVsBenchmarks(trades, c, { today: '2026-12-31' })
    expect(r.missing).toEqual([])
    const y = periodReturns(r.points, 'year')
    expect(y.map(x => [x.period, x.from, x.to, x.partial])).toEqual([['2025', '2025-12-30', '2025-12-31', true], ['2026', '2025-12-31', '2026-12-31', true]])
    // 2025: AAPL 100 → 105. 2026: both lots +20% on their own base, so the money added on 2 Jan is not counted as gain.
    expect(y[0].pct).toBeCloseTo(5, 9)
    expect(y[1].pct).toBeCloseTo(20, 9)
    // Shadow QQQ: 2 units 500 → 510 (+2%); 2026: 2 × 650 + (1000 / 520) × 650 on 1020 + 1000.
    expect(y[0].bench.QQQ).toBeCloseTo(2, 9)
    expect(y[1].bench.QQQ).toBeCloseTo(((2 * 650 + 1000 / 520 * 650) / 2020 - 1) * 100, 9)
    expect(y[0].bench.SPY).toBeCloseTo(1, 9)
    expect(periodReturns(r.points, 'month').map(x => x.period)).toEqual(['2025-12', '2026-01', '2026-12'])
    expect(periodReturns(r.points, 'day')).toHaveLength(4)
    expect(periodReturns([])).toEqual([])
  })

  it('drop steps at −23%: 2 at 10%, 1 at 15%', () => {
    const a = LT_CRITERIA_V2.review.addOnDrop
    const c = { QQQ: { '2026-01-05': 500, '2026-03-02': 600, '2026-06-01': 520, '2026-11-30': 462 } }
    const d = marketDrop(c, a, '2026-11-30')!
    expect([d.high, d.highDay, d.last, d.lastDay]).toEqual([600, '2026-03-02', 462, '2026-11-30'])
    expect(d.dropPct).toBeCloseTo(23, 9)
    expect([d.stepsAtMin, d.stepsAtMax, d.src]).toEqual([2, 1, 'invest-workshop-2@1:54:15–1:54:34'])
    // Exactly −20% is two steps at 10%, not one (rounding); closes after `today` are ignored.
    expect(marketDrop({ QQQ: { '2026-01-05': 500, '2026-02-02': 400 } }, a)!.stepsAtMin).toBe(2)
    expect(marketDrop(c, a, '2026-03-02')).toMatchObject({ dropPct: 0, stepsAtMin: 0, stepsAtMax: 0 })
    expect(marketDrop({}, a)).toBeNull()
  })

  it('trim condition: gain plus P/E vs 30, no number taught for the gain', () => {
    const t = LT_CRITERIA_V2.review.trim
    expect(trimCheck({ s: 'NVDA', cost: 1000, value: 3000, pe: 56.26 }, t)).toMatchObject({ gainPct: 200, peOver: true, gainMet: null, gainRule: 'no_number_taught', both: null })
    expect(trimCheck({ s: 'GOOGL', cost: 1000, value: 2000, pe: 23 }, t)).toMatchObject({ peOver: false, both: false })
    expect(trimCheck({ s: 'X', cost: 1000, value: 900, pe: 80 }, t)).toMatchObject({ gainMet: false, both: false })
    expect(trimCheck({ s: 'Y', cost: 1000, value: null, pe: null }, t)).toMatchObject({ gainPct: null, peOver: null, both: null })
    expect(trimCheck({ s: 'NVDA', cost: 1000, value: 3000, pe: 56.26 }, { ...t, minGainPct: 100 })).toMatchObject({ gainMet: true, gainRule: 'min_gain', both: true })
    expect(trimCheck({ s: 'NVDA', cost: 1000, value: 3000, pe: 56.26 }, { ...t, mode: 'off' })).toBeNull()
  })
})
