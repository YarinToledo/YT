// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Intraday bar helpers for the day plan: parsing `session_bars` rows, 15/30-minute candles, delay, SMA and paced
 * volume. Pure (synced to Deno): imports only synced modules and `type {Bar}`; callers pass every time.
 * Bar times are ET bar starts 'HH:MM'. A bar is "completed" once the worker moved it from `m5_live` to `m5`. */
import type { Bar } from './indicators.ts'
import { etInstant, minToTime, timeToMin } from './marketClock.ts'

/** [time or day, open, high, low, close, volume] as the worker sends it. */
export type RawBar = [string, number, number, number, number, number]
export interface MinuteBar { time: string; min: number; open: number; high: number; low: number; close: number; volume: number }

export const OPEN_MIN = 570          // 09:30 ET
export const FULL_SESSION_MIN = 390

const TIME = /^\d{2}:\d{2}$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

function okOhlc(o: number, h: number, l: number, c: number, v: number): boolean {
  return o > 0 && h > 0 && l > 0 && c > 0 && v >= 0 && h >= l && h >= Math.max(o, c) - 1e-9 && l <= Math.min(o, c) + 1e-9
}

/** One raw intraday bar, or null when malformed (bad time, non-finite or inconsistent prices). */
export function toMinuteBar(raw: unknown): MinuteBar | null {
  if (!Array.isArray(raw) || raw.length < 6) return null
  const [t, o, h, l, c, v] = raw as unknown[]
  if (typeof t !== 'string' || !TIME.test(t) || !num(o) || !num(h) || !num(l) || !num(c) || !num(v)) return null
  if (!okOhlc(o, h, l, c, v)) return null
  const min = Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
  if (min > 1439) return null
  return { time: t, min, open: o, high: h, low: l, close: c, volume: v }
}

/** One raw daily bar ['YYYY-MM-DD', o, h, l, c, v], or null when malformed. */
export function toDailyBar(raw: unknown): Bar | null {
  if (!Array.isArray(raw) || raw.length < 6) return null
  const [d, o, h, l, c, v] = raw as unknown[]
  if (typeof d !== 'string' || !DAY.test(d) || !num(o) || !num(h) || !num(l) || !num(c) || !num(v)) return null
  if (!okOhlc(o, h, l, c, v)) return null
  return { date: d, open: o, high: h, low: l, close: c, volume: v }
}

/** Valid bars sorted by time; a repeated time keeps the later copy. */
export function toMinuteBars(raw: unknown): MinuteBar[] {
  if (!Array.isArray(raw)) return []
  const by = new Map<number, MinuteBar>()
  for (const r of raw) { const b = toMinuteBar(r); if (b) by.set(b.min, b) }
  return [...by.values()].sort((a, b) => a.min - b.min)
}

export function toDailyBars(raw: unknown): Bar[] {
  if (!Array.isArray(raw)) return []
  const by = new Map<string, Bar>()
  for (const r of raw) { const b = toDailyBar(r); if (b) by.set(b.date, b) }
  return [...by.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

/** A parsed `session_bars` row (§2). Regular-session bars only (from 09:30 ET). */
export interface SessionRow {
  v: 1
  symbol: string
  day: string
  fetchedAt: string | null
  asOf: string | null            // end of the last completed 5m bar, 'HH:MM' ET
  lagS: number | null
  delayed: boolean
  name: string | null
  stockType: string | null
  sources: string[]
  prevClose: number | null
  prevCloseSrc: 'daily' | 'm5' | null
  daily: Bar[]                   // completed sessions before `day` (a bar dated `day` is dropped)
  prevFirst5: Bar[]              // first 5-minute bar of previous sessions, dated
  m5: MinuteBar[]
  m5Live: MinuteBar | null
  m1: MinuteBar[]
  m1Live: MinuteBar | null
}

/** Parse a `session_bars` payload. Bad bars are dropped; null when the payload is not an object. The worker's as_of,
 * lag_s and delayed are used when valid, otherwise derived from the bars and fetched_at. */
export function parseSessionRow(symbol: string, day: string, payload: unknown): SessionRow | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !DAY.test(day)) return null
  const p = payload as Record<string, unknown>
  const inSession = (b: MinuteBar) => b.min >= OPEN_MIN
  const m5 = toMinuteBars(p.m5).filter(inSession)
  const m1 = toMinuteBars(p.m1).filter(inSession)
  const live5 = toMinuteBar(p.m5_live), live1 = toMinuteBar(p.m1_live)
  const fetchedAt = typeof p.fetched_at === 'string' && Number.isFinite(Date.parse(p.fetched_at)) ? p.fetched_at : null
  const asOf = typeof p.as_of === 'string' && TIME.test(p.as_of) ? p.as_of : asOfTime(m5, 5)
  const lagS = num(p.lag_s) && p.lag_s >= 0 ? p.lag_s : fetchedAt && asOf ? lagSeconds(fetchedAt, day, asOf) : null
  const src = p.prev_close_src === 'daily' || p.prev_close_src === 'm5' ? p.prev_close_src : null
  return {
    v: 1, symbol, day, fetchedAt, asOf, lagS,
    delayed: typeof p.delayed === 'boolean' ? p.delayed : isDelayed(lagS),
    name: typeof p.name === 'string' && p.name ? p.name : null,
    stockType: typeof p.stock_type === 'string' && p.stock_type ? p.stock_type : null,
    sources: Array.isArray(p.sources) ? p.sources.filter((s): s is string => typeof s === 'string') : [],
    prevClose: num(p.prev_close) && p.prev_close > 0 ? p.prev_close : null,
    prevCloseSrc: src,
    daily: toDailyBars(p.daily).filter(b => b.date < day),
    prevFirst5: toDailyBars(p.prev_first5).filter(b => b.date < day),
    m5,
    m5Live: live5 && inSession(live5) && !(m5.length && live5.min <= m5[m5.length - 1].min) ? live5 : null,
    m1,
    m1Live: live1 && inSession(live1) && !(m1.length && live1.min <= m1[m1.length - 1].min) ? live1 : null,
  }
}

/** End of the newest completed bar ('10:05' after the 10:00 bar), or null with no bars. */
export function asOfTime(bars: MinuteBar[], barMin = 5): string | null {
  if (bars.length === 0) return null
  return minToTime(Math.min(1439, bars[bars.length - 1].min + barMin))
}

/** Seconds between the fetch and the end of the newest completed bar (§3: lag_s = fetched_at − asOf). */
export function lagSeconds(fetchedAt: string | number | Date, day: string, asOf: string): number | null {
  const at = typeof fetchedAt === 'string' ? Date.parse(fetchedAt) : typeof fetchedAt === 'number' ? fetchedAt : fetchedAt.getTime()
  if (!Number.isFinite(at)) return null
  try { return Math.round((at - etInstant(day, asOf)) / 1000) } catch { return null }
}

/** The data is "delayed" when the lag exceeds one bar plus a 2-minute margin (probe: API bars ~15 min late; the
 * margin is A). 915 s → true, 150 s → false for 5-minute bars. */
export function isDelayed(lagS: number | null, barSec = 300, marginSec = 120): boolean {
  return lagS != null && lagS > barSec + marginSec
}

/** Combine completed `barMin` bars into `minutes` candles anchored at the open: group = floor((min − 09:30)/minutes).
 * A group counts only when complete: all its bars are present, or (A: IBKR leaves out bars with no trades) a later
 * completed bar exists. Partial groups at the end are dropped. */
export function groupBars(bars: MinuteBar[], minutes: number, barMin = 5, openMin = OPEN_MIN): MinuteBar[] {
  if (!(minutes > 0) || !(barMin > 0) || minutes % barMin !== 0) return []
  const per = minutes / barMin
  const groups = new Map<number, MinuteBar[]>()
  let lastMin = -1
  for (const b of bars) {
    if (b.min < openMin) continue
    const g = Math.floor((b.min - openMin) / minutes)
    const xs = groups.get(g); if (xs) xs.push(b); else groups.set(g, [b])
    lastMin = Math.max(lastMin, b.min)
  }
  const out: MinuteBar[] = []
  for (const [g, xs] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    const start = openMin + g * minutes
    if (xs.length < per && !(lastMin >= start + minutes)) continue
    xs.sort((a, b) => a.min - b.min)
    out.push({
      time: minToTime(start), min: start, open: xs[0].open, high: Math.max(...xs.map(x => x.high)),
      low: Math.min(...xs.map(x => x.low)), close: xs[xs.length - 1].close, volume: xs.reduce((s, x) => s + x.volume, 0),
    })
  }
  return out
}

/** 30-minute candles from 5-minute bars (Day After, Bollinger option 1, Reversal). */
export const bars30 = (m5: MinuteBar[]) => groupBars(m5, 30, 5)
/** 15-minute candles from 5-minute bars (IPO day 2, lesson3@0:10:53). */
export const bars15 = (m5: MinuteBar[]) => groupBars(m5, 15, 5)

/** Simple moving average; null until n values exist. Local copy because indicators.ts is a type stub in Deno. */
export function smaSeries(values: number[], n: number): (number | null)[] {
  const out: (number | null)[] = []
  let sum = 0
  for (let i = 0; i < values.length; i++) {
    sum += values[i]
    if (i >= n) sum -= values[i - n]
    out.push(n > 0 && i >= n - 1 ? sum / n : null)
  }
  return out
}
export function smaLast(values: number[], n: number): number | null {
  if (!(n > 0) || values.length < n) return null
  return values.slice(-n).reduce((a, b) => a + b, 0) / n
}

/** Share of a normal day's volume expected `m` minutes after the open: linear through (0,0) (30,.20) (60,.30)
 * (120,.40) (390,1). scr@01:05-01:20 (1×/1.5×/2× of a 5× day by 30 min / 1 h / 2 h); lesson3@0:34:36-0:34:49 agrees;
 * the 120→390 segment is A. On half days minutes are scaled by 390/sessionMin. */
const CURVE: readonly [number, number][] = [[0, 0], [30, 0.2], [60, 0.3], [120, 0.4], [390, 1]]
export function expectedFraction(m: number, sessionMin = FULL_SESSION_MIN): number {
  const mm = Math.min(FULL_SESSION_MIN, Math.max(0, (m * FULL_SESSION_MIN) / (sessionMin > 0 ? sessionMin : FULL_SESSION_MIN)))
  for (let i = 1; i < CURVE.length; i++) {
    const [x1, y1] = CURVE[i], [x0, y0] = CURVE[i - 1]
    if (mm <= x1) return y0 + ((mm - x0) * (y1 - y0)) / (x1 - x0)
  }
  return 1
}

/** Mean daily volume of the `n` sessions before `day` ("3 months" = 63, day-after@01:06-01:18; lesson3@0:33:28 "1–3
 * months"). Null with fewer than min(n, 10) sessions (as avgVolBefore, strategyScan.ts:40). */
export function avgDailyVolume(daily: Bar[], day: string, n = 63): number | null {
  const xs = daily.filter(b => b.date < day).slice(-n).map(b => b.volume)
  return xs.length >= Math.min(n, 10) ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

/** Volume of completed bars starting before `untilMin` (all bars when omitted). */
export function cumVolume(bars: MinuteBar[], untilMin?: number): number {
  return bars.reduce((s, b) => (untilMin == null || b.min < untilMin ? s + b.volume : s), 0)
}

/** Paced relative volume: cumulative volume ÷ (average daily volume × expected share at `minutes` after the open);
 * minutes are counted to asOf, not wall time, and at least 5. 1× the average after 30 minutes paces 5×. */
export function pacedVolume(cumVol: number, avgVol: number | null, minutes: number, sessionMin = FULL_SESSION_MIN): number | null {
  if (avgVol == null || !(avgVol > 0) || !(cumVol >= 0)) return null
  const f = expectedFraction(Math.max(minutes, 5), sessionMin)
  return f > 0 ? cumVol / (avgVol * f) : null
}

export interface SessionPace { cumVol: number; minutes: number; avg: number | null; paced: number | null }
/** Paced volume of a session from its completed 5m bars and the daily history (avg63). */
export function sessionPace(m5: MinuteBar[], daily: Bar[], day: string, sessionMin = FULL_SESSION_MIN, barMin = 5, avgN = 63): SessionPace {
  const cumVol = cumVolume(m5)
  const minutes = m5.length ? m5[m5.length - 1].min + barMin - OPEN_MIN : 0
  const avg = avgDailyVolume(daily, day, avgN)
  return { cumVol, minutes, avg, paced: m5.length ? pacedVolume(cumVol, avg, minutes, sessionMin) : null }
}

export interface DayStats { open: number; high: number; low: number; last: number; highMin: number; lowMin: number; volume: number }
/** Session open/high/low/last from completed bars plus the forming bar (high/low times are bar starts). */
export function dayStats(bars: MinuteBar[], live: MinuteBar | null = null): DayStats | null {
  const xs = live && !(bars.length && live.min <= bars[bars.length - 1].min) ? [...bars, live] : bars
  if (xs.length === 0) return null
  let hi = xs[0], lo = xs[0]
  for (const b of xs) { if (b.high > hi.high) hi = b; if (b.low < lo.low) lo = b }
  return { open: xs[0].open, high: hi.high, low: lo.low, last: xs[xs.length - 1].close, highMin: hi.min, lowMin: lo.min, volume: cumVolume(xs) }
}

/** 'HH:MM' → minutes, or null when malformed (wraps marketClock.timeToMin, which throws). */
export function safeMin(time: string | null | undefined): number | null {
  if (time == null || !TIME.test(time)) return null
  try { return timeToMin(time) } catch { return null }
}
