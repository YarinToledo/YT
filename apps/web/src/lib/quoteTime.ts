/** When a quote's price traded, and whether that is too old to count as a current price.
 *
 * A quote's retrieval time (`at`) says when the app asked, not when the price traded. A halted or delisted stock, or a
 * stuck feed, can come back seconds ago with a price that last traded days ago. The exchange time decides that: a price
 * from before the latest NYSE session is not current. Pure; the calendar is marketClock's. */
import type { Quote } from './market'
import { calendarKnown, etParts, isSessionDay, prevSessionDay, REGULAR_OPEN_ET, timeToMin } from './marketClock'

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/**
 * The exchange time of a quote. The market-data function forwards FMP's `timestamp` (or Finnhub's `t`, Unix seconds)
 * and fetchQuotes keeps it in the cached object even though the Quote type does not declare it. A missing, implausible
 * or future time (later than the retrieval) returns null, and callers fall back to the retrieval time.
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

/** Minutes after the regular open before a session's prices are expected: a thin stock may not trade at the bell. */
export const SESSION_GRACE_MIN = 30

/** The latest NYSE session ('YYYY-MM-DD') whose prices should be out at `now`: today from 30 minutes after the open on a
 * session day, otherwise the session before. Null outside the calendar marketClock knows (no check then). */
export function latestPricedSession(now: number): string | null {
  const p = etParts(now)
  if (!calendarKnown(p.day)) return null
  if (isSessionDay(p.day) && p.min >= timeToMin(REGULAR_OPEN_ET) + SESSION_GRACE_MIN) return p.day
  const prev = prevSessionDay(p.day)
  return calendarKnown(prev) ? prev : null
}

/** The ET day the quote's price traded, when that is before the latest session (the price is not current). Null when
 * the price is from the latest session, or its exchange time is unknown (an IBKR fallback carries its own data time). */
export function staleExchangeDay(q: Quote | undefined, now: number): string | null {
  const ms = quoteTimeOf(q)
  if (ms == null) return null
  const latest = latestPricedSession(now)
  if (latest == null) return null
  const day = etParts(ms).day
  return day < latest ? day : null
}
