/** The numbers and shapes of the /today dashboard (redesign C1). Pure: everything comes from the journal's own trades;
 * where there is nothing to draw the answer is null, never a made-up line. */
import { realizedTrades, tradePnl } from './calc'
import { etDay, etParts, ISRAEL_ZONE, zoneParts } from './marketClock'
import { realizedOnEtDay } from './mini'
import { tradesOpenedOn } from './sessionData'
import type { Trade } from './types'

export const GREETINGS = ['Good morning', 'Good afternoon', 'Good evening', 'Good night'] as const
export type GreetingKey = typeof GREETINGS[number]

/** The greeting for the hour in Israel: 05–11 morning, 12–16 afternoon, 17–21 evening, otherwise night. */
export function greetingKey(now: number): GreetingKey {
  const h = Math.floor(zoneParts(now, ISRAEL_ZONE).min / 60)
  if (h >= 5 && h < 12) return 'Good morning'
  if (h >= 12 && h < 17) return 'Good afternoon'
  if (h >= 17 && h < 22) return 'Good evening'
  return 'Good night'
}

const DAY = 86_400_000
/** 'YYYY-MM-DD' shifted by whole days (calendar arithmetic, no time zone). */
function shiftDay(day: string, by: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + by * DAY).toISOString().slice(0, 10)
}

/** Closed trades with a known result: the New York day they closed on, and their P&L. */
function closes(trades: Trade[]): { day: string; at: number; pnl: number }[] {
  return realizedTrades(trades)
    .map(t => ({ at: t.closed_at ? Date.parse(t.closed_at) : NaN, pnl: tradePnl(t) }))
    .filter((c): c is { at: number; pnl: number } => Number.isFinite(c.at) && c.pnl != null)
    .map(c => ({ ...c, day: etDay(c.at) }))
}

/** Cumulative realized P&L at the end of each of the last `days` New York days, ending today. Null with no close. */
export function pnlWave(trades: Trade[], days: number, today: Date | number): number[] | null {
  const all = closes(trades)
  if (all.length === 0) return null
  const end = etDay(today)
  const out: number[] = []
  for (let i = days - 1; i >= 0; i--) {
    const day = shiftDay(end, -i)
    out.push(all.filter(c => c.day <= day).reduce((s, c) => s + c.pnl, 0))
  }
  return out
}

/** The P&L of the last `n` closed trades, oldest first. Null with no close. */
export function resultBars(trades: Trade[], n: number): number[] | null {
  const all = closes(trades).sort((a, b) => a.at - b.at)
  return all.length === 0 ? null : all.slice(-n).map(c => c.pnl)
}

export interface WeekBar { day: string; pnl: number; n: number; ahead: boolean }

/** Monday to Friday of the New York week of `now` (on a Sunday, the week that starts the next day): each day's realized
 * P&L, and whether the day is still ahead. */
export function weekBars(trades: Trade[], now: number): WeekBar[] {
  const p = etParts(now)
  const monday = p.weekday === 0 ? shiftDay(p.day, 1) : shiftDay(p.day, 1 - p.weekday)
  return [0, 1, 2, 3, 4].map(i => {
    const day = shiftDay(monday, i)
    const r = realizedOnEtDay(trades, day)
    return { day, pnl: r.pnl, n: r.n, ahead: day > p.day }
  })
}

/** Trades opened on each session day of the week of `now`, Monday first: the same count as the "Trades opened today"
 * tile (tradesOpenedOn: by opened_at, open trades too, no long-term trades), so the bars and the number agree. */
export function weekOpened(trades: Trade[], now: number): number[] {
  return weekBars([], now).map(b => tradesOpenedOn(trades, b.day).n)
}

/** The used share of a cap, between 0 and 1; null without a cap. */
export function ringShare(used: number, cap: number): number | null {
  if (!Number.isFinite(cap) || cap <= 0 || !Number.isFinite(used)) return null
  return Math.min(1, Math.max(0, used / cap))
}

/** An SVG path across a w × h box, the highest value at the top; a flat line through the middle when all are equal. */
export function sparkPath(values: readonly number[], w: number, h: number): string | null {
  if (values.length < 2) return null
  const min = Math.min(...values), max = Math.max(...values)
  const step = w / (values.length - 1)
  return values.map((v, i) => {
    const y = max === min ? h / 2 : h - ((v - min) / (max - min)) * h
    return `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
}

/** Bar heights scaled to the largest size, at least 3 so a zero still shows; `up` keeps the sign. */
export function barHeights(values: readonly number[], h: number): { h: number; up: boolean }[] {
  const top = Math.max(0, ...values.map(Math.abs))
  return values.map(v => ({ h: top === 0 ? 3 : Math.max(3, Math.round((Math.abs(v) / top) * h)), up: v >= 0 }))
}
