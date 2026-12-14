import { describe, expect, it } from 'vitest'
import { byEntryHour, byEntryWeekday, calendarMonths, dailyPnl, hourLabel, monthGrid } from './timeStats'
import type { Trade } from './types'

const base: Trade = {
  id: '', symbol: 'ABC', company: null, direction: 'LONG', status: 'CLOSED', entry_price: 100, stop_loss: 99, take_profit: null,
  quantity: 10, exit_price: 102, fees: 0, opened_at: null, closed_at: null, setup: null, notes: null, created_at: '2026-12-01T00:00:00Z',
}
// 2026-12-01 is a Tuesday; NY is UTC−5 in December.
const tr = (id: string, opened: string | null, closed: string | null, exit = 102, extra: Partial<Trade> = {}): Trade =>
  ({ ...base, id, opened_at: opened, closed_at: closed, exit_price: exit, ...extra })

describe('results by entry time (New York)', () => {
  const trades = [
    tr('a', '2026-12-01T14:35:00Z', '2026-12-01T15:10:00Z', 102),  // 09:35 NY Tue, +20
    tr('b', '2026-12-01T14:50:00Z', '2026-12-01T16:00:00Z', 99),   // 09:50 NY Tue, −10
    tr('c', '2026-12-04T16:05:00Z', '2026-12-04T17:00:00Z', 103),  // 11:05 NY Fri, +30
    tr('d', null, '2026-12-04T17:00:00Z', 101),                    // no entry time
    tr('e', '2026-12-04T16:05:00Z', null, 101, { status: 'OPEN', exit_price: null }), // open: left out
  ]

  it('groups closed trades by NY entry hour, in time order', () => {
    const { groups, untimed } = byEntryHour(trades)
    expect(groups.map(g => [g.key, g.stats.closed, g.stats.net])).toEqual([[9, 2, 10], [11, 1, 30]])
    expect(untimed).toBe(1)
  })

  it('groups by NY weekday of entry', () => {
    const { groups } = byEntryWeekday(trades)
    expect(groups.map(g => [g.key, g.stats.closed])).toEqual([[2, 2], [5, 1]])
  })

  it('uses the NY date, not UTC: 20:30 NY Monday is Tuesday in UTC', () => {
    const { groups } = byEntryWeekday([tr('x', '2026-12-01T01:30:00Z', '2026-12-01T02:00:00Z')])
    expect(groups[0].key).toBe(1)
  })

  it('labels hours', () => {
    expect(hourLabel(9)).toBe('09:00–10:00')
    expect(hourLabel(23)).toBe('23:00–00:00')
  })
})

describe('daily P&L calendar', () => {
  const trades = [
    tr('a', '2026-12-01T14:35:00Z', '2026-12-01T15:10:00Z', 102),
    tr('b', '2026-12-01T14:50:00Z', '2026-12-01T16:00:00Z', 99),
    tr('c', '2026-12-03T14:50:00Z', '2026-12-03T16:00:00Z', 98),
    tr('d', '2026-11-30T14:50:00Z', '2026-11-30T16:00:00Z', 101),
    tr('m', '2026-12-02T14:50:00Z', '2026-12-02T16:00:00Z', null as unknown as number), // missing exit: left out
    tr('u', '2026-12-02T14:50:00Z', null, 101),                                          // no exit time
  ]

  it('sums by NY exit day', () => {
    const { days, undated } = dailyPnl(trades)
    expect(days.get('2026-12-01')).toEqual({ day: '2026-12-01', net: 10, trades: 2, wins: 1, losses: 1 })
    expect(days.get('2026-12-03')!.net).toBe(-20)
    expect(days.has('2026-12-02')).toBe(false)
    expect(undated).toBe(1)
    expect(calendarMonths(days)).toEqual(['2026-12', '2026-11'])
  })

  it('lays a month out Monday to Friday', () => {
    const g = monthGrid('2026-12', dailyPnl(trades).days)
    // December 2026 starts on a Tuesday and ends on a Thursday: 5 rows.
    expect(g.weeks).toHaveLength(5)
    expect(g.weeks[0][0]).toBeNull()
    expect(g.weeks[0][1]!.day).toBe('2026-12-01')
    expect(g.weeks[4].map(c => c?.day ?? null)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null])
    expect(g.weeks.flat().filter(Boolean)).toHaveLength(23)
    expect([g.net, g.trades, g.greenDays, g.redDays, g.weekendTrades]).toEqual([-10, 3, 1, 1, 0])
  })

  it('counts a weekend exit in the month totals, outside the grid', () => {
    const sat = tr('s', '2026-12-05T15:00:00Z', '2026-12-05T16:00:00Z', 105) // Saturday in NY, +50
    const g = monthGrid('2026-12', dailyPnl([sat]).days)
    expect([g.net, g.trades, g.greenDays, g.weekendTrades]).toEqual([50, 1, 1, 1])
    expect(g.weeks.flat().some(c => c?.trades)).toBe(false)
  })
})
