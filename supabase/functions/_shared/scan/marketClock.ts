// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** NYSE session calendar and clock: the one calendar for the day-trading plan and the long-term planner.
 * Pure (synced to Deno): no React, i18n, storage, imports or wall clock; callers pass `now`.
 * Days are ET trading days 'YYYY-MM-DD'; times are 'HH:MM' wall-clock times. Holiday and early-close names are English
 * i18n keys, not finished text.
 * Time zones come from Intl ('America/New_York', 'Asia/Jerusalem'), never fixed offsets: the US and Israel change DST
 * on different dates, so 09:30 NY is 15:30 Israel in the gap weeks (e.g. 2026-03-08…26, 2026-10-25…31) and 16:30
 * otherwise.
 * Built-in calendar: 2026–2027 only. Other years fall back to "every weekday is a full session" with `covered:false`
 * (A); callers show a warning. Unscheduled closures (e.g. a national day of mourning) cannot be known in advance. */

export const ET_ZONE = 'America/New_York'
export const ISRAEL_ZONE = 'Asia/Jerusalem'
export const REGULAR_OPEN_ET = '09:30'
export const REGULAR_CLOSE_ET = '16:00'
export const EARLY_CLOSE_ET = '13:00'
/** Minutes before the close by which same-day plans are flat: 15:55, or 12:55 on early-close days.
 * Course: exit in the last 5 minutes, reversals@05:08-05:18; gaps@06:37-06:44. */
export const EXIT_BEFORE_CLOSE_MIN = 5
export const CALENDAR_YEARS: readonly number[] = Object.freeze([2026, 2027])

/** Full-day NYSE closures (NYSE Rule 7.2): New Year's, MLK, Presidents', Good Friday, Memorial, Juneteenth,
 * Independence, Labor, Thanksgiving, Christmas. A Saturday holiday closes the Friday before, except New Year's Day
 * (so 2027-12-31 is a full session); a Sunday holiday closes the Monday after.
 * Derived from the rules and NYSE's published list (A: re-check on nyse.com before 2027). */
export const NYSE_CLOSED: Readonly<Record<string, string>> = Object.freeze({
  '2026-01-01': "New Year's Day",
  '2026-01-19': 'Martin Luther King Jr. Day',
  '2026-02-16': "Presidents' Day",
  '2026-04-03': 'Good Friday',
  '2026-05-25': 'Memorial Day',
  '2026-06-19': 'Juneteenth',
  '2026-07-03': 'Independence Day',          // Sat 07-04 → Fri
  '2026-09-07': 'Labor Day',
  '2026-11-26': 'Thanksgiving',
  '2026-12-25': 'Christmas',
  '2027-01-01': "New Year's Day",
  '2027-01-18': 'Martin Luther King Jr. Day',
  '2027-02-15': "Presidents' Day",
  '2027-03-26': 'Good Friday',
  '2027-05-31': 'Memorial Day',
  '2027-06-18': 'Juneteenth',                // Sat 06-19 → Fri
  '2027-07-05': 'Independence Day',          // Sun 07-04 → Mon
  '2027-09-06': 'Labor Day',
  '2027-11-25': 'Thanksgiving',
  '2027-12-24': 'Christmas',                 // Sat 12-25 → Fri
})

/** 13:00 ET closes: the day before Independence Day, the day after Thanksgiving and Christmas Eve, each only when it is a
 * weekday session. 2026-07-02 is a full session (07-03 is the observed holiday, as in 2015 and 2020); 2027 has no
 * July or Christmas Eve early close (07-03 is a Saturday, 12-24 is the observed holiday). */
export const NYSE_EARLY: Readonly<Record<string, string>> = Object.freeze({
  '2026-11-27': 'Day after Thanksgiving',
  '2026-12-24': 'Christmas Eve',
  '2027-11-26': 'Day after Thanksgiving',
})

export interface NyseCalendar {
  v: 1; tz: string; years: readonly number[]; open: string; close: string; earlyClose: string
  closed: Readonly<Record<string, string>>; early: Readonly<Record<string, string>>
}

/** JSON-friendly copy of the calendar, for worker/ibkr/nyse_calendar.json (`JSON.stringify(NYSE_CALENDAR)`). */
export const NYSE_CALENDAR: NyseCalendar = Object.freeze({
  v: 1, tz: ET_ZONE, years: CALENDAR_YEARS, open: REGULAR_OPEN_ET, close: REGULAR_CLOSE_ET, earlyClose: EARLY_CLOSE_ET,
  closed: NYSE_CLOSED, early: NYSE_EARLY,
})

export interface SessionInfo {
  day: string
  open: boolean                 // a regular NYSE session takes place that day
  early: boolean                // 13:00 ET close
  covered: boolean              // the year is in the built-in calendar; false → weekday-only fallback (A)
  weekend: boolean
  holiday: string | null        // English key, e.g. 'Christmas'; null on sessions, weekends and uncovered years
  earlyReason: string | null    // English key, e.g. 'Day after Thanksgiving'
  openEt: string | null         // '09:30'; null when closed
  closeEt: string | null        // '16:00' or '13:00'; null when closed
  openMin: number | null        // minutes after ET midnight: 570
  closeMin: number | null       // 960 or 780
  sessionMin: number            // 390, 210 on early closes, 0 when closed
  openIsrael: string | null     // '16:30' or '15:30' in the DST gap weeks
  closeIsrael: string | null    // '23:00', '22:00', or '20:00'/'19:00' on early closes
}

export type MarketPhase = 'pre' | 'open' | 'post' | 'closed'

export interface ZoneParts {
  day: string                   // wall-clock date in the zone
  time: string                  // 'HH:MM'
  min: number                   // minutes after midnight in the zone
  sec: number
  weekday: number               // 0 = Sunday … 6 = Saturday
}

export interface NextEvent {
  kind: 'open' | 'close'
  day: string                   // ET session day of the event
  et: string                    // 'HH:MM' ET
  israel: string                // 'HH:MM' Israel
  at: number                    // epoch ms
  inMin: number                 // whole minutes until the event, rounded up, never negative
}

export interface PhaseInfo {
  phase: MarketPhase            // closed = no session on this ET day (weekend or holiday); pre runs from ET midnight (A)
  day: string                   // ET day of `now`
  et: string                    // ET wall time of `now`
  minEt: number
  israel: string                // Israel wall time of `now`
  session: SessionInfo          // the ET day's session
  next: NextEvent               // the next open (pre, post, closed) or today's close (open)
}

const OPEN_MIN = 570
const CLOSE_MIN = 960
const EARLY_CLOSE_MIN = 780
const DAY_MS = 86_400_000

const pad = (n: number, w = 2) => String(n).padStart(w, '0')
const isoOf = (ms: number) => { const t = new Date(ms); return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}` }

/** Epoch ms of the day's UTC midnight; throws RangeError for anything but a real 'YYYY-MM-DD' date. */
function dayMs(day: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (m) {
    const ms = Date.UTC(+m[1], +m[2] - 1, +m[3])
    if (isoOf(ms) === day) return ms
  }
  throw new RangeError(`Not a YYYY-MM-DD day: ${day}`)
}

const weekdayAt = (ms: number) => new Date(ms).getUTCDay()
const sessionAt = (ms: number) => { const wd = weekdayAt(ms); return wd !== 0 && wd !== 6 && NYSE_CLOSED[isoOf(ms)] === undefined }
const closeMinOf = (day: string) => (NYSE_EARLY[day] !== undefined ? EARLY_CLOSE_MIN : CLOSE_MIN)

function toMs(now: Date | number): number {
  const ms = typeof now === 'number' ? now : now.getTime()
  if (!Number.isFinite(ms)) throw new RangeError('Invalid time')
  return ms
}

/** 'HH:MM' → minutes after midnight (00:00–23:59). */
export function timeToMin(time: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time)
  if (m && +m[1] < 24 && +m[2] < 60) return +m[1] * 60 + +m[2]
  throw new RangeError(`Not an HH:MM time: ${time}`)
}

/** Minutes after midnight (0–1439) → 'HH:MM'. */
export function minToTime(min: number): string {
  if (!Number.isInteger(min) || min < 0 || min >= 1440) throw new RangeError(`Not a minute of the day: ${min}`)
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`
}

/** True when the year (number, or the year of a 'YYYY-MM-DD' day) is in the built-in calendar (2026–2027). */
export function calendarKnown(dayOrYear: string | number): boolean {
  const year = typeof dayOrYear === 'number' ? dayOrYear : new Date(dayMs(dayOrYear)).getUTCFullYear()
  return CALENDAR_YEARS.includes(year)
}

/** A regular session takes place on this ET day (weekday and not a listed holiday). */
export function isSessionDay(day: string): boolean {
  return sessionAt(dayMs(day))
}

/** Hours of one ET day's session, in ET and Israel time. Long-term spec name: `session`. */
export function sessionInfo(day: string): SessionInfo {
  const ms = dayMs(day)
  const wd = weekdayAt(ms)
  const weekend = wd === 0 || wd === 6
  const covered = calendarKnown(day)
  const holiday = weekend ? null : NYSE_CLOSED[day] ?? null
  if (weekend || holiday !== null) {
    return { day, open: false, early: false, covered, weekend, holiday, earlyReason: null, openEt: null, closeEt: null,
      openMin: null, closeMin: null, sessionMin: 0, openIsrael: null, closeIsrael: null }
  }
  const earlyReason = NYSE_EARLY[day] ?? null
  const closeMin = closeMinOf(day)
  const closeEt = minToTime(closeMin)
  return { day, open: true, early: earlyReason !== null, covered, weekend: false, holiday: null, earlyReason,
    openEt: REGULAR_OPEN_ET, closeEt, openMin: OPEN_MIN, closeMin, sessionMin: closeMin - OPEN_MIN,
    openIsrael: israelTime(day, REGULAR_OPEN_ET), closeIsrael: israelTime(day, closeEt) }
}

/** The first session strictly after `day`. */
export function nextSessionDay(day: string): string {
  let ms = dayMs(day)
  for (;;) { ms += DAY_MS; if (sessionAt(ms)) return isoOf(ms) }
}

/** The last session strictly before `day`. Long-term spec name: `prevSession`. */
export function prevSessionDay(day: string): string {
  let ms = dayMs(day)
  for (;;) { ms -= DAY_MS; if (sessionAt(ms)) return isoOf(ms) }
}

/** The n-th session after `day` (n > 0) or before it (n < 0); n = 0 returns `day` unchanged. */
export function addSessions(day: string, n: number): string {
  if (!Number.isInteger(n)) throw new RangeError(`Not a whole number of sessions: ${n}`)
  let d = day
  dayMs(d)
  for (let i = 0; i < Math.abs(n); i++) d = n > 0 ? nextSessionDay(d) : prevSessionDay(d)
  return d
}

/** Sessions after `from` up to and including `to`: 0 when equal, 1 from one session to the next (holidays and weekends
 * skipped), negative when `to` is before `from`. Day After count: sessionN = daysSince + 1 + sessionsBetween(scanDay, day). */
export function sessionsBetween(from: string, to: string): number {
  const a = dayMs(from)
  const b = dayMs(to)
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  let n = 0
  for (let ms = lo + DAY_MS; ms <= hi; ms += DAY_MS) if (sessionAt(ms)) n++
  return a <= b ? n : -n
}

/** The first session of a calendar year, e.g. 2027 → '2027-01-04' (Top-10 yearly review). */
export function firstSessionOfYear(year: number): string {
  if (!Number.isInteger(year) || year < 1 || year > 9999) throw new RangeError(`Not a year: ${year}`)
  const jan1 = `${pad(year, 4)}-01-01`
  return isSessionDay(jan1) ? jan1 : nextSessionDay(jan1)
}

/** ET time by which same-day plans exit at market: close − 5 min, '15:55' or '12:55' on early closes; null when closed.
 * Course: reversals@05:08-05:18 (last 5 minutes); gaps@06:37-06:44. */
export function exitByTime(day: string): string | null {
  return isSessionDay(day) ? minToTime(closeMinOf(day) - EXIT_BEFORE_CLOSE_MIN) : null
}

const formatters = new Map<string, Intl.DateTimeFormat>()
function wall(ms: number, tz: string): { y: number; mo: number; d: number; h: number; mi: number; s: number } {
  let f = formatters.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    formatters.set(tz, f)
  }
  const p: Record<string, number> = {}
  for (const x of f.formatToParts(ms)) if (x.type !== 'literal') p[x.type] = Number(x.value)
  return { y: p.year, mo: p.month, d: p.day, h: p.hour % 24, mi: p.minute, s: p.second }
}

/** Wall-clock parts of an instant in a time zone. */
export function zoneParts(now: Date | number, tz: string): ZoneParts {
  const w = wall(toMs(now), tz)
  const day = `${pad(w.y, 4)}-${pad(w.mo)}-${pad(w.d)}`
  return { day, time: `${pad(w.h)}:${pad(w.mi)}`, min: w.h * 60 + w.mi, sec: w.s, weekday: weekdayAt(Date.UTC(w.y, w.mo - 1, w.d)) }
}

/** New York wall-clock parts of an instant: the trading day and minutes after ET midnight. */
export function etParts(now: Date | number): ZoneParts {
  return zoneParts(now, ET_ZONE)
}

/** The ET trading day ('YYYY-MM-DD') of an instant. */
export function etDay(now: Date | number): string {
  return etParts(now).day
}

function offsetMs(ms: number, tz: string): number {
  const base = Math.floor(ms / 1000) * 1000
  const w = wall(base, tz)
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - base
}

/** Epoch ms of a wall-clock time in a zone: guess UTC, then correct by the Intl offset twice. A time inside a DST gap
 * (02:00–03:00 on a spring-forward night) resolves to an adjacent instant; session times never fall there. */
export function zonedInstant(day: string, time: string, tz: string): number {
  const guess = dayMs(day) + timeToMin(time) * 60_000
  const first = guess - offsetMs(guess, tz)
  return guess - offsetMs(first, tz)
}

/** Epoch ms of an ET wall-clock time, e.g. etInstant('2026-12-01', '09:30') for a countdown. */
export function etInstant(day: string, timeEt: string): number {
  return zonedInstant(day, timeEt, ET_ZONE)
}

/** 'HH:MM' in `toTz` for a wall time in `fromTz` on `day`. The date can roll over (18:00 NY is 01:00 Israel the next
 * day); use zoneParts(zonedInstant(day, time, fromTz), toTz) when the date matters. */
export function zoneTime(day: string, time: string, fromTz: string, toTz: string): string {
  return zoneParts(zonedInstant(day, time, fromTz), toTz).time
}

/** Israel wall time of an ET time on an ET day: israelTime('2026-12-01', '09:30') → '16:30'. Long-term spec name:
 * `etToIsrael`. */
export function israelTime(day: string, timeEt: string): string {
  return zoneTime(day, timeEt, ET_ZONE, ISRAEL_ZONE)
}

function nextEvent(kind: NextEvent['kind'], day: string, et: string, nowMs: number): NextEvent {
  const at = etInstant(day, et)
  return { kind, day, et, israel: zoneParts(at, ISRAEL_ZONE).time, at, inMin: Math.max(0, Math.ceil((at - nowMs) / 60_000)) }
}

/** Market phase at an instant (regular hours only) and the next open or close, for the session bar and polling. */
export function phaseAt(now: Date | number): PhaseInfo {
  const ms = toMs(now)
  const et = etParts(ms)
  const session = sessionInfo(et.day)
  let phase: MarketPhase
  let next: NextEvent
  if (session.openMin === null || session.closeMin === null) {
    phase = 'closed'
    next = nextEvent('open', nextSessionDay(et.day), REGULAR_OPEN_ET, ms)
  } else if (et.min < session.openMin) {
    phase = 'pre'
    next = nextEvent('open', et.day, REGULAR_OPEN_ET, ms)
  } else if (et.min < session.closeMin) {
    phase = 'open'
    next = nextEvent('close', et.day, minToTime(session.closeMin), ms)
  } else {
    phase = 'post'
    next = nextEvent('open', nextSessionDay(et.day), REGULAR_OPEN_ET, ms)
  }
  return { phase, day: et.day, et: et.time, minEt: et.min, israel: zoneParts(ms, ISRAEL_ZONE).time, session, next }
}

// Long-term spec (§3.1 marketCalendar) names for the same functions; long-term modules import them from './marketClock.ts'.
export { sessionInfo as session, prevSessionDay as prevSession, israelTime as etToIsrael }
