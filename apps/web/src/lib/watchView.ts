/**
 * Display model for the watchlist ("מעקב" section of /opportunities and the /watch page).
 *
 * Pure view helper: it reads the quotes fetchQuotes() returned and says, per symbol, what can honestly be shown:
 * the price with the time it belongs to, whether it came from this request or from the browser cache, and the reason
 * when there is no price (never 0, never a bare "—"). No price, change or percentage is computed here; the numbers are
 * the service's own.
 */
import type { Quote } from './market'
import type { IbkrPrice } from './ibkrPrices'
import type { Trade, WatchItem } from './types'
import { QUOTE_VALID_MIN } from './portfolioView'

/** A retrieved price older than this is labelled old (same validity the portfolio screen uses). */
export const WATCH_RECENT_MIN = QUOTE_VALID_MIN

/** Why a row has (or has no) price. 'ok' means a usable price is shown. */
export type WatchPriceState =
  | 'ok'
  /** The first price request for this symbol has not finished. */
  | 'loading'
  /** Demo mode: no market prices are fetched. */
  | 'demo'
  /** The price request failed and no earlier price is kept in this browser. */
  | 'failed'
  /** The service answered for this symbol without a price (its error text, when given, is in quoteError). */
  | 'missing'
  /** The service returned a price that is zero, negative or not a number. */
  | 'invalid'

/** Where a shown price comes from: the last successful request, or an earlier retrieval kept in this browser. */
export type WatchOrigin = 'fresh' | 'cached'

export interface WatchRow {
  symbol: string
  company: string | null
  note: string | null
  createdAt: string
  /** Trades recorded for this symbol (any status). */
  trades: number
  state: WatchPriceState
  price: number | null
  /** The service's daily change in dollars and in percent (percent units, e.g. 1.5 = 1.5%). */
  change: number | null
  changePct: number | null
  direction: 'up' | 'down' | 'flat' | null
  quoteError: string | null
  /** Exchange time of the quote as the price service reported it (epoch ms), or null when it did not. */
  quoteTime: number | null
  /** When this app retrieved the price (epoch ms). */
  fetchedAt: number | null
  origin: WatchOrigin | null
  /** Retrieved more than WATCH_RECENT_MIN minutes ago. */
  old: boolean
  /** Set when the price did not come from FMP: the server's Finnhub fallback, or the IBKR fallback (data time in `ibkr`). */
  source: NonNullable<Quote['source']> | null
  ibkr: IbkrPrice | null
}

export interface WatchRequest {
  demo: boolean
  /** A price request is running. */
  busy: boolean
  /** The last price request failed. */
  failed: boolean
  /** A request has finished (success or failure) for the current symbol set. */
  settled: boolean
  /** Start time (epoch ms) of the last successful price request, or null. */
  requestedAt: number | null
  now: number
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/**
 * The exchange time of a quote. The market-data function forwards FMP's `timestamp` (Unix seconds) and fetchQuotes
 * keeps it in the cached object even though the Quote type does not declare it. A missing, implausible or
 * future time (later than the retrieval) returns null, and the screen falls back to the retrieval time.
 */
export function quoteTimeOf(q: Quote | undefined): number | null {
  const raw = (q as { timestamp?: unknown } | undefined)?.timestamp
  if (!finite(raw) || raw <= 0) return null
  const ms = raw < 1e11 ? raw * 1000 : raw
  if (ms < Date.UTC(2000, 0, 1)) return null
  const at = q?.at
  if (finite(at) && ms > at + 5 * 60_000) return null
  return ms
}

/**
 * fetchQuotes splits long lists into requests of up to 30 symbols, so the list length is no reason for a missing
 * price: a row without a quote is 'missing', and a row whose request chunk failed carries that chunk's error.
 */
export function watchRow(item: WatchItem, trades: Trade[], quote: Quote | undefined, req: WatchRequest): WatchRow {
  const base: WatchRow = {
    symbol: item.symbol, company: item.company, note: item.note, createdAt: item.created_at,
    trades: trades.filter(t => t.symbol === item.symbol).length,
    state: 'loading', price: null, change: null, changePct: null, direction: null, quoteError: null,
    quoteTime: null, fetchedAt: null, origin: null, old: false, source: null, ibkr: null,
  }
  if (req.demo) return { ...base, state: 'demo' }
  if (!quote) {
    if (req.busy || !req.settled) return { ...base, state: 'loading' }
    if (req.failed) return { ...base, state: 'failed' }
    return { ...base, state: 'missing' }
  }
  const fetchedAt = finite(quote.at) ? quote.at : null
  const quoteError = quote.error ? String(quote.error) : null
  if (quote.price == null) {
    // The service answered without a price. While a request runs, say it is loading rather than reporting the old answer.
    if (req.busy) return { ...base, state: 'loading', quoteError }
    return { ...base, state: req.failed && fetchedAt == null ? 'failed' : 'missing', quoteError, fetchedAt }
  }
  if (!finite(quote.price) || quote.price <= 0) return { ...base, state: 'invalid', quoteError, fetchedAt }
  const change = finite(quote.change) ? quote.change : null
  const changePct = finite(quote.changePct) ? quote.changePct : null
  const sign = changePct ?? change
  const origin: WatchOrigin | null = fetchedAt == null ? null
    : req.requestedAt != null && fetchedAt >= req.requestedAt ? 'fresh' : 'cached'
  return {
    ...base, state: 'ok', price: quote.price, change, changePct, quoteError,
    direction: sign == null ? null : sign > 0 ? 'up' : sign < 0 ? 'down' : 'flat',
    quoteTime: quoteTimeOf(quote), fetchedAt, origin,
    old: fetchedAt == null || req.now - fetchedAt > WATCH_RECENT_MIN * 60_000,
    source: quote.source ?? null,
    ibkr: quote.source === 'IBKR' ? quote.ibkr ?? null : null,
  }
}

/**
 * The request time to keep after fetchQuotes(…) resolved for a call that started at `startedAt`. fetchQuotes answers
 * from the browser cache without a network call when every symbol was retrieved under 10 minutes ago; it stamps
 * `at` only on quotes it actually requested. So the call counts as a request only when a returned quote has
 * at ≥ startedAt; otherwise the previous request time stays (never the device clock as a request time).
 */
export function requestTimeAfter(prev: number | null, startedAt: number, quotes: Record<string, Quote>): number | null {
  return Object.values(quotes).some(q => finite(q?.at) && q.at >= startedAt) ? startedAt : prev
}

export function watchRows(list: WatchItem[], trades: Trade[], quotes: Record<string, Quote>, req: WatchRequest): WatchRow[] {
  return list.map(w => watchRow(w, trades, quotes[w.symbol], req))
}

/** State of the price source line above the list. */
export type WatchSourceState = 'demo' | 'none' | 'loading' | 'failed' | 'ready'

export interface WatchSource {
  state: WatchSourceState
  /** Start of the last successful request (the request time, not a quote time). */
  requestedAt: number | null
  /** Rows that still show a price retrieved earlier. */
  shown: number
  /** Newest retrieval time among the shown prices (for the line when no request was made on this visit). */
  newestAt: number | null
}

export function watchSource(rows: WatchRow[], req: WatchRequest): WatchSource {
  const shown = rows.filter(r => r.state === 'ok').length
  const state: WatchSourceState = req.demo ? 'demo'
    : rows.length === 0 ? 'none'
      : req.failed && !req.busy ? 'failed'
        : req.busy || !req.settled ? 'loading'
          : 'ready'
  const times = rows.filter(r => r.state === 'ok' && r.fetchedAt != null).map(r => r.fetchedAt as number)
  return { state, requestedAt: req.requestedAt, shown, newestAt: times.length ? Math.max(...times) : null }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** "HH:MM" on the same local day as `now`, else "DD.MM HH:MM" (device time zone, 24-hour). */
export function clockLabel(at: number, now: number): string {
  const d = new Date(at), n = new Date(now)
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()
  return sameDay ? time : `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${time}`
}

/** English i18n keys for a row without a price. */
export const WATCH_REASON_KEYS: Readonly<Record<Exclude<WatchPriceState, 'ok'>, string>> = Object.freeze({
  loading: 'Loading price…',
  demo: 'Demo mode: no market prices',
  failed: 'The price request failed. Refresh to try again.',
  missing: 'No quote for this symbol',
  invalid: 'The price service returned an invalid price',
})
