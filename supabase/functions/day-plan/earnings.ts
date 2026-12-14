// Earnings reports near a plan, for the day-plan function: the FMP earnings calendar (cached once a day in lt_reference),
// a note on each open plan whose hold may include a report, and the Telegram warning.
// It warns, it does not block: no lesson in the course material we hold gives an earnings rule, so blocking is left to
// the user (A). Pure: no Deno, no fetch, no wall clock; index.ts fetches and caches.
// Window (A): a same-day plan, its session and the next one (a report before the next open gaps an open position);
// a multi-day plan, its session and the next MULTI_SPAN sessions.
import { addSessions, etDay } from '../_shared/scan/marketClock.ts'
import { strategyHorizon } from '../_shared/scan/planRisk.ts'
import { FOOTER } from '../_shared/scan/planAlerts.ts'
import type { DayPlanRow, Plan, PlanNote } from '../_shared/scan/planTypes.ts'

/** The FMP stable endpoint (fixed; the key is added by index.ts and never logged). */
export const FMP_EARNINGS = 'https://financialmodelingprep.com/stable/earnings-calendar'
/** lt_reference key of the cached calendar. */
export const EARNINGS_KEY = 'earnings_cal'
/** Sessions fetched ahead of the plan day. */
export const EARNINGS_SPAN = 14
/** Sessions after the entry day a multi-day plan is checked for (A). */
export const MULTI_SPAN = 10
/** A failed fetch is retried after this long (the failure is cached so live runs do not call FMP every few minutes). */
export const RETRY_MS = 60 * 60_000
export const NOTE_KEY = 'Earnings report on {date}: the hold may include it'

const SYMBOL = /^[A-Z][A-Z0-9.\-]{0,11}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** symbol → sorted report dates. */
export type Calendar = Record<string, string[]>

/** FMP rows ({symbol, date, …}) to a calendar; malformed rows are skipped. null when the body is not a list of rows
 * (FMP answers some errors with HTTP 200 and {"Error Message": "Limit Reach …"}) or when the list is empty (a range of
 * EARNINGS_SPAN sessions always has reports): the caller caches that as a failure and retries after RETRY_MS. */
export function parseFmpEarnings(json: unknown): Calendar | null {
  const out: Calendar = {}
  if (!Array.isArray(json) || json.length === 0) return null
  for (const r of json) {
    if (!r || typeof r !== 'object') continue
    const s = typeof (r as { symbol?: unknown }).symbol === 'string' ? (r as { symbol: string }).symbol.trim().toUpperCase() : ''
    const d = typeof (r as { date?: unknown }).date === 'string' ? (r as { date: string }).date.slice(0, 10) : ''
    if (!SYMBOL.test(s) || !DATE.test(d)) continue
    const list = (out[s] ??= [])
    if (!list.includes(d)) list.push(d)
  }
  for (const s of Object.keys(out)) out[s].sort()
  return out
}

/** The cached lt_reference row's data. */
export interface CachedCalendar { from: string; to: string; fetched_at: number; ok: boolean; cal: Calendar }

export function parseCached(data: unknown): CachedCalendar | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  if (typeof d.from !== 'string' || typeof d.to !== 'string' || typeof d.fetched_at !== 'number' || typeof d.ok !== 'boolean') return null
  const cal = d.cal && typeof d.cal === 'object' && !Array.isArray(d.cal) ? d.cal as Calendar : {}
  return { from: d.from, to: d.to, fetched_at: d.fetched_at, ok: d.ok, cal }
}

/** The dates to fetch for plans of `day`. */
export const fetchRange = (day: string) => ({ from: day, to: addSessions(day, EARNINGS_SPAN) })

/** The cache can be used as is: fetched today (ET `today`) for a range that covers `day`'s window, or a failure that is
 * still inside its retry delay. */
export function cacheUsable(c: CachedCalendar | null, day: string, today: string, now: number): boolean {
  if (!c) return false
  if (!c.ok) return now - c.fetched_at < RETRY_MS
  return etDay(c.fetched_at) >= today && c.from <= day && c.to >= addSessions(day, MULTI_SPAN + 1)
}

/** The first report date inside the plan's window, or null. */
export function reportFor(p: Pick<Plan, 'symbol' | 'strategy'>, day: string, cal: Calendar): string | null {
  const end = addSessions(day, strategyHorizon(p) === 'multi' ? MULTI_SPAN + 1 : 1)
  return (cal[p.symbol] ?? []).find(d => d >= day && d <= end) ?? null
}

const OPEN: readonly Plan['status'][] = ['waiting', 'forming', 'triggered', 'blocked']

/** Adds NOTE_KEY to every open plan with a report in its window (once; an old date is replaced). */
export function withEarnings(rows: readonly DayPlanRow[], day: string, cal: Calendar | null): DayPlanRow[] {
  if (!cal) return [...rows]
  return rows.map(r => {
    let changed = false
    const plans = r.plans.map(p => {
      if (!OPEN.includes(p.status)) return p
      const date = reportFor(p, day, cal)
      if (!date) return p
      changed = true
      const note: PlanNote = { key: NOTE_KEY, vars: { date } }
      return { ...p, notes: [...p.notes.filter(n => n.key !== NOTE_KEY), note] }
    })
    return changed ? { ...r, plans } : r
  })
}

/** symbol → report date, over the open plans of `rows` that carry the note. */
export function reportsIn(rows: readonly DayPlanRow[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const r of rows) for (const p of r.plans) {
    if (!OPEN.includes(p.status)) continue
    const n = p.notes.find(x => x.key === NOTE_KEY)
    const d = n?.vars?.date
    if (typeof d === 'string' && (!out.has(p.symbol) || d < out.get(p.symbol)!)) out.set(p.symbol, d)
  }
  return out
}

/** plan_alerts row of the warning for `symbol` on `day` (live dedupe). */
export const earningsAlert = (day: string, symbol: string) => ({ plan_key: `earn:${day}:${symbol}`, event: 'warn', trading_day: day })

/** The earnings rows to remove after a run: the warning is always the run's last message, so when fewer than `total`
 * messages went out (the daily cap, or a failed send) it was not sent, and its rows must not stay recorded as sent. */
export function unsentEarnRows<T extends { plan_key: string }>(fresh: readonly T[], sent: number, total: number): T[] {
  return sent < total ? fresh.filter(a => a.plan_key.startsWith('earn:')) : []
}

/** One Telegram message for the reports, or none. */
export function earningsMessage(reports: ReadonlyMap<string, string>): string[] {
  if (!reports.size) return []
  const lines = [...reports].sort(([a, x], [b, y]) => (x < y ? -1 : x > y ? 1 : a < b ? -1 : 1)).map(([s, d]) => `• ${s}: דוח ב־${d}`)
  return [`⚠️ <b>TOLEDO TRADING TEAM</b>: דוח רבעוני קרוב בתוכנית\n${lines.join('\n')}\nדוח יכול לפתוח פער גדול מעבר לסטופ. ההחלטה אם להיכנס או להחזיק דרכו היא שלך.\n\n${FOOTER}`]
}
