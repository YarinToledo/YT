/** View model for one scan result card and the scan's empty states ("הזדמנויות ומעקב", UX review §5 ב, §7 step 3).
 *
 * Pure. It only reads what the scanners already compute (strategyScan.ts hits, hotstocks.ts candidates) and the market
 * calendar (marketClock.ts). No strategy rule, check, level or sort order is computed or changed here: the helpers decide
 * what to SHOW (is a level set complete enough to display, how old is the data, which empty state applies).
 *
 * Text is English i18n keys plus raw vars, as in portfolioView.ts; the components format numbers. */
import { calendarKnown, etParts, prevSessionDay, sessionInfo, sessionsBetween } from './marketClock'

// ------------------------------------------------------------------------------------------------ data time

/** The ET session whose daily bar is the newest complete one at `now`: today after the close, otherwise the previous
 * session. Null when the built-in holiday calendar does not cover the day (then freshness is not judged). */
export function latestClosedSession(now: number): string | null {
  const et = etParts(now)
  if (!calendarKnown(et.day)) return null
  const s = sessionInfo(et.day)
  if (s.open && s.closeMin != null && et.min >= s.closeMin) return et.day
  return prevSessionDay(et.day)
}

/** 'open': the newest bar is from a session that has not closed yet (a provider can return today's bar while the US
 * session runs), so its close and volume are partial. Never counted as current. */
export type FreshKind = 'current' | 'behind' | 'open' | 'unknown'
export interface Freshness {
  kind: FreshKind
  /** Date of the newest daily bar the result was computed from ('YYYY-MM-DD'), or null. */
  barDay: string | null
  /** The newest session that has closed at `now`. */
  expectedDay: string | null
  /** Sessions that closed after barDay (only for 'behind'). */
  behind: number
  /** Why the age is unknown (only for 'unknown'). */
  reason: 'no-date' | 'calendar' | null
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

/** How old a daily-bar result is, in sessions. 'current' = computed from the newest closed session. */
export function freshness(barDay: string | null | undefined, now: number): Freshness {
  const day = typeof barDay === 'string' && DAY_RE.test(barDay) ? barDay : null
  if (!day) return { kind: 'unknown', barDay: null, expectedDay: null, behind: 0, reason: 'no-date' }
  let expected: string | null = null
  try { expected = calendarKnown(day) ? latestClosedSession(now) : null } catch { expected = null }
  if (!expected) return { kind: 'unknown', barDay: day, expectedDay: null, behind: 0, reason: 'calendar' }
  if (day > expected) return { kind: 'open', barDay: day, expectedDay: expected, behind: 0, reason: null }
  const n = sessionsBetween(day, expected)
  return n > 0
    ? { kind: 'behind', barDay: day, expectedDay: expected, behind: n, reason: null }
    : { kind: 'current', barDay: day, expectedDay: expected, behind: 0, reason: null }
}

export const FRESH_KEYS: Readonly<Record<FreshKind, string>> = Object.freeze({
  current: 'Latest closed session',
  behind: '{n} newer sessions closed since',
  open: 'Includes today’s unfinished session',
  unknown: 'Data time unknown',
})
/** Singular wording for one newer session. */
export const FRESH_BEHIND_ONE = 'One newer session closed since'
export const FRESH_SYMBOL: Readonly<Record<FreshKind, string>> = Object.freeze({ current: '✓', behind: '!', open: '!', unknown: '?' })

export function freshLine(f: Freshness): { key: string; vars?: Record<string, number> } {
  if (f.kind === 'behind') return f.behind === 1 ? { key: FRESH_BEHIND_ONE } : { key: FRESH_KEYS.behind, vars: { n: f.behind } }
  return { key: FRESH_KEYS[f.kind] }
}

/** 'YYYY-MM-DD' → 'DD.MM.YYYY' (Latin digits). Anything else → null. */
export function dayLabel(day: string | null | undefined): string | null {
  if (typeof day !== 'string' || !DAY_RE.test(day)) return null
  const [y, m, d] = day.split('-')
  return `${d}.${m}.${y}`
}

/** When the scan data was sent / fetched. Only a time that came with the data counts: the IBKR worker's `at`
 * (DailyScan.at) or the market-data function's fetchedAt. tws.ts toDailyScan fills ScanRaw.fetchedAt with the device
 * clock when no row carried a time (review §3, tws.ts:79), so for the IBKR source that field is never used. */
export function sentAt(source: 'ibkr' | 'fmp', daily: { at: string | null } | null, fmpFetchedAt: string | null | undefined): string | null {
  const v = source === 'ibkr' ? daily?.at ?? null : fmpFetchedAt ?? null
  return typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null
}

/** Newest bar date across the scanned symbols (the session the scan describes). */
export function newestBarDay(candidates: readonly { bars?: readonly (readonly unknown[])[] }[] | null | undefined): string | null {
  let best: string | null = null
  for (const c of candidates ?? []) {
    const last = c.bars?.[c.bars.length - 1]?.[0]
    if (typeof last === 'string' && DAY_RE.test(last) && (best == null || last > best)) best = last
  }
  return best
}

// ------------------------------------------------------------------------------------------------ scenario levels

export interface LevelSet { entry: number; stop: number; target: number }

/** A long scenario is shown only when every level is a positive finite number and stop < entry < target. Anything
 * else (missing, zero, inverted) is not displayed as a scenario. */
export function validLevels<T extends LevelSet>(l: T | null | undefined): T | null {
  if (!l) return null
  const ok = [l.entry, l.stop, l.target].every(n => typeof n === 'number' && Number.isFinite(n) && n > 0)
  return ok && l.stop < l.entry && l.entry < l.target ? l : null
}

// ------------------------------------------------------------------------------------------------ status wording

export interface CheckLike { pass: boolean }
export interface StatusLine { tone: 'ok' | 'muted'; symbol: '✓' | '○'; key: string; vars?: Record<string, number> }

/** What the scanner computed for one result, in factual words: every check passed, or how many did not. */
export function checksStatus(checks: readonly CheckLike[]): StatusLine {
  const failed = checks.filter(c => !c.pass).length
  if (failed === 0) return { tone: 'ok', symbol: '✓', key: 'All {m} conditions met', vars: { m: checks.length } }
  if (failed === 1) return { tone: 'muted', symbol: '○', key: 'One of {m} conditions not met', vars: { m: checks.length } }
  return { tone: 'muted', symbol: '○', key: '{n} of {m} conditions not met', vars: { n: failed, m: checks.length } }
}

/** The plan engine's quality letter (planRisk.ts planQuality) in the words of what it checks:
 * A = every required and preferred check was computed and passed. Manual checks (e.g. the news behind the move) are
 *     skipped by the grade, so A never means they were done: QUALITY_MANUAL_KEY says so when the plan has one.
 * B = no required check failed: a required check that could not be computed (pass null) is not counted as failed, and
 *     a preferred check failed or could not be computed.
 * Used by PlanRow; exported so the mapping lives next to the other wording. */
export const QUALITY_KEYS: Readonly<Record<'A' | 'B', string>> = Object.freeze({
  A: 'All computed checks passed',
  B: 'No required check failed',
})
/** Added to the quality chip when the plan has a check the user must do by hand (level 'manual'). */
export const QUALITY_MANUAL_KEY = 'a check by hand remains'
/** True when the plan has a manual check that is not marked done (planQuality ignores manual checks). */
export const hasOpenManualCheck = (checks: readonly { level: string; pass: boolean | null }[]): boolean =>
  checks.some(c => c.level === 'manual' && c.pass !== true)

// ------------------------------------------------------------------------------------------------ scan states

export type ScanState =
  | { kind: 'demo' }
  | { kind: 'loading' }
  | { kind: 'failed'; message: string | null }
  | { kind: 'not-run' }
  | { kind: 'ready'; issue: 'stale' | 'missing' | null; matches: number }

export interface ScanStateInput {
  demo: boolean
  loaded: boolean
  /** The last load or run threw. */
  error: string | null
  /** A scan exists (IBKR daily scan or a saved FMP scan). */
  hasScan: boolean
  /** Symbols in the scan and how many came back without price history. */
  total: number
  withoutBars: number
  freshness: Freshness
  /** Results that meet every condition (what the list shows by default). */
  matches: number
}

/** One state for the scan area. 'ready' carries the issue that makes the data less complete (shown as a banner above
 * the results, or as the empty state when there are no matches). Zero matches on complete, current data is normal. */
export function scanState(i: ScanStateInput): ScanState {
  if (i.demo) return { kind: 'demo' }
  if (!i.loaded) return { kind: 'loading' }
  if (!i.hasScan) return i.error ? { kind: 'failed', message: i.error } : { kind: 'not-run' }
  const missing = i.total === 0 || i.withoutBars > 0
  const stale = i.freshness.kind === 'behind'
  return { kind: 'ready', issue: stale ? 'stale' : missing ? 'missing' : null, matches: i.matches }
}

/** Which of the three empty states applies when the list is empty. */
export type EmptyKind = 'not-run' | 'stale' | 'missing' | 'no-matches'
export function emptyKind(s: ScanState): EmptyKind | null {
  if (s.kind === 'not-run') return 'not-run'
  if (s.kind !== 'ready' || s.matches > 0) return null
  return s.issue ?? 'no-matches'
}
