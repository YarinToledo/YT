/** App data for "Today's trading plan" (/plan). It loads `day_plan`, `session_bars`, `heartbeat`, `daily_scan` and
 * `opening_bars` rows from market_signals. When no `day_plan` rows exist (D0, or the backend is down), it runs the shared
 * engine in the browser on the evening scan and the opening bars, labelled "live tracking not active". It also sorts
 * plans into the page's sections and tells the page which state it is in (spec §5 "Sections" and "States").
 *
 * App-only: it imports data.ts and is never synced to Deno. Loaders take an injectable client (tests pass stubs), return
 * null instead of throwing when data or the migration is missing, and never call anything but Supabase.
 * Every row is a rule check from the course lessons, not a recommendation. Statuses describe what the rule's order
 * would have done on the data we have, not the user's fills. Text is English i18n keys plus vars. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { isDemo, supabase } from './data'
import { parseSessionRow, type SessionRow } from './intraday'
import { calendarKnown, etDay, etInstant, etParts, israelTime, minToTime, prevSessionDay, sessionInfo, timeToMin, type MarketPhase, type SessionInfo } from './marketClock'
import { buildDemoDay, DEMO_LABEL } from './planDemo'
import { evaluateSession, phaseFor, planDayAt, sessionRowsFromScan, sortPlans, type EngineResult, type ScanCandidate } from './planEngine'
import { applyDailyLimit, DAILY_TRADE_LIMIT, takenKey } from './planRisk'
import {
  makePlan, PLAN_STATUSES, PLAN_STRATEGY_IDS, type DayPlanPrice, type DayPlanRow, type Plan, type PlanCheck, type PlanNote,
  type PlanOrder, type PlanSettings, type PlanStatus, type PlanStrategy,
} from './planTypes'
import type { Trade } from './types'

/** The part of the Supabase client the loaders use. */
export type Db = Pick<SupabaseClient, 'from'>
const defaultDb = (): Db | null => (isDemo || !supabase ? null : supabase)

/** The page's disclaimer (English key), shown with the existing pattern `<p className="subtle top10-note">`. */
export const PLAN_DISCLAIMER = 'Each row checks the course rules on market data. It is not a recommendation, and the statuses show what the rule’s order would have done, not your fills.'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^\d{2}:\d{2}$/
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const numOrNull = (x: unknown): number | null => (num(x) ? x : null)
const obj = (x: unknown): x is Record<string, unknown> => x != null && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown): string | null => (typeof x === 'string' && x ? x : null)
const timeOrNull = (x: unknown): string | null => (typeof x === 'string' && TIME.test(x) ? x : null)
const ms = (now: Date | number) => (typeof now === 'number' ? now : now.getTime())
const newer = (a: string | null, b: string | null) => (a == null ? b : b == null ? a : Date.parse(b) > Date.parse(a) ? b : a)

// ---------------------------------------------------------------------------------------------------------------
// The daily trade limit's input: the journal's trades opened on a session
// ---------------------------------------------------------------------------------------------------------------

/** The journal fields the daily limit reads. */
export type LimitTrade = Pick<Trade, 'symbol' | 'direction' | 'status' | 'opened_at'> & Partial<Pick<Trade, 'investment_horizon'>>
export interface DayTrades { n: number; taken: string[] }

/** The journal's trades opened on the ET session `day` (OPEN or CLOSED, by opened_at), for the lesson's 2-trades-a-day
 * limit (risk-full@15:38-15:50): how many, and planRisk.takenKey() of each ('ABC:long'), one per trade, sorted. A session
 * other than the one the trades were opened on counts 0, so the evening's trades never block the next session's plans.
 * Long-term portfolio buys (investment_horizon 'LONG_TERM') are not day-plan trades and are not counted; unclassified
 * trades are. */
export function tradesOpenedOn(trades: readonly LimitTrade[], day: string): DayTrades {
  let n = 0
  const taken: string[] = []
  for (const tr of trades) {
    if (tr.status !== 'OPEN' && tr.status !== 'CLOSED') continue
    if (tr.investment_horizon === 'LONG_TERM') continue
    const at = tr.opened_at ? Date.parse(tr.opened_at) : NaN
    if (!Number.isFinite(at) || etDay(at) !== day) continue
    n += 1
    taken.push(takenKey(tr.symbol, tr.direction === 'SHORT' ? 'short' : 'long'))
  }
  return { n, taken: taken.sort() }
}

// ---------------------------------------------------------------------------------------------------------------
// day_plan rows (written by the `day-plan` function; one per symbol and day, §2)
// ---------------------------------------------------------------------------------------------------------------

const ORDER_TYPES: readonly PlanOrder['type'][] = ['STP', 'STP LMT', 'LMT', 'MKT']

function parseChecks(x: unknown): PlanCheck[] {
  if (!Array.isArray(x)) return []
  return x.filter((c): c is PlanCheck => obj(c) && typeof c.key === 'string' && (c.pass === true || c.pass === false || c.pass === null)
    && (c.level === 'required' || c.level === 'preferred' || c.level === 'manual'))
}
const parseNotes = (x: unknown): PlanNote[] => (Array.isArray(x) ? x.filter((n): n is PlanNote => obj(n) && typeof n.key === 'string') : [])

/** One stored plan. Plans without a known strategy, status, side or a numeric entry are dropped. The symbol comes from
 * the row; entryDay comes from the plan, else from its key ('YYYY-MM-DD:strategy:SYMBOL:side:seq'), else the row's day. */
function parsePlan(x: unknown, symbol: string, day: string): Plan | null {
  if (!obj(x)) return null
  const { strategy, status, side, order } = x
  if (typeof strategy !== 'string' || !PLAN_STRATEGY_IDS.includes(strategy as PlanStrategy)) return null
  if (typeof status !== 'string' || !PLAN_STATUSES.includes(status as PlanStatus)) return null
  if (side !== 'long' && side !== 'short') return null
  if (!obj(order) || !num(order.entry) || !ORDER_TYPES.includes(order.type as PlanOrder['type'])) return null
  const key = str(x.key) ?? undefined
  const entryDay = typeof x.entryDay === 'string' && DAY.test(x.entryDay) ? x.entryDay : key && DAY.test(key.slice(0, 10)) ? key.slice(0, 10) : day
  const refs: Record<string, number> = {}
  if (obj(x.refs)) for (const [k, v] of Object.entries(x.refs)) if (num(v)) refs[k] = v
  return makePlan({
    ...(x as Partial<Plan>), key, symbol, entryDay, strategy: strategy as PlanStrategy, side, status: status as PlanStatus,
    order: { type: order.type as PlanOrder['type'], entry: order.entry, limit: numOrNull(order.limit), tif: order.tif === 'GTC' ? 'GTC' : 'DAY' },
    stop: numOrNull(x.stop), target: numOrNull(x.target), risk: num(x.risk) ? x.risk : 0, seq: num(x.seq) ? x.seq : 1,
    refs, checks: parseChecks(x.checks), notes: parseNotes(x.notes),
  })
}

/** Parse a `day_plan` payload (§2). Null when the payload is not an object; bad plans are dropped; plans come sorted. */
export function parseDayPlan(symbol: string, day: string, payload: unknown): DayPlanRow | null {
  if (!obj(payload) || !symbol || !DAY.test(day)) return null
  const plans = Array.isArray(payload.plans) ? payload.plans.map(p => parsePlan(p, symbol, day)).filter((p): p is Plan => p != null) : []
  const pr = payload.price
  const price: DayPlanPrice | null = obj(pr) ? { last: numOrNull(pr.last), prev_close: numOrNull(pr.prev_close), high: numOrNull(pr.high), low: numOrNull(pr.low) } : null
  return {
    v: 1, symbol, day, as_of: timeOrNull(payload.as_of), delayed: payload.delayed === true, halted: payload.halted === true, price,
    plans: sortPlans(plans),
  }
}

/** A `day_plan` row with the time it was last written (the `since` watermark of incremental loads). */
export interface StoredDayPlan { symbol: string; updatedAt: string; row: DayPlanRow }
export interface DayPlanLoad { day: string; rows: StoredDayPlan[]; updatedAt: string | null }

/** Merge an incremental load into the rows held: per symbol, the row with the newer `updatedAt` wins. Sorted by symbol. */
export function mergeDayPlan(prev: readonly StoredDayPlan[], next: readonly StoredDayPlan[]): StoredDayPlan[] {
  const by = new Map<string, StoredDayPlan>()
  for (const r of [...prev, ...next]) {
    const cur = by.get(r.symbol)
    if (!cur || Date.parse(r.updatedAt) >= Date.parse(cur.updatedAt)) by.set(r.symbol, r)
  }
  return [...by.values()].sort((a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0))
}

/** `day_plan` rows of `day`, only those written after `since` when given (§5 Refresh: since = the max updated_at held).
 * Null on any error (e.g. the day_plan migration and its updated_at column are missing: 42703), and when there are no
 * rows at all without `since` (D0: the page then builds the plan in the browser). With `since`, no new rows give
 * `{rows: []}` and the same watermark. Never throws. */
export async function loadDayPlan(day: string, since: string | null = null, db: Db | null = defaultDb()): Promise<DayPlanLoad | null> {
  if (!db || !DAY.test(day)) return null
  try {
    let q = db.from('market_signals').select('symbol, payload, updated_at').eq('kind', 'day_plan').eq('trading_day', day)
    if (since) q = q.gt('updated_at', since)
    const { data, error } = await q.order('updated_at', { ascending: true }).limit(1000)
    if (error || !Array.isArray(data)) return null
    const rows: StoredDayPlan[] = []
    let updatedAt: string | null = since
    for (const r of data as { symbol?: unknown; payload?: unknown; updated_at?: unknown }[]) {
      const symbol = str(r.symbol), at = str(r.updated_at)
      const row = symbol && at && Number.isFinite(Date.parse(at)) ? parseDayPlan(symbol, day, r.payload) : null
      if (!row || !at) continue
      rows.push({ symbol: row.symbol, updatedAt: at, row })
      updatedAt = newer(updatedAt, at)
    }
    if (!rows.length && !since) return null
    return { day, rows: mergeDayPlan([], rows), updatedAt }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------------------------------------------
// session_bars and heartbeat
// ---------------------------------------------------------------------------------------------------------------

/** Parsed `session_bars` rows of `day` (all symbols, or only `symbols`), sorted by symbol. Null on error. Never throws. */
export async function loadSessionBars(day: string, symbols: readonly string[] | null = null, db: Db | null = defaultDb()): Promise<SessionRow[] | null> {
  if (!db || !DAY.test(day)) return null
  try {
    let q = db.from('market_signals').select('symbol, payload').eq('kind', 'session_bars').eq('trading_day', day)
    if (symbols && symbols.length) q = q.in('symbol', [...symbols])
    const { data, error } = await q.limit(500)
    if (error || !Array.isArray(data)) return null
    const out: SessionRow[] = []
    for (const r of data as { symbol?: unknown; payload?: unknown }[]) {
      const s = str(r.symbol)
      const row = s ? parseSessionRow(s, day, r.payload) : null
      if (row) out.push(row)
    }
    return out.sort((a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0))
  } catch {
    return null
  }
}

/** The worker's heartbeat (v1 `{connected, at}`; v2 adds phase, lag, focus, budget, jobs and errors, §2). */
export interface Heartbeat {
  v: number
  at: string                         // when the row was written (created_at), else the worker's own `at`
  workerAt: string | null            // the worker's clock
  connected: boolean | null          // TWS connection (false after 1100/1101)
  phase: string | null               // worker phase, e.g. 'pre' | 'open' | 'post' | 'idle'
  lagS: number | null
  delayed: boolean | null
  focus: Record<string, number>      // symbol → poll every n minutes
  budget: { used10m: number | null; cap10m: number | null; deferred: string[] } | null
  jobs: Record<string, { at: string | null; n: number | null }>
  errors: string[]
}

/** A heartbeat is stale when it is older than this (§5 States). */
export const HEARTBEAT_STALE_MIN = 20
/** …or when no new bar came for the lag plus this margin (§5 States). */
export const BAR_STALE_MARGIN_MIN = 10

/** Parse a heartbeat payload. Null when it is not an object or has no usable time. */
export function parseHeartbeat(payload: unknown, createdAt: string | null = null): Heartbeat | null {
  if (!obj(payload)) return null
  const okTime = (x: unknown) => (typeof x === 'string' && Number.isFinite(Date.parse(x)) ? x : null)
  const workerAt = okTime(payload.at)
  const at = okTime(createdAt) ?? workerAt
  if (!at) return null
  const focus: Record<string, number> = {}
  if (obj(payload.focus)) for (const [k, v] of Object.entries(payload.focus)) if (num(v)) focus[k] = v
  const b = payload.budget
  const budget = obj(b)
    ? { used10m: numOrNull(b.used_10m), cap10m: numOrNull(b.cap_10m), deferred: Array.isArray(b.deferred) ? b.deferred.filter((s): s is string => typeof s === 'string') : [] }
    : null
  const jobs: Record<string, { at: string | null; n: number | null }> = {}
  if (obj(payload.jobs)) for (const [k, v] of Object.entries(payload.jobs)) if (obj(v)) jobs[k] = { at: str(v.at), n: numOrNull(v.n) }
  const errors = Array.isArray(payload.errors)
    ? payload.errors.map(e => (typeof e === 'string' ? e : obj(e) ? str(e.message) ?? str(e.msg) ?? str(e.code) : null)).filter((e): e is string => e != null)
    : []
  return {
    v: num(payload.v) ? payload.v : 1, at, workerAt, connected: typeof payload.connected === 'boolean' ? payload.connected : null,
    phase: str(payload.phase), lagS: num(payload.lag_s) && payload.lag_s >= 0 ? payload.lag_s : null,
    delayed: typeof payload.delayed === 'boolean' ? payload.delayed : null, focus, budget, jobs, errors,
  }
}

/** The newest heartbeat. Null when there is none or on error. Never throws. */
export async function loadHeartbeat(db: Db | null = defaultDb()): Promise<Heartbeat | null> {
  if (!db) return null
  try {
    const { data, error } = await db.from('market_signals').select('payload, created_at').eq('kind', 'heartbeat')
      .order('created_at', { ascending: false }).limit(1)
    if (error || !Array.isArray(data) || !data.length) return null
    const r = data[0] as { payload?: unknown; created_at?: unknown }
    return parseHeartbeat(r.payload, str(r.created_at))
  } catch {
    return null
  }
}

export type WorkerState = 'online' | 'offline' | 'idle' | 'disconnected' | 'unknown'
export interface WorkerChip { state: WorkerState; ageMin: number | null }

/** The SessionBar's worker chip: offline when the heartbeat is older than HEARTBEAT_STALE_MIN, disconnected when TWS is
 * not connected, idle when the worker says so (holidays, nights), otherwise online. Unknown without a heartbeat. */
export function workerChip(hb: Heartbeat | null, now: Date | number): WorkerChip {
  if (!hb) return { state: 'unknown', ageMin: null }
  const ageMin = Math.max(0, Math.floor((ms(now) - Date.parse(hb.at)) / 60_000))
  if (ageMin > HEARTBEAT_STALE_MIN) return { state: 'offline', ageMin }
  if (hb.connected === false) return { state: 'disconnected', ageMin }
  if (hb.phase === 'idle' || hb.phase === 'closed') return { state: 'idle', ageMin }
  return { state: 'online', ageMin }
}

// ---------------------------------------------------------------------------------------------------------------
// D0 / fallback: the evening daily_scan plus the opening_bars, run through the engine in the browser
// ---------------------------------------------------------------------------------------------------------------

export interface ScanInputs {
  scanDay: string                          // trading_day of the newest daily_scan before the plan day
  at: string | null                        // when the scan was taken
  candidates: ScanCandidate[]
  opening: Map<string, unknown> | null     // symbol → raw 5-minute bars 09:30–09:55 of `openingDay`
  openingDay: string | null
  /** symbol@at of the scan rows and of the opening-bar rows: a poll that finds the same stamps reuses these inputs. */
  scanStamp?: string
  openingStamp?: string | null
}

type StampRow = { symbol?: unknown; at?: unknown }
/** symbol@at over rows (the worker stamps every payload with `at`): it changes whenever the worker rewrites them. */
const stampOf = (rows: readonly StampRow[]) => rows.map(r => `${str(r.symbol) ?? ''}@${str(r.at) ?? ''}`).sort().join(',')
const stampRows = (rows: readonly { symbol?: unknown; payload?: unknown }[]): StampRow[] => rows.map(r => ({ symbol: r.symbol, at: obj(r.payload) ? r.payload.at : null }))

/** The stamp of one kind and day, from a query of a few bytes per row (no bars). Null on error. */
async function loadStamp(db: Db, kind: 'daily_scan' | 'opening_bars', day: string): Promise<string | null> {
  const { data, error } = await db.from('market_signals').select('symbol, at:payload->>at').eq('kind', kind).eq('trading_day', day).limit(500)
  return error || !Array.isArray(data) ? null : stampOf(data as StampRow[])
}

/** The newest `daily_scan` before `day` and the `opening_bars` of `day`. Null when there is no scan or on error.
 * With `prev` (the inputs held from the last poll), a scan or opening bars whose stamp has not changed are reused, so a
 * poll costs a few small queries instead of a year of daily bars per symbol (spec §5 Refresh: about 200 KB per full
 * load, then only changes). */
export async function loadScanInputs(day: string, db: Db | null = defaultDb(), prev: ScanInputs | null = null): Promise<ScanInputs | null> {
  if (!db || !DAY.test(day)) return null
  try {
    const latest = await db.from('market_signals').select('trading_day').eq('kind', 'daily_scan').lt('trading_day', day)
      .order('trading_day', { ascending: false }).limit(1)
    const scanDay = Array.isArray(latest.data) ? str((latest.data[0] as { trading_day?: unknown } | undefined)?.trading_day) : null
    if (latest.error || !scanDay) return null
    let scan: Pick<ScanInputs, 'at' | 'candidates' | 'scanStamp'>
    if (prev && prev.scanDay === scanDay && prev.scanStamp != null && (await loadStamp(db, 'daily_scan', scanDay)) === prev.scanStamp) {
      scan = { at: prev.at, candidates: prev.candidates, scanStamp: prev.scanStamp }
    } else {
      const res = await db.from('market_signals').select('symbol, payload, created_at').eq('kind', 'daily_scan').eq('trading_day', scanDay).limit(500)
      if (res.error || !Array.isArray(res.data)) return null
      const rows = res.data as { symbol?: unknown; payload?: unknown; created_at?: unknown }[]
      const candidates: ScanCandidate[] = []
      let at: string | null = null
      for (const r of rows) {
        const symbol = str(r.symbol)
        if (!symbol || !obj(r.payload) || !Array.isArray(r.payload.bars)) continue
        const p = r.payload
        at = newer(at, str(p.at) ?? str(r.created_at))
        candidates.push({ symbol, name: str(p.name), sources: Array.isArray(p.sources) ? p.sources.filter((s): s is string => typeof s === 'string') : [], bars: p.bars })
      }
      candidates.sort((a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0))
      scan = { at, candidates, scanStamp: stampOf(stampRows(rows)) }
    }
    let opening: Map<string, unknown> | null = null
    let openingStamp: string | null = null
    if (prev && prev.openingDay === day && prev.opening && prev.openingStamp != null && (await loadStamp(db, 'opening_bars', day)) === prev.openingStamp) {
      opening = prev.opening
      openingStamp = prev.openingStamp
    } else {
      const open = await db.from('market_signals').select('symbol, payload').eq('kind', 'opening_bars').eq('trading_day', day).limit(500)
      if (!open.error && Array.isArray(open.data) && open.data.length) {
        const rows = open.data as { symbol?: unknown; payload?: unknown }[]
        opening = new Map()
        for (const r of rows) {
          const s = str(r.symbol)
          if (s && obj(r.payload) && Array.isArray(r.payload.bars)) opening.set(s, r.payload.bars)
        }
        openingStamp = stampOf(stampRows(rows))
      }
    }
    return { scanDay, ...scan, opening, openingDay: opening ? day : null, openingStamp }
  } catch {
    return null
  }
}

export interface ScanPlan {
  result: EngineResult
  rows: SessionRow[]
  scanDay: string
  /** The scan is not from the session before `day` (the evening scan is missing): plans may be missing or stale. */
  stale: boolean
  openingDay: string | null
}

/** Build the day's plan in the browser from the evening scan (and the opening bars when they are for `day`), with the
 * same engine the backend runs. SPY's row doubles as the market reference. Statuses are as of the newest bar held
 * (09:55 at most), because no session bars are tracked: the page labels it "live tracking not active". */
export function planFromScan(inputs: ScanInputs, o: {
  day: string; now: Date | number; settings: PlanSettings; tradesToday?: number; takenToday?: readonly string[]; gapStop70?: boolean
}): ScanPlan {
  const opening = inputs.openingDay === o.day ? inputs.opening : null
  const rows = sessionRowsFromScan(inputs.candidates, opening, o.day)
  const spy = rows.find(r => r.symbol === 'SPY') ?? null
  const result = evaluateSession({ day: o.day, now: o.now, rows, spy, settings: o.settings, tradesToday: o.tradesToday ?? 0, takenToday: o.takenToday, gapStop70: o.gapStop70 })
  return { result, rows, scanDay: inputs.scanDay, stale: inputs.scanDay !== prevSessionDay(o.day), openingDay: opening ? o.day : null }
}

// ---------------------------------------------------------------------------------------------------------------
// Sections (§5)
// ---------------------------------------------------------------------------------------------------------------

export type SectionId = 'now' | 'preopen' | 'open' | 'live' | 'closed' | 'near'
export const SECTION_IDS: readonly SectionId[] = ['now', 'preopen', 'open', 'live', 'closed', 'near']
/** Section titles (English i18n keys). */
export const SECTION_TITLES: Readonly<Record<SectionId, string>> = Object.freeze({
  now: 'Act now', preopen: 'Before the open', open: 'At the open', live: 'Live', closed: 'Closed today', near: 'Near misses',
})
/** "Act now" holds plans armed in the last this many minutes of the data clock (§5 Sections). */
export const ACT_NOW_MIN = 15

/** Home section of each rule: daily-bar orders are placed before the open; opening-candle rules at the open; the rest
 * are found during the session. Day After and Bollinger option 1 sit under "Before the open" while still forming. */
const STRATEGY_SECTION: Readonly<Record<PlanStrategy, SectionId>> = Object.freeze({
  scSwing: 'preopen', boll2: 'preopen', ipoSwing: 'preopen',
  dayAfter: 'open', boll1: 'open', gap: 'open', ipoDay2: 'open',
  scr: 'live', scm: 'live', reversal: 'live', spring: 'live',
})
const CLOSED: readonly PlanStatus[] = ['stopped', 'target', 'eod', 'expired']

/** Notes of a scan-mode plan whose window passed after the last bar held (markUntracked). */
export const UNTRACKED_NOTE = 'No bars after {et} NY · {israel} Israel: live tracking is not active, so what the order did after that is not known'
export const UNTRACKED_NO_BARS = 'No session bars arrived: live tracking is not active, so what the order did is not known'
const isUntracked = (p: Plan) => p.notes.some(n => n.key === UNTRACKED_NOTE || n.key === UNTRACKED_NO_BARS)

/** The section of one plan. `clock` is the data clock ('HH:MM' ET, the newest as_of): with delayed data it is what
 * "the last 15 minutes" refers to, because a plan armed on a 13:30 bar is first known at about 13:45.
 * - near → Near misses; stopped, target, eod, expired → Closed today;
 * - a scan-mode plan whose window passed after the last bar held (markUntracked) → the rule's home section;
 * - triggered on `day` → Act now; triggered on an earlier session (a multi-day rule still holding) → Before the open;
 * - waiting and armed on `day` within ACT_NOW_MIN before the clock → Act now;
 * - forming Day After or Bollinger option 1 → Before the open; otherwise the rule's home section (blocked included). */
export function sectionOf(plan: Plan, day: string, clock: string | null): SectionId {
  if (plan.status === 'near') return 'near'
  if (CLOSED.includes(plan.status)) return 'closed'
  if (isUntracked(plan)) return STRATEGY_SECTION[plan.strategy]
  if (plan.status === 'triggered') return !plan.fill || plan.fill.day === day ? 'now' : 'preopen'
  if (plan.status === 'waiting' && plan.armedAt && plan.entryDay === day && clock && TIME.test(clock) && TIME.test(plan.armedAt)) {
    const age = timeToMin(clock) - timeToMin(plan.armedAt)
    if (age >= 0 && age <= ACT_NOW_MIN) return 'now'
  }
  if (plan.status === 'forming' && (plan.strategy === 'dayAfter' || plan.strategy === 'boll1')) return 'preopen'
  return STRATEGY_SECTION[plan.strategy]
}

export interface SectionItem { row: DayPlanRow; plan: Plan }
export interface PlanSection { id: SectionId; title: string; collapsed: boolean; items: SectionItem[] }

/** All six sections in page order (empty ones included; the page may hide them). Closed today and Near misses start
 * collapsed. Items keep the engine's order (triggered, waiting, blocked, forming, closed, expired, near; then symbol).
 * `clock` defaults to the newest as_of of the rows. */
export function toSections(rows: readonly DayPlanRow[], o: { day: string; clock?: string | null }): PlanSection[] {
  const clock = o.clock !== undefined ? o.clock : newestAsOf(rows)
  const rowOf = new Map<Plan, DayPlanRow>()
  for (const r of rows) for (const p of r.plans) rowOf.set(p, r)
  const by = new Map<SectionId, SectionItem[]>(SECTION_IDS.map(id => [id, []]))
  for (const p of sortPlans([...rowOf.keys()])) by.get(sectionOf(p, o.day, clock))!.push({ row: rowOf.get(p)!, plan: p })
  return SECTION_IDS.map(id => ({ id, title: SECTION_TITLES[id], collapsed: id === 'closed' || id === 'near', items: by.get(id)! }))
}

/** IBKR bars without a real-time data subscription arrive about this many minutes late (worker.py run_opening; A). */
export const SCAN_LAG_MIN = 15

/** The section clock in scan mode ('HH:MM' ET on `day`). The opening bars stop at 10:00 and nothing tracks the session
 * after them, so the wall clock less the data delay (the heartbeat's lag, else SCAN_LAG_MIN) stands in for the newest
 * bar: never before the data's own clock, the close once the session is over, the data clock before the session. */
export function scanClock(day: string, now: Date | number, asOf: string | null, lagS: number | null = null): string | null {
  const info = sessionInfo(day)
  const p = etParts(now)
  if (!info.open || info.openMin == null || info.closeMin == null || p.day < day) return asOf
  const lagMin = lagS != null && lagS >= 0 ? Math.round(lagS / 60) : SCAN_LAG_MIN
  const wallMin = p.day > day ? info.closeMin : Math.min(info.closeMin, p.min - lagMin)
  const dataMin = asOf && TIME.test(asOf) ? timeToMin(asOf) : null
  const m = dataMin != null ? Math.max(dataMin, wallMin) : wallMin
  return m < info.openMin ? asOf : minToTime(m)
}

/** Scan mode only: a plan of `day` still open when the clock passes the end of its window (a same-day plan: entryUntil
 * while unfilled, exitBy once filled; a multi-day plan: the close) has no bars after `asOf`, so what its order did later
 * is unknown. It keeps the status of the last bar held, gets a note saying so, and leaves Act now (sectionOf). It is
 * not closed with `final`: that would exit at the 09:55 bar or expire an order that may have filled later (A). */
export function markUntracked(rows: readonly DayPlanRow[], o: { day: string; clock: string | null; asOf: string | null }): DayPlanRow[] {
  const info = sessionInfo(o.day)
  if (!o.clock || !TIME.test(o.clock) || info.closeMin == null) return [...rows]
  const now = timeToMin(o.clock)
  const at = (t: string | null) => (t && TIME.test(t) ? timeToMin(t) : null)
  const note: PlanNote = o.asOf && TIME.test(o.asOf)
    ? { key: UNTRACKED_NOTE, vars: { et: o.asOf, israel: israelTime(o.day, o.asOf) } }
    : { key: UNTRACKED_NO_BARS }
  const past = (p: Plan): boolean => {
    if (p.status !== 'waiting' && p.status !== 'forming' && p.status !== 'triggered') return false
    const end = p.exitBy == null ? info.closeMin : p.status === 'triggered' ? at(p.exitBy) : at(p.entryUntil) ?? at(p.exitBy)
    return end != null && now >= end
  }
  return rows.map(r => r.plans.some(past)
    ? { ...r, plans: r.plans.map(p => (past(p) && !isUntracked(p) ? { ...p, notes: [...p.notes, note] } : p)) }
    : r)
}

function newestAsOf(rows: readonly DayPlanRow[]): string | null {
  let best: string | null = null
  for (const r of rows) if (r.as_of && (!best || r.as_of > best)) best = r.as_of
  return best
}

// ---------------------------------------------------------------------------------------------------------------
// States (§5) and the page loader
// ---------------------------------------------------------------------------------------------------------------

/** Where the rows come from: the fictional demo, the backend's `day_plan` rows, the browser engine on the evening scan
 * (D0 or fallback), or nothing. */
export type PlanSource = 'demo' | 'live' | 'scan' | 'none'
export type BannerId = 'demo' | 'scan' | 'staleScan' | 'none' | 'today' | 'holiday' | 'halfDay' | 'calendar' | 'disconnected' | 'stale' | 'delayed' | 'empty'
export interface PlanBanner extends PlanNote { id: BannerId; tone: 'info' | 'warn' | 'error' }

export interface PlanStateInput {
  source: PlanSource
  day: string                        // the session shown
  now: Date | number
  heartbeat?: Heartbeat | null
  asOf?: string | null               // newest bar time of the rows ('HH:MM' ET on `day`)
  delayed?: boolean
  plans: number                      // plans shown
  scanDay?: string | null
  staleScan?: boolean
  /** After the close, today's session is shown because the next session's plans are not there yet. */
  showingToday?: boolean
}

/** The banners of the page's state, most important first (§5 States). Loading is the page's own skeleton. */
export function planState(s: PlanStateInput): PlanBanner[] {
  const out: PlanBanner[] = []
  const nowMs = ms(s.now)
  const info = sessionInfo(s.day)
  if (s.source === 'demo') out.push({ id: 'demo', key: DEMO_LABEL, tone: 'info' })
  if (s.source === 'scan') out.push({ id: 'scan', key: 'Live tracking not active: built in the browser from the evening scan and the opening bars', tone: 'warn' })
  if (s.source === 'scan' && s.staleScan && s.scanDay) {
    out.push({ id: 'staleScan', key: 'The newest evening scan is from {day}, not from the previous session: plans may be missing or out of date', vars: { day: s.scanDay }, tone: 'warn' })
  }
  if (s.source === 'none') out.push({ id: 'none', key: 'No plan data yet: the evening scan from the IBKR worker has not arrived', tone: 'warn' })
  if (s.showingToday) out.push({ id: 'today', key: 'Showing today’s session: the next session’s plans come after the evening scan', tone: 'info' })

  // Calendar: today (ET) closed for a holiday; half day or unknown year for the session shown
  const today = etDay(nowMs)
  const todayInfo = sessionInfo(today)
  if (!todayInfo.open && todayInfo.holiday && s.day > today) {
    out.push({ id: 'holiday', key: 'NYSE closed: {holiday}. Next session {day}, {israel} Israel', vars: { holiday: todayInfo.holiday, day: s.day, israel: info.openIsrael ?? '' }, tone: 'info' })
  }
  if (info.early && info.closeEt) {
    out.push({ id: 'halfDay', key: 'Half day ({reason}): NYSE closes at {et} NY, {israel} Israel', vars: { reason: info.earlyReason ?? '', et: info.closeEt, israel: info.closeIsrael ?? '' }, tone: 'warn' })
  }
  if (!calendarKnown(s.day)) {
    out.push({ id: 'calendar', key: 'The NYSE holiday calendar for {year} is not built in: every weekday is treated as a session', vars: { year: s.day.slice(0, 4) }, tone: 'warn' })
  }

  if (s.source === 'live' || s.source === 'scan') {
    const chip = workerChip(s.heartbeat ?? null, nowMs)
    if (chip.state === 'disconnected') out.push({ id: 'disconnected', key: 'TWS is disconnected: statuses are frozen until it reconnects', tone: 'error' })
    if (s.source === 'live' && phaseFor(s.day, nowMs) === 'open') {
      const lagMin = Math.round((s.heartbeat?.lagS ?? 0) / 60)
      const barAge = s.asOf && TIME.test(s.asOf) ? Math.floor((nowMs - etInstant(s.day, s.asOf)) / 60_000) : null
      const noBars = barAge != null && barAge > lagMin + BAR_STALE_MARGIN_MIN
      if (chip.state === 'offline' || chip.state === 'unknown' || noBars) {
        const min = chip.state === 'offline' ? chip.ageMin : barAge
        out.push(min != null
          ? { id: 'stale', key: 'No fresh data for {min} min: statuses are frozen and no alerts will come', vars: { min }, tone: 'error' }
          : { id: 'stale', key: 'No fresh data from the IBKR worker: statuses are frozen and no alerts will come', tone: 'error' })
      }
    }
    if (s.delayed && s.asOf) {
      const lag = s.heartbeat?.lagS
      const vars = { et: s.asOf, israel: israelTime(s.day, s.asOf) }
      out.push(lag != null && lag > 0
        ? { id: 'delayed', key: 'IBKR data {min} min delayed · as of {et} NY / {israel} Israel', vars: { ...vars, min: Math.round(lag / 60) }, tone: 'warn' }
        : { id: 'delayed', key: 'IBKR data delayed · as of {et} NY / {israel} Israel', vars, tone: 'warn' })
    }
    if (s.plans === 0) out.push({ id: 'empty', key: 'No stock meets the rules right now. Zero is a normal result.', tone: 'info' })
  }
  return out
}

/** Everything the /plan page shows. */
export interface PlanView {
  source: PlanSource
  day: string                        // the session shown
  phase: MarketPhase                 // `now` relative to `day`
  session: SessionInfo
  now: number                        // the clock used (the demo's own fictional clock in demo mode)
  asOf: string | null
  delayed: boolean
  rows: DayPlanRow[]
  sections: PlanSection[]
  banners: PlanBanner[]
  stored: StoredDayPlan[]            // live only: rows with updated_at, the merge base of the next poll
  updatedAt: string | null           // live only: `since` of the next poll
  scanDay: string | null
  openingDay: string | null
  heartbeat: Heartbeat | null
  result: EngineResult | null        // the browser engine run (demo and scan)
  scan: ScanInputs | null            // scan only: the inputs used, reused by the next poll while their stamps match
  /** The daily limit's count for `day`: the journal's trades opened that session (0 for a later session). */
  tradesToday: number
}

export interface PlanViewOptions {
  now: Date | number
  settings: PlanSettings
  /** The journal's trades opened today (ET, tradesOpenedOn(trades, etDay(now))). They count only for today's session:
   * the next session shown in the evening starts at 0 (risk-full@15:38-15:50). */
  tradesToday?: number
  /** takenKey() of those trades: their plans are not blocked by the limit (A). */
  takenToday?: readonly string[]
  /** The view held: a live view of the same day is refreshed incrementally (since = its updatedAt); a scan view's inputs
   * are reused while the scan and the opening bars are unchanged. */
  prev?: PlanView | null
  db?: Db | null
  /** Defaults to data.ts's isDemo. The demo never touches the network. */
  demo?: boolean
  gapStop70?: boolean
}

/** Load the page: the demo (no network); else the `day_plan` rows of the plan day (incremental when `prev` holds them);
 * else the browser engine on the evening scan when it is from the previous session; after the close, today's rows
 * (then today's scan) while the next session's data is missing; else a stale scan; else nothing. Never throws. */
export async function loadPlanView(o: PlanViewOptions): Promise<PlanView> {
  const nowMs = ms(o.now)
  const today = etDay(nowMs)
  // The limit counts the trades of the session they were opened on: a later session shown in the evening starts at 0.
  const limitOf = (d: string) => (d === today ? { tradesToday: o.tradesToday ?? 0, takenToday: o.takenToday ?? [] } : { tradesToday: 0, takenToday: [] as readonly string[] })
  if (o.demo ?? isDemo) {
    const demoDay = planDayAt(nowMs)
    const d = buildDemoDay(demoDay, { settings: o.settings, tradesToday: limitOf(demoDay).tradesToday })
    const rows = d.result.rows
    return finish({ source: 'demo', day: d.day, now: d.now, rows, stored: [], updatedAt: null, scanDay: null, openingDay: null, heartbeat: null, result: d.result,
      asOf: d.asOf, delayed: d.result.delayed, scan: null, tradesToday: limitOf(d.day).tradesToday })
  }
  const db = o.db === undefined ? defaultDb() : o.db
  const day = planDayAt(nowMs)
  if (!db) return finish(noneView(day, nowMs, limitOf(day).tradesToday))
  try {
    const hbP = loadHeartbeat(db)
    const live = async (d: string, showingToday: boolean): Promise<PlanView | null> => {
      const prev = o.prev && o.prev.source === 'live' && o.prev.day === d ? o.prev : null
      const res = await loadDayPlan(d, prev?.updatedAt ?? null, db)
      if (!res && !prev) return null
      const stored = res ? mergeDayPlan(prev?.stored ?? [], res.rows) : prev!.stored
      // The journal's limit applies to the backend's rows too (idempotent when the backend applied it already)
      const lim = limitOf(d)
      const rows = stored.map(s => s.row).filter(r => r.plans.length > 0)
        .map(r => ({ ...r, plans: sortPlans(applyDailyLimit(r.plans, lim.tradesToday, DAILY_TRADE_LIMIT, { day: d, taken: lim.takenToday })) }))
      const asOf = newestAsOf(rows)
      return finish({ source: 'live', day: d, now: nowMs, rows, stored, updatedAt: res?.updatedAt ?? prev!.updatedAt, scanDay: null, openingDay: null,
        heartbeat: await hbP, result: null, asOf, delayed: rows.some(r => r.delayed), scan: null, tradesToday: lim.tradesToday }, { showingToday })
    }
    const fromScan = async (d: string, inputs: ScanInputs, showingToday: boolean): Promise<PlanView> => {
      const lim = limitOf(d)
      const sp = planFromScan(inputs, { day: d, now: nowMs, settings: o.settings, ...lim, gapStop70: o.gapStop70 })
      const heartbeat = await hbP
      // No session bars after the opening bars: the sections run on the wall clock less the data delay, and plans whose
      // window passed after the last bar are labelled instead of sitting in Act now (A)
      const clock = scanClock(d, nowMs, sp.result.asOf, heartbeat?.lagS ?? null)
      const rows = markUntracked(sp.result.rows, { day: d, clock, asOf: sp.result.asOf })
      return finish({ source: 'scan', day: d, now: nowMs, rows, stored: [], updatedAt: null, scanDay: sp.scanDay, openingDay: sp.openingDay,
        heartbeat, result: sp.result, asOf: sp.result.asOf, delayed: sp.result.delayed, scan: inputs, tradesToday: lim.tradesToday }, { showingToday, staleScan: sp.stale, clock })
    }
    const v1 = await live(day, false)
    if (v1) return v1
    const held = o.prev?.scan ?? null
    const scan = await loadScanInputs(day, db, held)
    if (scan && scan.scanDay === prevSessionDay(day)) return fromScan(day, scan, false)
    if (today !== day && sessionInfo(today).open) {
      // After today's close: the next session's data is not there yet, so today's session is shown
      const v2 = await live(today, true)
      if (v2) return v2
      if (scan && scan.scanDay === prevSessionDay(today)) {
        // The same scan: reuse it (and today's opening bars when the last poll held them) instead of downloading again
        const scanToday = await loadScanInputs(today, db, held && held.openingDay === today ? held : scan)
        if (scanToday) return fromScan(today, scanToday, true)
      }
    }
    if (scan) return fromScan(day, scan, false)
    return finish({ ...noneView(day, nowMs, limitOf(day).tradesToday), heartbeat: await hbP })
  } catch {
    return finish(noneView(day, nowMs, limitOf(day).tradesToday))
  }
}

type ViewCore = Omit<PlanView, 'phase' | 'session' | 'sections' | 'banners'>

function noneView(day: string, now: number, tradesToday: number): ViewCore {
  return { source: 'none', day, now, rows: [], stored: [], updatedAt: null, scanDay: null, openingDay: null, heartbeat: null, result: null, asOf: null, delayed: false,
    scan: null, tradesToday }
}

function finish(v: ViewCore, extra: { showingToday?: boolean; staleScan?: boolean; clock?: string | null } = {}): PlanView {
  const plans = v.rows.reduce((n, r) => n + r.plans.length, 0)
  return {
    ...v, phase: phaseFor(v.day, v.now), session: sessionInfo(v.day),
    sections: toSections(v.rows, { day: v.day, clock: extra.clock !== undefined ? extra.clock : v.asOf }),
    banners: planState({ source: v.source, day: v.day, now: v.now, heartbeat: v.heartbeat, asOf: v.asOf, delayed: v.delayed, plans,
      scanDay: v.scanDay, staleScan: extra.staleScan, showingToday: extra.showingToday }),
  }
}
