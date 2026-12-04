/** Fallback prices for holdings from the IBKR worker's rows in `market_signals`, used only when the FMP quote has no
 * usable price (e.g. 402 on the free plan for small caps).
 *
 * Two sources, the newer by actual data time wins:
 *  - `session_bars` (intraday, ~15 min delayed, day-plan symbols only): the close of the last completed bar;
 *  - `daily_scan` (written after the US close): the close of the last daily bar.
 * Data older than the last session whose evening scan should be in (ibkrFreshFrom) is ignored, as is anything older
 * than IBKR_MAX_AGE_DAYS calendar days: an older close means the worker or its keep list broke, and it is not shown as a
 * current price. A price is never invented and never 0.
 *
 * pickIbkrPrice is pure; loadIbkrPrices reads Supabase the way tws.ts does (an injectable client for tests). */
import type { SupabaseClient } from '@supabase/supabase-js'
import { isDemo, supabase } from './data'
import { parseSessionRow } from './intraday'
import { etDay, etInstant, isSessionDay, minToTime, prevSessionDay, sessionInfo } from './marketClock'
import type { Quote } from './market'
import { checkQuote } from './portfolioView'

/** Older data than this (calendar days, by data time) is never used as a price (also the query window). */
export const IBKR_MAX_AGE_DAYS = 10
/** A session's daily_scan close is expected this long after its close (the worker's after-close scan runs at 16:30 ET
 * and fetches the KEEP symbols early). Until then the previous session's close is still current. */
export const IBKR_SCAN_GRACE_MIN = 4 * 60
/** End of a regular session, minutes after midnight ET (16:00). */
const CLOSE_MIN = 960

/** The day's close, minutes after ET midnight: 960, or 780 on an early close (13:00, NYSE_EARLY). */
function closeMinOf(day: string): number {
  try { return sessionInfo(day).closeMin ?? CLOSE_MIN } catch { return CLOSE_MIN }
}

/** The oldest ET session day whose data still counts as current: the last session whose close (plus the scan grace)
 * has passed. A close from before that day means the evening scan did not run for the symbol. */
export function ibkrFreshFrom(now: number): string {
  const today = etDay(now)
  if (isSessionDay(today) && now >= etInstant(today, minToTime(closeMinOf(today))) + IBKR_SCAN_GRACE_MIN * 60_000) return today
  return prevSessionDay(today)
}

export interface IbkrPrice {
  symbol: string
  price: number
  /** 'close' = a session's closing price; 'intraday' = the close of the last completed intraday bar. */
  kind: 'close' | 'intraday'
  /** ET trading day of the data ('YYYY-MM-DD'). */
  day: string
  /** End of the last completed bar, 'HH:MM' ET (intraday only). */
  time: string | null
  /** The worker marked the intraday data as delayed (IBKR delayed data, ~15 min). */
  delayed: boolean
  /** Epoch ms of the data (bar end; a daily close counts as that day's close: 16:00 ET, 13:00 on an early close). */
  dataAt: number
  source: 'session_bars' | 'daily_scan'
}

export interface IbkrRow { kind: string; symbol: string | null; trading_day: string; payload: unknown }

const DAY = /^\d{4}-\d{2}-\d{2}$/
const posNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0

/** Last valid daily bar [date, o, h, l, c, v] by date, or null. */
function lastDailyClose(bars: unknown): { day: string; close: number } | null {
  if (!Array.isArray(bars)) return null
  let best: { day: string; close: number } | null = null
  for (const b of bars) {
    if (!Array.isArray(b) || b.length < 6 || typeof b[0] !== 'string' || !DAY.test(b[0].slice(0, 10))) continue
    if (!(b as unknown[]).slice(1, 6).every(x => typeof x === 'number' && Number.isFinite(x))) continue
    if (!posNum(b[4])) continue
    const day = b[0].slice(0, 10)
    if (!best || day > best.day) best = { day, close: b[4] }
  }
  return best
}

function closeAt(symbol: string, day: string, price: number, source: IbkrPrice['source']): IbkrPrice {
  return { symbol, price, kind: 'close', day, time: null, delayed: false, dataAt: etInstant(day, minToTime(closeMinOf(day))), source }
}

/** Every price a row offers (a row can hold both an intraday bar and the previous daily close). */
function candidates(symbol: string, row: IbkrRow): IbkrPrice[] {
  if (!row || row.symbol !== symbol || typeof row.trading_day !== 'string' || !DAY.test(row.trading_day)) return []
  const p = row.payload
  if (!p || typeof p !== 'object' || Array.isArray(p)) return []
  if (row.kind === 'daily_scan') {
    const d = lastDailyClose((p as Record<string, unknown>).bars)
    return d ? [closeAt(symbol, d.day, d.close, 'daily_scan')] : []
  }
  if (row.kind !== 'session_bars') return []
  const s = parseSessionRow(symbol, row.trading_day, p)
  if (!s) return []
  const out: IbkrPrice[] = []
  const prev = s.daily.length ? s.daily.reduce((a, b) => (b.date > a.date ? b : a)) : null
  if (prev && posNum(prev.close) && DAY.test(prev.date)) out.push(closeAt(symbol, prev.date, prev.close, 'session_bars'))
  // Completed bars only (m5Live / m1Live are still forming). The bar's end is its start plus its width.
  const ends = [
    ...(s.m5.length ? [{ bar: s.m5[s.m5.length - 1], end: s.m5[s.m5.length - 1].min + 5 }] : []),
    ...(s.m1.length ? [{ bar: s.m1[s.m1.length - 1], end: s.m1[s.m1.length - 1].min + 1 }] : []),
  ].filter(x => posNum(x.bar.close) && x.end > 0 && x.end < 1440)
  const last = ends.sort((a, b) => b.end - a.end)[0]
  if (last) {
    const time = minToTime(last.end)
    // A bar ending at the day's close (16:00, or 13:00 on an early close) is that session's closing price.
    out.push(last.end >= closeMinOf(s.day)
      ? closeAt(symbol, s.day, last.bar.close, 'session_bars')
      : { symbol, price: last.bar.close, kind: 'intraday', day: s.day, time, delayed: s.delayed, dataAt: etInstant(s.day, time), source: 'session_bars' })
  }
  return out
}

/** The newest usable IBKR price for `symbol` among `rows`, by data time. Data in the future, from before
 * ibkrFreshFrom(now) or older than IBKR_MAX_AGE_DAYS is ignored; on a tie the session close wins over an intraday bar.
 * Null when nothing qualifies. */
export function pickIbkrPrice(symbol: string, rows: readonly IbkrRow[], now: number): IbkrPrice | null {
  const from = ibkrFreshFrom(now)
  const all = rows.flatMap(r => candidates(symbol, r))
    .filter(c => Number.isFinite(c.dataAt) && c.dataAt <= now && now - c.dataAt <= IBKR_MAX_AGE_DAYS * 86_400_000 && c.day >= from)
  all.sort((a, b) => b.dataAt - a.dataAt || (a.kind === b.kind ? 0 : a.kind === 'close' ? -1 : 1))
  return all[0] ?? null
}

/** The latest session_bars and daily_scan rows of each symbol (one query per symbol and kind, newest trading day),
 * and the picked price per symbol. Never throws: a failed query just gives no fallback for that symbol. */
export async function fetchIbkrPrices(db: Pick<SupabaseClient, 'from'>, symbols: readonly string[], now: number): Promise<Record<string, IbkrPrice>> {
  const since = etDay(now - (IBKR_MAX_AGE_DAYS + 1) * 86_400_000)
  const one = async (symbol: string, kind: 'session_bars' | 'daily_scan'): Promise<IbkrRow[]> => {
    try {
      const { data, error } = await db.from('market_signals').select('kind, symbol, trading_day, payload')
        .eq('kind', kind).eq('symbol', symbol).gte('trading_day', since).order('trading_day', { ascending: false }).limit(1)
      return error || !Array.isArray(data) ? [] : (data as IbkrRow[])
    } catch { return [] }
  }
  const out: Record<string, IbkrPrice> = {}
  await Promise.all([...new Set(symbols)].map(async s => {
    const rows = (await Promise.all([one(s, 'session_bars'), one(s, 'daily_scan')])).flat()
    const p = pickIbkrPrice(s, rows, now)
    if (p) out[s] = p
  }))
  return out
}

/** loadIbkrPrices with the app's client. Demo mode has no market data, so no fallback. */
export async function loadIbkrPrices(symbols: readonly string[], now = Date.now()): Promise<Record<string, IbkrPrice>> {
  if (isDemo || !supabase || symbols.length === 0) return {}
  return fetchIbkrPrices(supabase, symbols, now)
}

/** The FMP quote gives no usable price now: none came back, it has no price, or only an expired older price is left
 * (a failed request, or a 402 that kept the cache's old price). The same validity rule as portfolioSnapshot
 * (checkQuote, QUOTE_VALID_MIN). An earlier IBKR fallback is always looked up again. */
export function needsFallback(q: Quote | undefined, now: number): boolean {
  if (!q || q.source === 'IBKR') return true
  return checkQuote(q, now).problem != null
}

/** A Quote carrying an IBKR price. `at` is the retrieval time (as for FMP quotes, so the snapshot's validity rule is
 * unchanged); the data time is in `ibkr`. */
export function ibkrQuote(p: IbkrPrice, retrievedAt: number): Quote {
  return { symbol: p.symbol, price: p.price, change: null, changePct: null, at: retrievedAt, source: 'IBKR', ibkr: p }
}

/** Replaces the quotes of `symbols` that need a fallback with an IBKR price, when there is one. */
export function mergeIbkr(quotes: Record<string, Quote>, symbols: readonly string[], ibkr: Record<string, IbkrPrice>, retrievedAt: number, now: number): Record<string, Quote> {
  const out = { ...quotes }
  for (const s of symbols) if (ibkr[s] && needsFallback(quotes[s], now)) out[s] = ibkrQuote(ibkr[s], retrievedAt)
  return out
}

/** How long the IBKR lookup may take before it is given up (no fallback this time). */
export const IBKR_LOAD_TIMEOUT_MS = 5000

/** Looks up IBKR prices for the symbols whose FMP quote has no usable price, and merges them in. A lookup that fails or
 * takes longer than `timeoutMs` gives no fallback (the quotes come back unchanged, the same object). */
export async function withIbkrFallback(quotes: Record<string, Quote>, symbols: readonly string[], load: typeof loadIbkrPrices = loadIbkrPrices, timeoutMs = IBKR_LOAD_TIMEOUT_MS): Promise<Record<string, Quote>> {
  const now = Date.now()
  const need = symbols.filter(s => needsFallback(quotes[s], now))
  if (need.length === 0) return quotes
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), timeoutMs) })
  let ibkr: Record<string, IbkrPrice> | null
  try { ibkr = await Promise.race([load(need, now), timeout]) } catch { return quotes } finally { clearTimeout(timer) }
  if (!ibkr || Object.keys(ibkr).length === 0) return quotes
  return mergeIbkr(quotes, need, ibkr, Date.now(), now)
}

/** How an IBKR price's data time is shown (after "IBKR · "): an i18n key and its vars (date as 'YYYY-MM-DD'; the
 * component formats it). A close is a session's closing price; an intraday bar is labelled delayed when the worker
 * marked it so, with the date when it is not today's ET session. */
export type IbkrLabel = { key: string; vars: { date?: string; time?: string } }
export const IBKR_LABEL_KEYS = Object.freeze({
  close: 'close {date}',
  delayed: 'delayed · {time} NY',
  delayedOn: 'delayed · {date} {time} NY',
  intraday: '{time} NY',
  intradayOn: '{date} {time} NY',
})
export function ibkrLabel(p: IbkrPrice, now: number): IbkrLabel {
  if (p.kind === 'close') return { key: IBKR_LABEL_KEYS.close, vars: { date: p.day } }
  const today = etDay(now) === p.day
  const time = p.time ?? ''
  if (p.delayed) return today ? { key: IBKR_LABEL_KEYS.delayed, vars: { time } } : { key: IBKR_LABEL_KEYS.delayedOn, vars: { date: p.day, time } }
  return today ? { key: IBKR_LABEL_KEYS.intraday, vars: { time } } : { key: IBKR_LABEL_KEYS.intradayOn, vars: { date: p.day, time } }
}

/** '3 בדצמבר' / 'December 3' for an ET day ('YYYY-MM-DD'). */
export function dayLabel(day: string, lang: string): string {
  const d = new Date(`${day}T12:00:00Z`)
  if (!Number.isFinite(d.getTime())) return day
  return d.toLocaleDateString(lang === 'he' ? 'he-IL' : 'en-US', { day: 'numeric', month: 'long', timeZone: 'UTC' })
}

/** The data-time text ("close 3 December", "delayed · 16:45 NY") with the date formatted, for a `t` function. */
export function ibkrLabelText(p: IbkrPrice, now: number, t: (k: string, v?: Record<string, string | number>) => string, lang: string): string {
  const l = ibkrLabel(p, now)
  return t(l.key, { ...(l.vars.date ? { date: dayLabel(l.vars.date, lang) } : {}), ...(l.vars.time != null ? { time: `\u2066${l.vars.time}\u2069` } : {}) })
}
