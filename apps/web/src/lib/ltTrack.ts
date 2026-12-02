/** Long-term sleeve against shadow QQQ and SPY purchases (spec §3.12). App-only, but pure: no React, storage or clock.
 * Each LONG_TERM lot buys cost ÷ close(ET open day) shadow units of every benchmark and sells them on the lot's close
 * day. Return = value ÷ invested − 1 per session, price-only (no dividends, fees or taxes; A).
 * Closes come from lt_prices, or the worker's daily_scan bars (tws.loadDailyScan) as a fallback. */
import type { EvaluationPeriod, LtCriteria } from './ltCriteria'
import { addSessions, calendarKnown, etDay } from './marketClock'
import { companyKey } from './shareClass'
import type { Trade } from './types'

/** symbol → ET day → close. */
export type Closes = Record<string, Record<string, number>>

export interface TrackLot {
  id: string
  s: string
  qty: number
  /** entry × quantity (fees left out: price-only). */
  cost: number
  openDay: string
  closeDay: string | null
  /** exit × quantity, or the close on the close day when the exit price is missing (A). */
  proceeds: number | null
}
export type TrackMissingReason = 'no_open_day' | 'no_close_day' | 'no_close' | 'no_benchmark_close' | 'no_exit'
export interface TrackMissing { id: string; s: string; reason: TrackMissingReason; day: string | null; benchmark?: string }
export interface TrackPoint {
  day: string
  invested: number
  value: number
  /** value ÷ invested − 1, percent units. */
  pct: number
  bench: Record<string, { value: number; pct: number }>
}
export interface TrackResult {
  points: TrackPoint[]
  lots: TrackLot[]
  missing: TrackMissing[]
  benchmarks: string[]
  /** Cost of the tracked lots ÷ cost of all long-term lots, percent units. */
  coveragePct: number
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

/** A real calendar day such as '2026-02-28' ('2026-02-30' is not one). */
const realDay = (d: string) =>
  DAY_RE.test(d) && new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))).toISOString().slice(0, 10) === d

/** A trade timestamp → its ET trading day ('YYYY-MM-DD' strings are already days). A date that is not real
 * ('2026-02-30', which Date.parse rolls into March) or whose ET day is outside years 1000-9999 ('0026-06-01', which the
 * market calendar cannot read) → null. */
export function tradeDay(ts: string | null | undefined): string | null {
  if (!ts) return null
  if (DAY_RE.test(ts)) return realDay(ts) ? ts : null
  if (DAY_RE.test(ts.slice(0, 10)) && !realDay(ts.slice(0, 10))) return null
  const t = Date.parse(ts)
  if (!Number.isFinite(t)) return null
  const d = etDay(t)
  return realDay(d) && +d.slice(0, 4) >= 1000 ? d : null
}

/** lt_prices rows → Closes. */
export function toCloses(rows: { symbol: string; day: string; close: number }[]): Closes {
  const out: Closes = {}
  for (const r of rows) if (DAY_RE.test(r.day) && Number.isFinite(r.close) && r.close > 0) (out[r.symbol] ??= {})[r.day] = r.close
  return out
}
/** Daily bars ([date, open, high, low, close, volume] tuples from daily_scan, or {date, close}) → day → close. */
export function barCloses(bars: unknown[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const b of bars) {
    const day = Array.isArray(b) ? b[0] : (b as { date?: unknown } | null)?.date
    const close = Array.isArray(b) ? b[4] : (b as { close?: unknown } | null)?.close
    if (typeof day === 'string' && DAY_RE.test(day.slice(0, 10)) && typeof close === 'number' && Number.isFinite(close) && close > 0) out[day.slice(0, 10)] = close
  }
  return out
}

/** Sorted days and closes of one symbol, with "last close on or before" and "first close on or after" lookups. */
function series(m: Record<string, number> | undefined) {
  const days = Object.keys(m ?? {}).filter(d => DAY_RE.test(d)).sort()
  const at = (i: number) => m![days[i]]
  const lastOnOrBefore = (day: string): { day: string; close: number } | null => {
    let lo = 0, hi = days.length - 1, best = -1
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (days[mid] <= day) { best = mid; lo = mid + 1 } else hi = mid - 1 }
    return best < 0 ? null : { day: days[best], close: at(best) }
  }
  const onOrBefore = (day: string): number | null => lastOnOrBefore(day)?.close ?? null
  const firstOnOrAfter = (day: string): { day: string; close: number } | null => {
    let lo = 0, hi = days.length - 1, best = -1
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (days[mid] >= day) { best = mid; hi = mid - 1 } else lo = mid + 1 }
    return best < 0 ? null : { day: days[best], close: at(best) }
  }
  return { days, onOrBefore, lastOnOrBefore, firstOnOrAfter, empty: days.length === 0 }
}
type Series = ReturnType<typeof series>

/** A: sessions a close may lie away from a trade day and still stand for it: 1 (a weekend or holiday trade day, or a bar
 * the data lacks), 2 in years whose holidays the calendar does not list (calendarKnown). Spec §3.12 buys the shadow units
 * at the close of the ET open day; a close further away would compare the lot with a benchmark bought or sold long after
 * it, e.g. a lot older than the loaded bars (the daily_scan fallback holds about one year). */
export const CLOSE_SLACK_SESSIONS = 1
const slackOf = (day: string) => (calendarKnown(day) ? CLOSE_SLACK_SESSIONS : CLOSE_SLACK_SESSIONS + 1)

/** The close that stands for a trade day: the first on or after it within the slack; for a sale (`back`) else the last
 * before it within the slack, e.g. a lot sold today before today's close is in (A). null when none is that near. */
function closeFor(ser: Series, day: string, back: boolean): number | null {
  const n = slackOf(day)
  const next = ser.firstOnOrAfter(day)
  if (next && next.day <= addSessions(day, n)) return next.close
  if (!back) return null
  const prev = ser.lastOnOrBefore(day)
  return prev && prev.day >= addSessions(day, -n) ? prev.close : null
}

/** Open or closed LONG LONG_TERM trades → lots. Trades whose days cannot be read are listed as missing. */
export function lotsFromTrades(trades: Trade[]): { lots: TrackLot[]; missing: TrackMissing[] } {
  const lots: TrackLot[] = [], missing: TrackMissing[] = []
  for (const t of trades) {
    if (t.direction !== 'LONG' || t.investment_horizon !== 'LONG_TERM' || (t.status !== 'OPEN' && t.status !== 'CLOSED')) continue
    if (!(t.quantity > 0) || !(t.entry_price > 0)) continue
    const openDay = tradeDay(t.opened_at)
    if (!openDay) { missing.push({ id: t.id, s: t.symbol, reason: 'no_open_day', day: null }); continue }
    let closeDay: string | null = null, proceeds: number | null = null
    if (t.status === 'CLOSED') {
      closeDay = tradeDay(t.closed_at)
      if (!closeDay || closeDay < openDay) { missing.push({ id: t.id, s: t.symbol, reason: 'no_close_day', day: openDay }); continue }
      proceeds = t.exit_price != null && t.exit_price > 0 ? t.exit_price * t.quantity : null
    }
    lots.push({ id: t.id, s: t.symbol, qty: t.quantity, cost: t.entry_price * t.quantity, openDay, closeDay, proceeds })
  }
  return { lots, missing }
}

/** Daily sleeve value against shadow benchmark purchases, on the first benchmark's session days up to `today`. */
export function trackVsBenchmarks(trades: Trade[], closes: Closes, opts: { today: string; benchmarks?: string[] }): TrackResult {
  const benchmarks = opts.benchmarks?.length ? opts.benchmarks : ['QQQ', 'SPY']
  const { lots: all, missing } = lotsFromTrades(trades)
  const bench = new Map(benchmarks.map(b => [b, series(closes[b])]))
  const axis = bench.get(benchmarks[0])!.days.filter(d => d <= opts.today)
  const symSeries = new Map<string, ReturnType<typeof series>>()
  const symbol = (s: string) => {
    let x = symSeries.get(s)
    if (!x) { x = series(closes[s] ?? closes[companyKey(s)]); symSeries.set(s, x) }
    return x
  }
  const firstAxisOnOrAfter = (day: string) => axis.find(d => d >= day) ?? null

  interface Live { lot: TrackLot; open: string; close: string | null; proceeds: number; units: Map<string, number>; sold: Map<string, number> }
  const live: Live[] = []
  for (const lot of all) {
    const sym = symbol(lot.s)
    if (sym.empty) { missing.push({ id: lot.id, s: lot.s, reason: 'no_close', day: lot.openDay }); continue }
    const open = firstAxisOnOrAfter(lot.openDay)
    if (!open) { missing.push({ id: lot.id, s: lot.s, reason: 'no_benchmark_close', day: lot.openDay, benchmark: benchmarks[0] }); continue }
    const close = lot.closeDay ? firstAxisOnOrAfter(lot.closeDay) : null
    let proceeds = lot.proceeds
    if (lot.closeDay && proceeds == null) {
      const px = closeFor(sym, lot.closeDay, true)
      if (px == null) { missing.push({ id: lot.id, s: lot.s, reason: 'no_exit', day: lot.closeDay }); continue }
      proceeds = px * lot.qty
    }
    const units = new Map<string, number>(), sold = new Map<string, number>()
    let bad: { b: string; day: string } | null = null
    for (const b of benchmarks) {
      const ser = bench.get(b)!
      // A: when the open day has no session close (weekend, holiday), the next session's close is used (closeFor).
      const buy = closeFor(ser, lot.openDay, false)
      if (buy == null) { bad = { b, day: lot.openDay }; break }
      const u = lot.cost / buy
      units.set(b, u)
      if (lot.closeDay) {
        const px = closeFor(ser, lot.closeDay, true)
        if (px == null) { bad = { b, day: lot.closeDay }; break }
        sold.set(b, u * px)
      }
    }
    if (bad) { missing.push({ id: lot.id, s: lot.s, reason: 'no_benchmark_close', day: bad.day, benchmark: bad.b }); continue }
    live.push({ lot, open, close, proceeds: proceeds ?? 0, units, sold })
  }

  const points: TrackPoint[] = []
  for (const day of axis) {
    let invested = 0, value = 0
    const bv = new Map(benchmarks.map(b => [b, 0]))
    for (const L of live) {
      if (L.open > day) continue
      invested += L.lot.cost
      const closed = L.close != null && L.close <= day
      // A: until the symbol's first close on or after the day it was bought, the lot is valued at cost (a close from
      // before the purchase says nothing about it).
      const last = closed ? null : symbol(L.lot.s).lastOnOrBefore(day)
      value += closed ? L.proceeds : L.lot.qty * (last && last.day >= L.lot.openDay ? last.close : L.lot.cost / L.lot.qty)
      for (const b of benchmarks) {
        const px = bench.get(b)!.onOrBefore(day) ?? 0
        bv.set(b, bv.get(b)! + (closed ? L.sold.get(b)! : L.units.get(b)! * px))
      }
    }
    if (invested <= 0) continue
    const benchOut: TrackPoint['bench'] = {}
    for (const b of benchmarks) benchOut[b] = { value: bv.get(b)!, pct: (bv.get(b)! / invested - 1) * 100 }
    points.push({ day, invested, value, pct: (value / invested - 1) * 100, bench: benchOut })
  }

  const totalCost = all.reduce((s, l) => s + l.cost, 0) + trades
    .filter(t => missing.some(m => m.id === t.id && (m.reason === 'no_open_day' || m.reason === 'no_close_day')))
    .reduce((s, t) => s + t.entry_price * t.quantity, 0)
  const trackedCost = live.reduce((s, L) => s + L.lot.cost, 0)
  return { points, lots: live.map(L => L.lot), missing, benchmarks, coveragePct: totalCost > 0 ? trackedCost / totalCost * 100 : 0 }
}

// ---- Review: period returns, market-drop steps and the trim condition (invest3 §4, item 10) ----

export interface PeriodReturn {
  /** 'YYYY', 'YYYY-MM' or 'YYYY-MM-DD'. */
  period: string
  from: string
  to: string
  /** Time-weighted return of the sleeve in the period, percent. */
  pct: number
  bench: Record<string, number>
  /** The sleeve started inside the period, or it is the last period in the data (it may still be running). */
  partial: boolean
}

const periodKey = (day: string, p: EvaluationPeriod) => day.slice(0, p === 'year' ? 4 : p === 'month' ? 7 : 10)

/** Track points → returns per calendar period (review.evaluationPeriod: judge strategies yearly,
 * invest-workshop-2@1:23:16–1:23:24). Time-weighted: each session's new lots enter at cost before its return,
 * r = value ÷ (previous value + new cost) − 1, so money added during a year does not count as gain. The shadow
 * benchmarks get the same flows (A). */
export function periodReturns(points: TrackPoint[], period: EvaluationPeriod = 'year'): PeriodReturn[] {
  const out: PeriodReturn[] = []
  const benches = points.length ? Object.keys(points[0].bench) : []
  let prev: TrackPoint | null = null
  let cur: { key: string; from: string; to: string; g: number; b: Record<string, number>; first: boolean } | null = null
  const flush = (last: boolean) => {
    if (!cur) return
    out.push({
      period: cur.key, from: cur.from, to: cur.to, pct: (cur.g - 1) * 100,
      bench: Object.fromEntries(benches.map(b => [b, (cur!.b[b] - 1) * 100])), partial: cur.first || last,
    })
  }
  for (const p of points) {
    const key = periodKey(p.day, period)
    if (!cur || cur.key !== key) {
      flush(false)
      cur = { key, from: prev?.day ?? p.day, to: p.day, g: 1, b: Object.fromEntries(benches.map(b => [b, 1])), first: prev == null }
    }
    const flow = p.invested - (prev?.invested ?? 0)
    const step = (v: number, pv: number) => { const base = pv + flow; return base > 0 ? v / base : 1 }
    cur.g *= step(p.value, prev?.value ?? 0)
    for (const b of benches) cur.b[b] *= step(p.bench[b]?.value ?? 0, prev?.bench[b]?.value ?? 0)
    cur.to = p.day
    prev = p
  }
  flush(true)
  return out
}

export interface MarketDrop {
  symbol: string
  high: number
  highDay: string
  last: number
  lastDay: string
  /** % below the highest close, ≥ 0. */
  dropPct: number
  /** ⌊drop ÷ stepPctMin⌋ and ⌊drop ÷ stepPctMax⌋: one tranche per 10–15% fall (invest-workshop-2@1:54:15–1:54:34). */
  stepsAtMin: number
  stepsAtMax: number
  stepPctMin: number
  stepPctMax: number
  src: string
}

/** The index's % below its highest close in the loaded closes (lt_prices, A: the window is what is stored) and the
 * steps crossed. INFO only. Null without a close on or before `today`. */
export function marketDrop(closes: Closes, a: LtCriteria['review']['addOnDrop'], today?: string): MarketDrop | null {
  const m = closes[a.index] ?? {}
  let high: { day: string; close: number } | null = null, last: { day: string; close: number } | null = null
  for (const day of Object.keys(m).filter(d => DAY_RE.test(d) && (!today || d <= today)).sort()) {
    const close = m[day]
    if (!(Number.isFinite(close) && close > 0)) continue
    if (!high || close > high.close) high = { day, close }
    last = { day, close }
  }
  if (!high || !last) return null
  const dropPct = Math.max(0, (1 - last.close / high.close) * 100)
  const steps = (step: number) => (step > 0 ? Math.floor(dropPct / step + 1e-9) : 0)
  return {
    symbol: a.index, high: high.close, highDay: high.day, last: last.close, lastDay: last.day, dropPct,
    stepsAtMin: steps(a.stepPctMin), stepsAtMax: steps(a.stepPctMax), stepPctMin: a.stepPctMin, stepPctMax: a.stepPctMax,
    src: 'invest-workshop-2@1:54:15–1:54:34',
  }
}

export interface TrimCheck {
  s: string
  /** Open gain, percent of cost; null when the value is unknown. */
  gainPct: number | null
  pe: number | null
  peAbove: number | null
  /** P/E above review.trim.peAbove (A: 30, the only ceiling taught). */
  peOver: boolean | null
  /** null when no gain number is set: the lesson teaches no number for the gain ("large gains"). */
  gainMet: boolean | null
  gainRule: 'no_number_taught' | 'min_gain'
  /** The lesson condition needs both parts (invest-workshop-2@1:48:52–1:50:12): false when either is not met, null
   * when one is unknown. */
  both: boolean | null
  src: string
}

/** Trim condition for one held name: a large gain and an "astronomical" P/E. A check, not a trade. Null when the rule
 * is off. */
export function trimCheck(h: { s: string; cost: number; value: number | null; pe: number | null }, t: LtCriteria['review']['trim']): TrimCheck | null {
  if (t.mode === 'off') return null
  const gainPct = h.value != null && Number.isFinite(h.value) && h.cost > 0 ? (h.value / h.cost - 1) * 100 : null
  const pe = h.pe != null && Number.isFinite(h.pe) ? h.pe : null
  // A negative P/E (a loss) is not an "astronomical" one.
  const peOver = pe == null || t.peAbove == null ? null : pe > t.peAbove
  const gainMet = gainPct == null ? null : gainPct <= 0 ? false : t.minGainPct == null ? null : gainPct >= t.minGainPct
  const both = peOver === false || gainMet === false ? false : peOver && gainMet ? true : null
  return {
    s: h.s, gainPct, pe, peAbove: t.peAbove, peOver, gainMet, gainRule: t.minGainPct == null ? 'no_number_taught' : 'min_gain', both,
    src: 'invest-workshop-2@1:48:52–1:50:12',
  }
}
