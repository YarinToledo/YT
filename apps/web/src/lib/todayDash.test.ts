import { describe, expect, it } from 'vitest'
import type { Trade } from './types'
import { barHeights, greetingKey, pnlWave, resultBars, ringShare, sparkPath, weekBars, weekOpened } from './todayDash'

const trade = (over: Partial<Trade>): Trade => ({
  id: Math.random().toString(36), symbol: 'X', company: null, direction: 'LONG', status: 'CLOSED', entry_price: 10, stop_loss: 9,
  take_profit: 12, quantity: 10, exit_price: 11, fees: 0, opened_at: '2026-12-14T15:00:00Z', closed_at: '2026-12-14T18:00:00Z',
  setup: null, notes: null, created_at: '2026-12-14T15:00:00Z', ...over,
})

describe('greetingKey: by the hour in Israel', () => {
  // 2026-12-17: Israel is UTC+2.
  const at = (hhmmUtc: string) => Date.parse(`2026-12-17T${hhmmUtc}:00Z`)
  it.each([
    ['03:00', 'Good morning'], // 05:00 Israel
    ['09:59', 'Good morning'], // 11:59
    ['10:00', 'Good afternoon'], // 12:00
    ['14:59', 'Good afternoon'], // 16:59
    ['15:00', 'Good evening'], // 17:00
    ['19:59', 'Good evening'], // 21:59
    ['20:00', 'Good night'], // 22:00
    ['02:59', 'Good night'], // 04:59
  ])('%s UTC → %s', (t, key) => expect(greetingKey(at(t))).toBe(key))
})

describe('pnlWave: cumulative realized P&L, one point a day', () => {
  const today = new Date('2026-12-17T12:00:00Z')
  it('is null with no closed trade, so no line is drawn from nothing', () => {
    expect(pnlWave([], 7, today)).toBeNull()
    expect(pnlWave([trade({ status: 'OPEN', exit_price: null, closed_at: null })], 7, today)).toBeNull()
  })
  it('adds each close on its day and carries it forward', () => {
    const w = pnlWave([
      trade({ closed_at: '2026-12-14T18:00:00Z', exit_price: 11 }), // +10
      trade({ closed_at: '2026-12-16T18:00:00Z', exit_price: 9.5 }), // −5
    ], 5, today)
    expect(w).toEqual([0, 10, 10, 5, 5]) // 13 … 17 December
  })
  it('leaves out a close older than the window from the shape but not from the level', () => {
    const w = pnlWave([trade({ closed_at: '2026-12-01T18:00:00Z', exit_price: 12 })], 3, today)
    expect(w).toEqual([20, 20, 20])
  })
})

describe('resultBars: the last closed trades, oldest first', () => {
  it('is null with no closed trade', () => expect(resultBars([], 8)).toBeNull())
  it('keeps the last n by close time, with their P&L', () => {
    const ts = [1, 2, 3, 4].map(d => trade({ closed_at: `2026-12-1${d}T18:00:00Z`, exit_price: 10 + d }))
    expect(resultBars(ts.reverse(), 3)).toEqual([20, 30, 40])
  })
  it('skips a closed trade without an exit price (its result is unknown)', () => {
    expect(resultBars([trade({ exit_price: null })], 3)).toBeNull()
  })
})

describe('weekBars: Monday to Friday of the current New York week', () => {
  it('sums each session day and marks the days still ahead', () => {
    const now = Date.parse('2026-12-16T20:00:00Z') // Wednesday in New York
    const bars = weekBars([
      trade({ closed_at: '2026-12-14T18:00:00Z', exit_price: 11 }), // Mon +10
      trade({ closed_at: '2026-12-14T19:00:00Z', exit_price: 10.5 }), // Mon +5
      trade({ closed_at: '2026-12-16T18:00:00Z', exit_price: 9 }), // Wed −10
    ], now)
    expect(bars.map(b => b.day)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'])
    expect(bars.map(b => b.pnl)).toEqual([15, 0, -10, 0, 0])
    expect(bars.map(b => b.ahead)).toEqual([false, false, false, true, true])
  })
  it('on a Sunday shows the week that starts the next day', () => {
    const bars = weekBars([], Date.parse('2026-12-20T15:00:00Z'))
    expect(bars[0].day).toBe('2026-12-21')
    expect(bars.every(b => b.ahead)).toBe(true)
  })
})

describe('weekOpened: trades opened on each session day, as the "Trades opened today" tile counts them (qa on #130)', () => {
  const now = Date.parse('2026-12-16T20:00:00Z') // Wednesday in New York
  it('counts by opened_at, open trades too; a trade opened Monday and closed Tuesday is Monday', () => {
    const n = weekOpened([
      trade({ opened_at: '2026-12-14T15:00:00Z', closed_at: '2026-12-15T18:00:00Z', exit_price: 11 }),
      trade({ opened_at: '2026-12-16T15:00:00Z', status: 'OPEN', closed_at: null, exit_price: null }),
    ], now)
    expect(n).toEqual([1, 0, 1, 0, 0])
  })
  it('leaves out long-term trades and cancelled ones, as tradesOpenedOn does', () => {
    expect(weekOpened([
      trade({ opened_at: '2026-12-15T15:00:00Z', investment_horizon: 'LONG_TERM' }),
      trade({ opened_at: '2026-12-15T15:00:00Z', status: 'CANCELLED' as never }),
    ], now)).toEqual([0, 0, 0, 0, 0])
  })
})

describe('ringShare', () => {
  it('is the used share of the cap, kept between 0 and 1', () => {
    expect(ringShare(50, 200)).toBe(0.25)
    expect(ringShare(300, 200)).toBe(1)
    expect(ringShare(-5, 200)).toBe(0)
  })
  it('is null when there is no cap to measure against', () => {
    expect(ringShare(10, 0)).toBeNull()
    expect(ringShare(10, NaN)).toBeNull()
  })
})

describe('sparkPath and barHeights: shapes for the tiles', () => {
  it('draws a line across the whole box, highest value at the top', () => {
    expect(sparkPath([0, 10, 5], 100, 20)).toBe('M0.0,20.0 L50.0,0.0 L100.0,10.0')
  })
  it('draws a flat line through the middle when every value is the same', () => {
    expect(sparkPath([3, 3], 100, 20)).toBe('M0.0,10.0 L100.0,10.0')
  })
  it('needs two points', () => expect(sparkPath([1], 100, 20)).toBeNull())
  it('scales bars by size, with a visible minimum, and keeps the sign apart', () => {
    expect(barHeights([10, -20, 0], 40)).toEqual([{ h: 20, up: true }, { h: 40, up: false }, { h: 3, up: true }])
  })
})
