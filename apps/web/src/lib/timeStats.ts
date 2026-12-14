/** When trades work: results by entry hour and weekday (New York time) and a daily P&L calendar.
 * Trading trades only (callers pass tradingTrades), closed with a known result. Hour and weekday come from the entry
 * time (`opened_at`), the calendar day from the exit (`closed_at`): the day the result was realized. */
import { realizedTrades, tradePnl, tradeStats, type TradeStats } from './calc'
import { etParts } from './marketClock'
import type { Trade } from './types'

export interface TimeGroup { key: number; stats: TradeStats }

const at = (iso: string | null) => (iso && Number.isFinite(Date.parse(iso)) ? etParts(Date.parse(iso)) : null)

function groupByKey(trades: Trade[], key: (t: Trade) => number | null): { groups: TimeGroup[]; untimed: number } {
  const m = new Map<number, Trade[]>()
  let untimed = 0
  for (const t of realizedTrades(trades)) {
    const k = key(t)
    if (k == null) { untimed++; continue }
    m.set(k, [...(m.get(k) ?? []), t])
  }
  return { groups: [...m.entries()].sort((a, b) => a[0] - b[0]).map(([k, ts]) => ({ key: k, stats: tradeStats(ts) })), untimed }
}

/** By New York hour of entry (9 = 09:00–10:00 NY). `untimed`: closed trades without an entry time. */
export const byEntryHour = (trades: Trade[]) => groupByKey(trades, t => { const p = at(t.opened_at); return p ? Math.floor(p.min / 60) : null })

/** By New York weekday of entry (1 = Monday … 5 = Friday). */
export const byEntryWeekday = (trades: Trade[]) => groupByKey(trades, t => at(t.opened_at)?.weekday ?? null)

/** '09:00–10:00' for hour 9. */
export const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00`

export interface CalDay { day: string; net: number; trades: number; wins: number; losses: number }

/** Realized P&L per New York day of exit. `undatedCount`: closed trades without an exit time. */
export function dailyPnl(trades: Trade[]): { days: Map<string, CalDay>; undated: number } {
  const days = new Map<string, CalDay>()
  let undated = 0
  for (const t of realizedTrades(trades)) {
    const p = at(t.closed_at)
    if (!p) { undated++; continue }
    const pnl = tradePnl(t) ?? 0
    const d = days.get(p.day) ?? { day: p.day, net: 0, trades: 0, wins: 0, losses: 0 }
    d.net += pnl; d.trades++
    if (pnl > 0) d.wins++; else if (pnl < 0) d.losses++
    days.set(p.day, d)
  }
  return { days, undated }
}

/** Months ('YYYY-MM') that have at least one day, newest first. */
export const calendarMonths = (days: Map<string, CalDay>) => [...new Set([...days.keys()].map(d => d.slice(0, 7)))].sort().reverse()

export interface MonthGrid {
  /** Monday–Friday rows; null pads days outside the month. Weekends are left out (no regular session). */
  weeks: (CalDay | null)[][]
  net: number
  trades: number
  greenDays: number
  redDays: number
  /** Trades closed on a Saturday or Sunday (NY): in the totals, not in the grid. */
  weekendTrades: number
}

/** A Monday–Friday grid of one month. Days without trades are present with zero trades. The totals count every day of
 * the month, a weekend exit included (a time entered by hand can land there). */
export function monthGrid(month: string, days: Map<string, CalDay>): MonthGrid {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const weeks: (CalDay | null)[][] = []
  let week: (CalDay | null)[] | null = null
  let net = 0, trades = 0, greenDays = 0, redDays = 0, weekendTrades = 0
  for (let d = 1; d <= last; d++) {
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
    const day = `${month}-${String(d).padStart(2, '0')}`
    const c = days.get(day) ?? { day, net: 0, trades: 0, wins: 0, losses: 0 }
    net += c.net; trades += c.trades
    if (c.trades && c.net > 0) greenDays++; else if (c.trades && c.net < 0) redDays++
    if (wd === 0 || wd === 6) { weekendTrades += c.trades; continue }
    if (!week || wd === 1) { week = Array(5).fill(null); weeks.push(week) }
    week[wd - 1] = c
  }
  return { weeks, net, trades, greenDays, redDays, weekendTrades }
}
