/** The honest three-part system status (UX review §2 issue 2, §5 "מודל סטטוס"): the service on the Mac (worker
 * heartbeat age), TWS (connected true / false / unknown) and market data (delay, as-of time, stale). Pure apart from
 * loadSystemBeat. Text is English i18n keys plus vars; a var may itself be a Line (a translated piece, e.g. a duration).
 *
 * Thresholds are kept in line with the watchdog that sends the Telegram alerts (supabase/functions/watchdog/logic.ts):
 * systemStatus.test.ts reads that file and fails when the numbers drift. The screen flags a missing report after 20 min
 * at any hour; Telegram waits 20 min in the session window (from 30 min before the open), 3 h at other weekday hours and
 * 24 h on weekends and holidays. The detail lines explain the difference so the screen and the messages agree. */
import { isDemo, supabase } from './data'
import { etDay, israelTime, phaseAt, zoneParts, ISRAEL_ZONE } from './marketClock'
import { HEARTBEAT_STALE_MIN, parseHeartbeat, type Db, type Heartbeat } from './sessionData'

// ------------------------------------------------------------------------------------------------ watchdog mirror

/** Same values as SILENT_SESSION_MIN / SILENT_WEEKDAY_MIN / SILENT_CLOSED_MIN / PRE_OPEN_WINDOW_MIN /
 * DISCONNECT_CONFIRM_MIN in supabase/functions/watchdog/logic.ts (checked by the test; that file cannot be imported here
 * because it uses Deno-style '.ts' import paths). */
export const WATCHDOG = Object.freeze({ sessionMin: 20, weekdayMin: 180, closedMin: 1440, preOpenMin: 30, disconnectMin: 10 })

export type AlertWindow = 'session' | 'weekday' | 'closed'

/** The watchdog's silence window at `now` (same rule as watchdog silenceWindow): session = from preOpenMin before the
 * open to the close; weekday = other hours of a session day; closed = weekend or NYSE holiday (ET day). */
export function alertWindow(now: number): { kind: AlertWindow; limitMin: number } {
  const ph = phaseAt(now)
  const s = ph.session
  if (s.openMin === null || s.closeMin === null) return { kind: 'closed', limitMin: WATCHDOG.closedMin }
  if (ph.minEt >= s.openMin - WATCHDOG.preOpenMin && ph.minEt < s.closeMin) return { kind: 'session', limitMin: WATCHDOG.sessionMin }
  return { kind: 'weekday', limitMin: WATCHDOG.weekdayMin }
}

// ------------------------------------------------------------------------------------------------ heartbeat

/** The heartbeat plus the fields parseHeartbeat does not read: `as_of` ('HH:MM' ET, newest bar) and `stale` (worker.py
 * heartbeat_row). */
export interface SystemBeat extends Heartbeat {
  asOf: string | null
  stale: boolean | null
  /** worker.py conn_state (#95): what is wrong with the connection and who has to act. Null when the worker does not
   * send it (before #95) or sends a value not in CONN_STATES. */
  conn: ConnState | null
  /** When `conn` last changed (ISO), or null. */
  connSince: string | null
}

/** The heartbeat's `conn` values (worker.py conn_state; first match wins there in the order live_account, tws_down,
 * ibkr_link, other_ip, no_slot, ok). */
export const CONN_STATES = Object.freeze(['ok', 'no_slot', 'tws_down', 'live_account', 'ibkr_link', 'other_ip'] as const)
export type ConnState = typeof CONN_STATES[number]

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export function parseSystemBeat(payload: unknown, createdAt: string | null = null): SystemBeat | null {
  const hb = parseHeartbeat(payload, createdAt)
  if (!hb) return null
  const p = payload as Record<string, unknown>
  return {
    ...hb,
    asOf: typeof p.as_of === 'string' && TIME_RE.test(p.as_of) ? p.as_of : null,
    stale: typeof p.stale === 'boolean' ? p.stale : null,
    conn: typeof p.conn === 'string' && (CONN_STATES as readonly string[]).includes(p.conn) ? p.conn as ConnState : null,
    connSince: typeof p.conn_since === 'string' && !Number.isNaN(Date.parse(p.conn_since)) ? p.conn_since : null,
  }
}

/** Result of one status check: `ok` false means the query itself failed (network, expired session), which says nothing
 * about the worker; `ok` true with beat null means there is no heartbeat row. */
export type BeatRead = { ok: true; beat: SystemBeat | null } | { ok: false }

/** The newest heartbeat row, with as_of and stale (same query as sessionData loadHeartbeat), telling a failed query apart
 * from a missing row. Demo mode (no db) reads as no row. Never throws. */
export async function readSystemBeat(db: Db | null = isDemo || !supabase ? null : supabase): Promise<BeatRead> {
  if (!db) return { ok: true, beat: null }
  try {
    const { data, error } = await db.from('market_signals').select('payload, created_at').eq('kind', 'heartbeat')
      .order('created_at', { ascending: false }).limit(1)
    if (error || !Array.isArray(data)) return { ok: false }
    if (!data.length) return { ok: true, beat: null }
    const r = data[0] as { payload?: unknown; created_at?: unknown }
    return { ok: true, beat: parseSystemBeat(r.payload, typeof r.created_at === 'string' ? r.created_at : null) }
  } catch {
    return { ok: false }
  }
}

/** The newest heartbeat, or null when there is none, in demo mode or on error. Never throws. */
export async function loadSystemBeat(db: Db | null = isDemo || !supabase ? null : supabase): Promise<SystemBeat | null> {
  const r = await readSystemBeat(db)
  return r.ok ? r.beat : null
}

// ------------------------------------------------------------------------------------------------ model

export type Vars = Record<string, string | number>
/** A translatable line. A var that is itself a Line is translated first and put in place. */
export interface Line { key: string; vars?: Record<string, string | number | Line> }
/** ok = ✓, warn = !, unknown = ? (always shown with text, never colour alone). */
export type Mark = 'ok' | 'warn' | 'unknown'
export const MARK_SYMBOL: Readonly<Record<Mark, string>> = Object.freeze({ ok: '✓', warn: '!', unknown: '?' })
export const MARK_LABEL: Readonly<Record<Mark, string>> = Object.freeze({ ok: 'OK', warn: 'Needs attention', unknown: 'Unknown' })

export type RowId = 'service' | 'tws' | 'data'
export interface StatusRow {
  id: RowId; label: string; mark: Mark; text: Line; detail: Line[]
  /** What to do about it, shown above the detail lines (TWS row, from `conn`). */
  todo?: Line
}

/** The TWS row for each `conn` state of a current report: its line, mark and what to do (null when nothing is). */
export const CONN_VIEW: Readonly<Record<ConnState, { mark: Mark; text: string; todo: string | null; note?: string }>> = Object.freeze({
  ok: { mark: 'ok', text: 'Connected', todo: null },
  no_slot: { mark: 'ok', text: 'Connected · some symbols wait for a request slot', todo: null, note: 'Fine: IBKR limits requests, so some symbols wait their turn. Nothing to do.' },
  tws_down: { mark: 'warn', text: 'Not connected', todo: 'Open TWS on the Mac and log in to the paper account.' },
  live_account: { mark: 'warn', text: 'Logged in to a real-money account', todo: 'The service does not work with a real-money account. Log out of TWS and log in to the paper account.' },
  ibkr_link: { mark: 'warn', text: 'Lost its link to IBKR', todo: "This is usually the internet. Check the Mac's connection; TWS reconnects by itself." },
  other_ip: { mark: 'warn', text: 'The IBKR account is open on another connection', todo: 'IBKR gives the data to another connection. Log out on the phone or the website, and check that the Mac is not connected through a hotspot or a VPN.' },
})

export type SystemStatusModel =
  | { kind: 'demo'; text: Line; unconfigured?: boolean }
  | { kind: 'loading'; text: Line }
  | { kind: 'status'; rows: StatusRow[]; summary: { mark: Mark; row: RowId | null; text: Line }; notice: Line | null }

export const ROW_LABELS: Readonly<Record<RowId, string>> = Object.freeze({ service: 'Service on the computer', tws: 'TWS', data: 'Market data' })

/** 'HH:MM' Israel, with 'DD.MM ' in front when it is not today in Israel (as the watchdog's israelStamp). */
export function israelStamp(iso: string, now: number): string {
  const t = zoneParts(Date.parse(iso), ISRAEL_ZONE)
  if (t.day === zoneParts(now, ISRAEL_ZONE).day) return t.time
  const [, mo, d] = t.day.split('-')
  return `${d}.${mo} ${t.time}`
}

/** '45 min' / '2 h 5 min' / '3 days 4 h' as a Line. */
export function durationLine(min: number): Line {
  const m = Math.max(0, Math.round(min))
  if (m < 60) return { key: '{m} min', vars: { m } }
  if (m < 2880) {
    const h = Math.floor(m / 60), r = m % 60
    return r ? { key: '{h} h {m} min', vars: { h, m: r } } : { key: '{h} h', vars: { h } }
  }
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60)
  return h ? { key: '{d} days {h} h', vars: { d, h } } : { key: '{d} days', vars: { d } }
}

const WINDOW_LINE: Readonly<Record<AlertWindow, string>> = Object.freeze({
  session: 'Now it is trading time: Telegram alerts after {limit} without a report.',
  weekday: 'Now it is a weekday outside trading: Telegram alerts after {limit} without a report.',
  closed: 'Now it is a weekend or market holiday: Telegram alerts after {limit} without a report.',
})

export interface StatusInput {
  beat: SystemBeat | null
  /** False until the first load finished. */
  loaded: boolean
  now: number
  demo: boolean
  /** A deployed build missing its Supabase settings, so the demo is not intended (data.ts unconfiguredDeploy). */
  unconfigured?: boolean
  /** True when the latest check could not reach the database: `beat` is then the last good report, not a new one. */
  checkFailed?: boolean
  /** Epoch ms of the last successful check, for the "could not check" line. */
  lastCheck?: number | null
}

export function systemStatus({ beat, loaded, now, demo, unconfigured = false, checkFailed = false, lastCheck = null }: StatusInput): SystemStatusModel {
  if (demo && unconfigured) return { kind: 'demo', unconfigured: true, text: { key: 'Not connected: this deployment is missing its database settings, so it shows sample data only. Nothing you enter is saved to your account.' } }
  if (demo) return { kind: 'demo', text: { key: 'Demo · sample data in this browser, no service or broker connection' } }
  if (!loaded) return { kind: 'loading', text: { key: 'Checking system status…' } }

  const win = alertWindow(now)
  const ageMin = beat ? Math.max(0, Math.floor((now - Date.parse(beat.at)) / 60_000)) : null
  // Same boundary as the watchdog (`ageMin > limit` is silent) and the SessionBar worker chip: exactly 20 min is still fresh.
  const fresh = ageMin != null && ageMin <= HEARTBEAT_STALE_MIN
  const stamp = beat ? israelStamp(beat.at, now) : null

  // 1. the service on the computer
  const rules: Line = {
    key: 'Telegram alerts when the service has not reported for {session} during trading (from {pre} before the open to the close), {weekday} at other weekday hours and {closed} on weekends and holidays.',
    vars: { session: durationLine(WATCHDOG.sessionMin), pre: durationLine(WATCHDOG.preOpenMin), weekday: durationLine(WATCHDOG.weekdayMin), closed: durationLine(WATCHDOG.closedMin) },
  }
  const serviceDetail: Line[] = [rules, { key: WINDOW_LINE[win.kind], vars: { limit: durationLine(win.limitMin) } }]
  if (beat && !fresh && ageMin != null) {
    serviceDetail.push(win.kind !== 'session' && ageMin <= win.limitMin
      ? { key: 'This screen flags a missing report after {n} min at any hour. Telegram waits longer outside trading, so no alert is expected yet.', vars: { n: HEARTBEAT_STALE_MIN } }
      : { key: 'The silence is longer than the alert limit, so a Telegram alert should have been sent.' })
  }
  const service: StatusRow = {
    id: 'service', label: ROW_LABELS.service, detail: serviceDetail,
    ...(!beat ? { mark: 'unknown' as const, text: { key: checkFailed ? 'Unknown' : 'No report from the service yet' } }
      : fresh ? { mark: 'ok' as const, text: { key: 'Running · last report {time}', vars: { time: stamp! } } }
        : { mark: 'warn' as const, text: { key: 'No report since {time} ({ago} ago)', vars: { time: stamp!, ago: durationLine(ageMin!) } } }),
  }

  // 2. TWS: only a fresh report says anything about now; null means unknown, never connected
  const twsRule: Line = { key: 'Telegram alerts on a TWS disconnect only during trading, once it has lasted {n} min.', vars: { n: WATCHDOG.disconnectMin } }
  const twsDetail: Line[] = [twsRule]
  let tws: StatusRow
  if (beat && !fresh && beat.conn) {
    tws = { id: 'tws', label: ROW_LABELS.tws, mark: 'unknown', detail: twsDetail,
      text: { key: 'Unknown · the last report ({time}) said: {state}', vars: { time: stamp!, state: { key: CONN_VIEW[beat.conn].text } } } }
  } else if (beat && fresh && beat.conn) {
    // worker #95: one word for what is wrong and who has to act; it replaces the connected/blocked reading.
    const v = CONN_VIEW[beat.conn]
    const detail: Line[] = []
    if (v.note) detail.push({ key: v.note })
    if (v.mark === 'warn' && beat.connSince) detail.push({ key: 'Since {time}', vars: { time: israelStamp(beat.connSince, now) } })
    if (beat.conn === 'tws_down' && win.kind !== 'session') detail.push({ key: 'Outside trading a nightly TWS restart is expected, so no alert is sent.' })
    tws = { id: 'tws', label: ROW_LABELS.tws, mark: v.mark, text: { key: v.text }, detail: [...detail, twsRule], ...(v.todo ? { todo: { key: v.todo } } : {}) }
  } else if (!beat || !fresh) {
    tws = { id: 'tws', label: ROW_LABELS.tws, mark: 'unknown', detail: twsDetail,
      text: !beat || beat.connected == null ? { key: 'Unknown' }
        : { key: beat.connected ? 'Unknown · the last report ({time}) said connected'
          : beat.blocked === true ? 'Unknown · the last report ({time}) said the account was open on another device'
            : 'Unknown · the last report ({time}) said disconnected', vars: { time: stamp! } } }
  } else if (beat.connected === true) {
    tws = { id: 'tws', label: ROW_LABELS.tws, mark: 'ok', text: { key: 'Connected' }, detail: twsDetail }
  } else if (beat.connected === false && beat.blocked === true) {
    // worker.py BLOCK: TWS runs, but IBKR gives the market data to another login of the same account.
    tws = { id: 'tws', label: ROW_LABELS.tws, mark: 'warn', text: { key: 'Blocked · the IBKR account is open on another device' },
      detail: [{ key: 'IBKR sends market data to one login at a time. Sign out of the account on the other device (TWS, the IBKR app or the website); the service checks again by itself (every minute during trading) and catches up.' }, twsRule] }
  } else if (beat.connected === false) {
    if (win.kind !== 'session') twsDetail.push({ key: 'Outside trading a nightly TWS restart is expected, so no alert is sent.' })
    tws = { id: 'tws', label: ROW_LABELS.tws, mark: 'warn', text: { key: 'Disconnected' }, detail: twsDetail }
  } else {
    tws = { id: 'tws', label: ROW_LABELS.tws, mark: 'unknown', text: { key: 'Unknown' }, detail: [{ key: 'The service did not report the TWS connection.' }, twsRule] }
  }

  // 3. market data
  const times = beat?.asOf ? (() => { try { return { et: beat.asOf!, israel: israelTime(etDay(Date.parse(beat.at)), beat.asOf!) } } catch { return null } })() : null
  const dataDetail: Line[] = [{ key: 'Market data reaches the service only around the session; outside it this row usually shows unknown.' }]
  let data: StatusRow
  if (!beat || !fresh) {
    data = { id: 'data', label: ROW_LABELS.data, mark: 'unknown', text: { key: 'Unknown · no current report from the service' }, detail: dataDetail }
  } else if (beat.connected === false) {
    // The worker sends stale=false while TWS is disconnected, but no new data arrives then: the as-of time is frozen.
    // Blocked (another login holds the data): certainly no data, so it is a warning even without an as-of time.
    const blocked = beat.blocked === true
    data = { id: 'data', label: ROW_LABELS.data, mark: times || blocked ? 'warn' : 'unknown', detail: dataDetail,
      text: times ? { key: blocked ? 'Paused · held by another login · last data {et} New York ({israel} Israel)' : 'Not up to date · last data {et} New York ({israel} Israel)', vars: times }
        : { key: blocked ? 'Paused · held by another login' : 'Unknown' } }
  } else if (beat.stale === true) {
    data = { id: 'data', label: ROW_LABELS.data, mark: 'warn', detail: dataDetail,
      text: times ? { key: 'Not up to date · last data {et} New York ({israel} Israel)', vars: times } : { key: 'Not up to date' } }
  } else if (!times) {
    data = { id: 'data', label: ROW_LABELS.data, mark: 'unknown', text: { key: 'Unknown' }, detail: dataDetail }
  } else if (beat.delayed === true) {
    const lagMin = beat.lagS != null && beat.lagS > 0 ? Math.round(beat.lagS / 60) : null
    data = { id: 'data', label: ROW_LABELS.data, mark: 'ok', detail: dataDetail,
      text: lagMin != null
        ? { key: 'Delayed about {min} min · as of {et} New York ({israel} Israel)', vars: { ...times, min: lagMin } }
        : { key: 'Delayed · as of {et} New York ({israel} Israel)', vars: times } }
  } else {
    data = { id: 'data', label: ROW_LABELS.data, mark: 'ok', detail: dataDetail, text: { key: 'As of {et} New York ({israel} Israel)', vars: times } }
  }

  const rows = [service, tws, data]
  // Outside the session window no market data is expected, so an unknown data row there is not a problem to headline.
  const counts = (r: StatusRow) => !(r.id === 'data' && r.mark === 'unknown' && win.kind !== 'session')
  const notice: Line | null = !checkFailed ? null
    : lastCheck != null ? { key: 'Could not check the status right now (last check {time})', vars: { time: israelStamp(new Date(lastCheck).toISOString(), now) } }
      : { key: 'Could not check the status right now' }
  const warn = rows.find(r => r.mark === 'warn')
  const unknown = rows.find(r => r.mark === 'unknown' && counts(r))
  const summary: { mark: Mark; row: RowId | null; text: Line } = warn ? { mark: 'warn', row: warn.id, text: warn.text }
    : notice ? { mark: 'unknown', row: null, text: notice }
      : unknown ? { mark: 'unknown', row: unknown.id, text: unknown.text }
        : { mark: 'ok', row: null, text: { key: 'System OK · last report {time}', vars: { time: stamp ?? '' } } }
  return { kind: 'status', rows, summary, notice }
}

/** Every key the model can emit (for Hebrew coverage). */
export const STATUS_KEYS: readonly string[] = Object.freeze([
  'Demo · sample data in this browser, no service or broker connection', 'Checking system status…',
  ...Object.values(ROW_LABELS), ...Object.values(MARK_LABEL), ...Object.values(WINDOW_LINE),
  '{m} min', '{h} h {m} min', '{h} h', '{d} days {h} h', '{d} days',
  'Telegram alerts when the service has not reported for {session} during trading (from {pre} before the open to the close), {weekday} at other weekday hours and {closed} on weekends and holidays.',
  'This screen flags a missing report after {n} min at any hour. Telegram waits longer outside trading, so no alert is expected yet.',
  'The silence is longer than the alert limit, so a Telegram alert should have been sent.',
  'No report from the service yet', 'Running · last report {time}', 'No report since {time} ({ago} ago)',
  'Telegram alerts on a TWS disconnect only during trading, once it has lasted {n} min.',
  'Unknown', 'Unknown · the last report ({time}) said connected', 'Unknown · the last report ({time}) said disconnected',
  'Unknown · the last report ({time}) said the account was open on another device',
  'Blocked · the IBKR account is open on another device',
  'IBKR sends market data to one login at a time. Sign out of the account on the other device (TWS, the IBKR app or the website); the service checks again by itself (every minute during trading) and catches up.',
  'Paused · held by another login · last data {et} New York ({israel} Israel)', 'Paused · held by another login',
  'Connected', 'Disconnected', 'Outside trading a nightly TWS restart is expected, so no alert is sent.', 'The service did not report the TWS connection.',
  'Market data reaches the service only around the session; outside it this row usually shows unknown.',
  'Unknown · no current report from the service', 'Not up to date · last data {et} New York ({israel} Israel)', 'Not up to date',
  'Delayed about {min} min · as of {et} New York ({israel} Israel)', 'Delayed · as of {et} New York ({israel} Israel)',
  'As of {et} New York ({israel} Israel)', 'System OK · last report {time}',
  ...new Set(Object.values(CONN_VIEW).flatMap(v => [v.text, v.todo, v.note].filter((k): k is string => !!k))),
  'Since {time}', 'Unknown · the last report ({time}) said: {state}',
  'Could not check the status right now (last check {time})', 'Could not check the status right now',
])
