// Worker watchdog logic (audit reliability finding 1). Pure: no Deno APIs, no wall clock; index.ts passes `now`, so
// vitest runs this file. It decides whether the IBKR worker on the Mac is alive from its newest heartbeat row
// (market_signals kind 'heartbeat', written through ingest by worker.py heartbeat_row) and whether a Telegram message is
// due. One message when the worker goes bad (silent or TWS disconnected), one when it is back; nothing in between.
import { calendarKnown, etDay, etInstant, isSessionDay, ISRAEL_ZONE, phaseAt, sessionInfo, zoneParts } from '../_shared/scan/marketClock.ts'

/** Minimum length of LT_CRON_SECRET (as in long-term). */
export const MIN_SECRET = 24
/** Silence limits in minutes: in the session window, on other weekday hours, on weekends and holidays. */
export const SILENT_SESSION_MIN = 20
export const SILENT_WEEKDAY_MIN = 180
export const SILENT_CLOSED_MIN = 1440
/** The session window starts this long before the open (the worker's pre-open jobs). */
export const PRE_OPEN_WINDOW_MIN = 30
/** A TWS disconnect must last this long (first disconnected beat → now) before 'down' is sent, so a flapping link
 * (connected false/true across 5-minute cycles) sends nothing (A: a short blip is not worth a message). */
export const DISCONNECT_CONFIRM_MIN = 10

export type WatchStatus = 'ok' | 'silent' | 'disconnected'

/** The worker's connection state (heartbeat `conn`, worker.py conn_state; first match wins there). ok and no_slot are
 * fine (no_slot: symbols waited for a request slot); the other four are a cause with one thing for the user to do. */
export const CONN_STATES = ['ok', 'no_slot', 'tws_down', 'live_account', 'ibkr_link', 'other_ip'] as const
export type Conn = typeof CONN_STATES[number]
export type Cause = Exclude<Conn, 'ok' | 'no_slot'>

/** The newest heartbeat, reduced to what the watchdog needs. */
export interface Beat {
  at: string                   // the row's created_at, else the worker's own `at`
  connected: boolean | null    // payload.connected (TWS connected, its link to IBKR up, and the data not held elsewhere)
  blocked?: boolean            // payload.blocked: another IBKR login holds the market data (worker.py BLOCK)
  liveAccount?: boolean        // payload.live_account: the worker refused TWS because it is logged in to a live account
                               // (paper only); then connected and blocked are both false
  conn?: Conn                  // payload.conn, when the worker sends one we know
  connSince?: string           // payload.conn_since: when conn last changed (the worker's ET time)
}

/** The stored state (table worker_watchdog, one row). */
export interface WatchState {
  status: WatchStatus
  since: string | null         // when the current bad state started (the last beat for silent); when ok, the first
                               // beat of a disconnect not yet confirmed (DISCONNECT_CONFIRM_MIN), else null
  lastSent: string | null      // when the last message went out
  lastBeatAt: string | null    // newest heartbeat seen (heartbeat rows are pruned after 3 days by ingest)
}

export const INITIAL_STATE: WatchState = { status: 'ok', since: null, lastSent: null, lastBeatAt: null }

// ------------------------------------------------------------------------------------------------ auth

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export type AuthResult = { ok: true } | { ok: false; status: 401 | 500; error: string }

/** Only pg_cron may call: x-cron-secret must equal LT_CRON_SECRET (≥ 24 chars). The error never carries the value. */
export function authorize(header: string | null, secret: string | undefined): AuthResult {
  if (typeof secret !== 'string' || secret.length < MIN_SECRET) return { ok: false, status: 500, error: 'LT_CRON_SECRET is not set (min 24 chars)' }
  if (header == null || !safeEqual(header, secret)) return { ok: false, status: 401, error: 'Unauthorized' }
  return { ok: true }
}

// ------------------------------------------------------------------------------------------------ heartbeat

const okTime = (x: unknown): string | null => (typeof x === 'string' && Number.isFinite(Date.parse(x)) ? x : null)

/** A heartbeat row's payload and created_at (same rules as the app's parseHeartbeat). Null when unusable. */
export function parseBeat(payload: unknown, createdAt: unknown): Beat | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const p = payload as Record<string, unknown>
  const at = okTime(createdAt) ?? okTime(p.at)
  if (!at) return null
  // conn_since only with a conn we know (qa 1), and never after the beat itself: a Mac clock running ahead (qa G)
  const conn = (CONN_STATES as readonly unknown[]).includes(p.conn) ? p.conn as Conn : null
  const since = conn ? okTime(p.conn_since) : null
  const connSince = since == null ? null : Date.parse(since) > Date.parse(at) ? at : since
  return {
    at, connected: typeof p.connected === 'boolean' ? p.connected : null,
    ...(p.blocked === true ? { blocked: true } : {}), ...(p.live_account === true ? { liveAccount: true } : {}),
    ...(conn ? { conn } : {}),
    ...(connSince ? { connSince } : {}),
  }
}

/** What is wrong with the connection, or null when nothing is. The worker's `conn` decides when it sent one; an older
 * worker's flags otherwise (live_account, then blocked, then connected=false read as TWS down). */
export function causeOf(beat: Beat | null): Cause | null {
  if (!beat) return null
  if (beat.conn) return beat.conn === 'ok' || beat.conn === 'no_slot' ? null : beat.conn
  if (beat.liveAccount) return 'live_account'
  if (beat.connected === false) return beat.blocked ? 'other_ip' : 'tws_down'
  return null
}

/** A stored state row (snake_case) → WatchState; anything unusable → INITIAL_STATE. */
export function parseState(row: unknown): WatchState {
  if (!row || typeof row !== 'object') return INITIAL_STATE
  const r = row as Record<string, unknown>
  const status = r.status === 'silent' || r.status === 'disconnected' ? r.status : 'ok'
  return { status, since: okTime(r.since), lastSent: okTime(r.last_sent), lastBeatAt: okTime(r.last_beat_at) }
}

export interface Window {
  /** 'session' = from PRE_OPEN_WINDOW_MIN before the open to the close; 'weekday' = other hours of a session day;
   * 'closed' = weekend or NYSE holiday (ET day). */
  kind: 'session' | 'weekday' | 'closed'
  limitMin: number
}

/** How long the worker may be silent at `now` (NYSE calendar, ET day). */
export function silenceWindow(now: number): Window {
  const ph = phaseAt(now)
  const s = ph.session
  if (s.openMin === null || s.closeMin === null) return { kind: 'closed', limitMin: SILENT_CLOSED_MIN }
  if (ph.minEt >= s.openMin - PRE_OPEN_WINDOW_MIN && ph.minEt < s.closeMin) return { kind: 'session', limitMin: SILENT_SESSION_MIN }
  return { kind: 'weekday', limitMin: SILENT_WEEKDAY_MIN }
}

export interface Check {
  status: WatchStatus
  window: Window
  /** Newest beat time known (from the row, else from the stored state). */
  beatAt: string | null
  /** Whole minutes since beatAt; null when no beat was ever seen. */
  ageMin: number | null
}

/** The worker's status now. Silent: no beat for longer than the window's limit (or none ever seen); once silent, it stays
 * silent until a beat newer than the last one seen arrives, so a longer limit (the close, the weekend) does not turn the
 * same old beat into a false "back". Disconnected: the newest beat has a cause (causeOf: the worker's conn, else the
 * older flags). A disconnected beat raises an alert only in the session window (A: TWS restarts
 * itself every night and IBKR has weekend maintenance); outside it an already-open 'disconnected' stays open, so a quiet
 * evening does not send a false "back". A live-account refusal (worker: paper only) counts in any window: it is the
 * user's own login, not a nightly restart, and it stays until TWS is logged in again with the paper user. */
export function classify(beat: Beat | null, prev: WatchState, now: number): Check {
  const window = silenceWindow(now)
  const beatAt = newest(beat?.at ?? null, prev.lastBeatAt)
  const ageMin = beatAt == null ? null : Math.max(0, Math.floor((now - Date.parse(beatAt)) / 60_000))
  const fresh = beat != null && beat.at === beatAt
  let status: WatchStatus = 'ok'
  const staleSincePrev = prev.status === 'silent' && !newerThan(beatAt, prev.lastBeatAt ?? prev.since)
  if (ageMin == null || ageMin > window.limitMin || staleSincePrev) status = 'silent'
  else {
    const cause = fresh ? causeOf(beat) : null
    if (cause && (window.kind === 'session' || prev.status === 'disconnected' || cause === 'live_account')) status = 'disconnected'
  }
  return { status, window, beatAt, ageMin }
}

/** True when `a` is a time strictly after `b` (any time is newer than none). */
function newerThan(a: string | null, b: string | null): boolean {
  if (a == null) return false
  if (b == null) return true
  return Date.parse(a) > Date.parse(b)
}

function newest(a: string | null, b: string | null): string | null {
  if (a == null) return b
  if (b == null) return a
  return Date.parse(a) >= Date.parse(b) ? a : b
}

// ------------------------------------------------------------------------------------------------ decision

export interface Decision {
  /** 'down' on ok → bad, 'back' on bad → ok, null otherwise. */
  send: 'down' | 'back' | null
  text: string | null
  /** The state to store; when a send fails, index.ts stores nothing so the next run tries again. */
  next: WatchState
  check: Check
}

export function decide(beat: Beat | null, prev: WatchState, now: number): Decision {
  const check = classify(beat, prev, now)
  const nowIso = new Date(now).toISOString()
  const base = { ...prev, lastBeatAt: check.beatAt }
  if (check.status === 'ok') {
    if (prev.status === 'ok') return { send: null, text: null, next: { ...base, since: null }, check }
    return {
      send: 'back', text: backMessage(prev, check, now),
      next: { ...base, status: 'ok', since: null, lastSent: nowIso }, check,
    }
  }
  if (prev.status !== 'ok') {
    // still bad (perhaps silent after disconnected): keep the start time, send nothing
    return { send: null, text: null, next: { ...base, status: check.status, since: prev.since ?? check.beatAt }, check }
  }
  if (check.status === 'disconnected') {
    // hysteresis: wait until the disconnect has lasted DISCONNECT_CONFIRM_MIN, counted from the start already pending
    // (kept while the cause flips: each flip moves conn_since, qa D), else from when the worker says the state began
    // (conn_since: a state that began at night counts in full once the window opens), else from this beat; a good beat
    // in between clears it
    const pending = prev.since ?? beat?.connSince ?? beat?.at ?? nowIso
    const cause = causeOf(beat)
    // A live-account refusal is the worker's own decision, not a flaky link: no reason to wait before telling the user.
    if (cause !== 'live_account' && now - Date.parse(pending) < DISCONNECT_CONFIRM_MIN * 60_000) {
      return { send: null, text: null, next: { ...base, status: 'ok', since: pending }, check }
    }
    return {
      send: 'down', text: downMessage(check, pending, now, cause),
      next: { ...base, status: 'disconnected', since: pending, lastSent: nowIso }, check,
    }
  }
  const since = check.beatAt
  return {
    send: 'down', text: downMessage(check, since, now),
    next: { ...base, status: check.status, since, lastSent: nowIso }, check,
  }
}

// ------------------------------------------------------------------------------------------------ messages

/** 'HH:MM' Israel time, with 'DD.MM ' in front when it is not the same Israel day as `now`. */
export function israelStamp(iso: string, now: number): string {
  const t = zoneParts(Date.parse(iso), ISRAEL_ZONE)
  const today = zoneParts(now, ISRAEL_ZONE).day
  if (t.day === today) return t.time
  const [, mo, d] = t.day.split('-')
  return `${d}.${mo} ${t.time}`
}

/** '45 דק׳' / '2 שע׳ ו-5 דק׳' / '3 ימים ו-4 שע׳'. */
export function durationHe(min: number): string {
  const m = Math.max(0, Math.round(min))
  if (m < 60) return `${m} דק׳`
  if (m < 2880) {
    const h = Math.floor(m / 60), r = m % 60
    return r ? `${h} שע׳ ו-${r} דק׳` : `${h} שע׳`
  }
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60)
  return h ? `${d} ימים ו-${h} שע׳` : `${d} ימים`
}

const WINDOW_HE: Record<Window['kind'], string> = {
  session: 'בזמן המסחר',
  weekday: 'ביום מסחר',
  closed: 'ביום ללא מסחר',
}

/** Per cause: the title and the one thing to do, worded as the site's status panel (apps/web i18n, PR #97). */
export const CAUSE_HE: Record<Cause, { title: string; todo: string }> = {
  tws_down: { title: 'לא מחובר', todo: 'פתח את TWS במק והתחבר לחשבון הדמו (paper).' },
  live_account: { title: 'מחובר לחשבון אמיתי', todo: 'השירות לא עובד מול חשבון אמיתי. התנתק מ־TWS והתחבר לחשבון הדמו (paper).' },
  ibkr_link: { title: 'איבד את הקשר ל־IBKR', todo: 'בדרך כלל זו בעיה באינטרנט. בדוק את החיבור של המק. TWS מתחבר מחדש לבד.' },
  other_ip: { title: 'חשבון IBKR פתוח בחיבור אחר', todo: 'IBKR נותן את הנתונים לחיבור אחר. התנתק בטלפון או באתר, ובדוק שהמק לא מחובר דרך נקודה חמה או VPN.' },
}

export const SILENT_TODO = 'העֵר את המק, בדוק שהוא מחובר לרשת ושה־worker רץ.'

export function downMessage(check: Check, since: string | null, now: number, cause: Cause | null = null): string {
  if (check.status === 'disconnected') {
    const c = CAUSE_HE[cause ?? 'tws_down']
    return [
      `${cause === 'live_account' ? '⛔' : '⚠️'} <b>TOLEDO TRADING TEAM</b>: TWS: ${c.title} מאז ${since ? israelStamp(since, now) : 'עכשיו'} (שעון ישראל).`,
      'אין נתונים חדשים ולא יגיעו התראות תוכנית עד שזה יסתדר.',
      `מה לעשות: ${c.todo}`,
    ].join('\n')
  }
  const first = since == null
    ? '⚠️ <b>TOLEDO TRADING TEAM</b>: אין אף סימן חיים מה-worker ב-Supabase.'
    : `⚠️ <b>TOLEDO TRADING TEAM</b>: ה-worker שותק מאז ${israelStamp(since, now)} (שעון ישראל), כבר ${durationHe(check.ageMin ?? 0)}.`
  return [
    first,
    `המגבלה ${WINDOW_HE[check.window.kind]} היא ${durationHe(check.window.limitMin)} בלי סימן חיים. אין נתונים חדשים ולא יגיעו התראות תוכנית.`,
    `מה לעשות: ${SILENT_TODO}`,
  ].join('\n')
}

export function backMessage(prev: WatchState, check: Check, now: number): string {
  const what = prev.status === 'disconnected' ? 'TWS מחובר שוב ל-IBKR' : 'ה-worker חזר לשלוח סימני חיים'
  const at = israelStamp(check.beatAt ?? new Date(now).toISOString(), now)
  const lasted = prev.since ? ` אחרי ${durationHe((now - Date.parse(prev.since)) / 60_000)}` : ''
  return `✅ <b>TOLEDO TRADING TEAM</b>: ${what}${lasted}. סימן חיים אחרון: ${at} (שעון ישראל).`
}

// ------------------------------------------------------------------------------------------------ after-close scan

/** The worker runs the after-close scan 30 minutes after the close (16:30 ET on a full day). Past this many minutes
 * after the close with no daily_scan row for the day, the scan is late (audit DI-7: it arrived at 20:13 ET, 07:05 the
 * next morning, and the Monday after a half day, with no message). */
export const SCAN_DUE_AFTER_CLOSE_MIN = 75

/** The ET session day whose after-close scan should be in at `now`, or null (no session today, before the deadline,
 * or outside the calendar). After midnight ET the day has passed: one alert per day, sent on that day. */
export function dueScanDay(now: number): string | null {
  const day = etDay(now)
  if (!calendarKnown(day) || !isSessionDay(day)) return null
  const closeEt = sessionInfo(day).closeEt
  if (!closeEt) return null
  return now >= etInstant(day, closeEt) + SCAN_DUE_AFTER_CLOSE_MIN * 60_000 ? day : null
}

export interface ScanDecision {
  /** The day to alert about, or null when nothing is due. */
  day: string | null
  text: string | null
}

/** One Telegram message per session day whose after-close scan is missing past the deadline. `latestScanDay` is the
 * newest daily_scan trading_day; `alertedDay` the day already alerted (worker_watchdog.scan_alerted_day). */
export function scanDecision(now: number, latestScanDay: string | null, alertedDay: string | null): ScanDecision {
  const due = dueScanDay(now)
  if (!due || (latestScanDay != null && latestScanDay >= due) || alertedDay === due) return { day: null, text: null }
  return { day: due, text: scanLateMessage(due, now) }
}

export function scanLateMessage(day: string, now: number): string {
  const [, mo, d] = day.split('-')
  return [
    `⚠️ <b>TOLEDO TRADING TEAM</b>: סריקת אחרי הסגירה של ${d}.${mo} לא הגיעה (בדיקה ב-${israelStamp(new Date(now).toISOString(), now)} שעון ישראל).`,
    'בלי הסריקה לא תגיע הודעת הסגירה ותוכנית המחר תיבנה על נתונים חסרים. כדאי לבדוק שה-Mac ער, ש-TWS מחובר ושה-worker רץ.',
  ].join('\n')
}
