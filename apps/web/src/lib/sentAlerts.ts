/** "Alerts sent": the Telegram alerts the day-plan function recorded in plan_alerts, and the watchdog's state
 * (worker_watchdog). Read-only; both tables are readable by a signed-in user once the backend migration
 * 20261214120000_alerts_read_policies.sql is applied (PR #23). Before that a read returns no rows or a permission error,
 * and the screen says so instead of failing.
 *
 * plan_alerts (plan_key, event, trading_day, sent_at), kept 30 days:
 *   <day>:<strategy>:<SYMBOL>:<side>:<n>  event setup | update:<price> | limit | triggered | stopped | target | eod | expired
 *   preopen:<day>                         event plan     (the pre-open plan message)
 *   eod:<day>                             event summary  (the end-of-day summary)
 *   loss:<day>                            event 75 | 100 (daily loss limit, PR #22)
 *   earn:<day>:<SYMBOL>                   event warn     (an earnings report may fall inside the hold, PR #25)
 *   msg:<day>:<n>                         event msg      (the daily message cap slots: not alerts, counted only) */
import { isDemo, supabase } from './data'
import { PLAN_STRATEGIES, type PlanStrategy } from './planTypes'
import type { Db } from './sessionData'

export type AlertKind = 'setup' | 'update' | 'limit' | 'triggered' | 'stopped' | 'target' | 'eod' | 'expired' | 'preopen' | 'summary' | 'loss' | 'earnings' | 'other'

export interface SentAlert {
  key: string
  event: string
  day: string
  sentAt: string | null
  kind: AlertKind
  symbol: string | null
  strategy: PlanStrategy | null
  side: 'long' | 'short' | null
  /** update: the new entry price; loss: the share of the limit (75 or 100). */
  value: number | null
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const PLAN_EVENTS: readonly AlertKind[] = ['setup', 'limit', 'triggered', 'stopped', 'target', 'eod', 'expired']

/** One plan_alerts row → an alert, or null for a message-cap slot (event 'msg') or a malformed row. */
export function parseAlertRow(r: unknown): SentAlert | null {
  if (!r || typeof r !== 'object') return null
  const o = r as Record<string, unknown>
  if (typeof o.plan_key !== 'string' || typeof o.event !== 'string' || typeof o.trading_day !== 'string' || !DAY.test(o.trading_day)) return null
  if (o.event === 'msg') return null
  const sentAt = typeof o.sent_at === 'string' && Number.isFinite(Date.parse(o.sent_at)) ? o.sent_at : null
  const base = { key: o.plan_key, event: o.event, day: o.trading_day, sentAt, symbol: null, strategy: null, side: null, value: null }
  const parts = o.plan_key.split(':')
  if (parts[0] === 'preopen') return { ...base, kind: 'preopen' }
  if (parts[0] === 'eod') return { ...base, kind: 'summary' }
  if (parts[0] === 'earn') return { ...base, kind: 'earnings', symbol: parts[2] || null }
  if (parts[0] === 'loss') { const v = Number(o.event); return { ...base, kind: 'loss', value: Number.isFinite(v) ? v : null } }
  if (parts.length >= 4 && DAY.test(parts[0])) {
    const strategy = parts[1] in PLAN_STRATEGIES ? parts[1] as PlanStrategy : null
    const side: SentAlert['side'] = parts[3] === 'long' || parts[3] === 'short' ? parts[3] : null
    const plan = { ...base, symbol: parts[2] || null, strategy, side }
    if (o.event.startsWith('update:')) { const v = Number(o.event.slice(7)); return { ...plan, kind: 'update', value: Number.isFinite(v) ? v : null } }
    if ((PLAN_EVENTS as readonly string[]).includes(o.event)) return { ...plan, kind: o.event as AlertKind }
    return { ...plan, kind: 'other' }
  }
  return { ...base, kind: 'other' }
}

/** Message-cap slots used per day (event 'msg'). */
export function messagesByDay(rows: readonly unknown[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const r of rows) {
    const o = r as Record<string, unknown> | null
    if (o && o.event === 'msg' && typeof o.trading_day === 'string') m.set(o.trading_day, (m.get(o.trading_day) ?? 0) + 1)
  }
  return m
}

export interface AlertDay { day: string; alerts: SentAlert[]; messages: number }

/** Newest day first; within a day, newest first (rows without a time last). */
export function groupByDay(alerts: readonly SentAlert[], messages: Map<string, number>): AlertDay[] {
  const days = new Map<string, SentAlert[]>()
  for (const a of alerts) days.set(a.day, [...(days.get(a.day) ?? []), a])
  for (const d of messages.keys()) if (!days.has(d)) days.set(d, [])
  return [...days.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([day, list]) => ({
    day, messages: messages.get(day) ?? 0,
    alerts: [...list].sort((a, b) => (b.sentAt ?? '').localeCompare(a.sentAt ?? '')),
  }))
}

export type WatchdogStatus = 'ok' | 'silent' | 'disconnected'
export interface WatchdogState { status: WatchdogStatus | null; since: string | null; lastSent: string | null; lastBeatAt: string | null; checkedAt: string | null }

const ts = (x: unknown) => (typeof x === 'string' && Number.isFinite(Date.parse(x)) ? x : null)

export function parseWatchdog(r: unknown): WatchdogState | null {
  if (!r || typeof r !== 'object') return null
  const o = r as Record<string, unknown>
  const status = o.status === 'ok' || o.status === 'silent' || o.status === 'disconnected' ? o.status : null
  return { status, since: ts(o.since), lastSent: ts(o.last_sent), lastBeatAt: ts(o.last_beat_at), checkedAt: ts(o.checked_at) }
}

/** demo: no database. denied: the read was refused (the migration is not applied). error: any other failure. ok: rows
 * read, possibly none (before the migration an RLS table without a read policy also reads as no rows). */
export type AlertsRead =
  | { state: 'demo' }
  | { state: 'denied' }
  | { state: 'error'; message: string }
  | { state: 'ok'; days: AlertDay[]; total: number; watchdog: WatchdogState | null }

const denied = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === '42501' || /permission denied/i.test(e.message ?? ''))

/** Rows read per query. The alerts query leaves out the message-cap slots so they cannot crowd older alerts out of it;
 * the slots are read on their own (at most DAILY_MESSAGE_CAP 30 a day × 30 days kept = 900 rows, under the limit). */
const ROW_LIMIT = 1000

/** Reads the last 30 days of plan_alerts (alerts and message-cap slots apart) and the watchdog row. Never throws. A
 * failed slot read only hides the per-day message counts. */
export async function loadSentAlerts(db: Db | null = isDemo || !supabase ? null : supabase): Promise<AlertsRead> {
  if (!db) return { state: 'demo' }
  try {
    const [alerts, slots, dog] = await Promise.all([
      db.from('plan_alerts').select('plan_key, event, trading_day, sent_at').neq('event', 'msg').order('sent_at', { ascending: false }).limit(ROW_LIMIT),
      db.from('plan_alerts').select('event, trading_day').eq('event', 'msg').order('trading_day', { ascending: false }).limit(ROW_LIMIT),
      db.from('worker_watchdog').select('status, since, last_sent, last_beat_at, checked_at').limit(1),
    ])
    if (alerts.error) return denied(alerts.error) ? { state: 'denied' } : { state: 'error', message: alerts.error.message }
    const rows = Array.isArray(alerts.data) ? alerts.data : []
    const parsed = rows.map(parseAlertRow).filter((a): a is SentAlert => a != null)
    const watchdog = !dog.error && Array.isArray(dog.data) && dog.data.length ? parseWatchdog(dog.data[0]) : null
    const slotRows = !slots.error && Array.isArray(slots.data) ? slots.data : []
    return { state: 'ok', days: groupByDay(parsed, messagesByDay(slotRows)), total: parsed.length, watchdog }
  } catch (x) {
    return { state: 'error', message: (x as Error).message || 'Failed to fetch' }
  }
}

/** The English i18n key that names an alert kind. */
export const KIND_LABEL: Readonly<Record<AlertKind, string>> = Object.freeze({
  setup: 'New setup', update: 'Entry updated', limit: 'Blocked by a risk limit', triggered: 'Triggered', stopped: 'Stopped out',
  target: 'Target reached', eod: 'Closed at end of day', expired: 'Expired', preopen: 'Pre-open plan', summary: 'End-of-day summary',
  loss: 'Daily loss limit', earnings: 'Earnings report warning', other: 'Other alert',
})

/** The English i18n key for the watchdog's status (the Alerts page and /today). */
export const WATCHDOG_TEXT: Readonly<Record<WatchdogStatus, string>> = Object.freeze({
  ok: 'OK: the service reports on time',
  silent: 'Alerting: the service stopped reporting',
  disconnected: 'Alerting: TWS is disconnected',
})

/** The alerts of one trading day (New York, as plan_alerts.trading_day): how many, and the newest three. Null when the
 * alerts were not read (demo, no permission, error). */
export function todayAlerts(read: AlertsRead, day: string): { count: number; latest: SentAlert[]; watchdog: WatchdogState | null } | null {
  if (read.state !== 'ok') return null
  const alerts = read.days.find(d => d.day === day)?.alerts ?? []
  const latest = [...alerts].sort((a, b) => (b.sentAt ?? '').localeCompare(a.sentAt ?? '')).slice(0, 3)
  return { count: alerts.length, latest, watchdog: read.watchdog }
}
