// The long-term function's logic (lt spec §2.4, §3.2, §3.3 retries, §3.13, §3.14): pure, no Deno, no fetch, so vitest
// runs it. index.ts loads rows, calls these functions and writes what they return. Rules, metrics and the digest are the
// app's own modules, synced into _shared/scan by `npm run sync:shared`. Every output is a rule check from the course
// lessons, not a recommendation. A = assumption.
import { activeCriteria, type LtCriteria } from '../_shared/scan/ltCriteria.ts'
import { buildDigest, digestDrop, digestTrim, nextDigestLast, top10Reminder } from '../_shared/scan/ltDigest.ts'
import { screenAll } from '../_shared/scan/ltRules.ts'
import {
  isLtInputs, LT_PRICES_MAX_ROWS, type DigestInput, type DigestLast, type FactsStatus, type LtCompanyRow, type LtIndex, type LtInputs,
  type LtMetrics, type LtMode, type LtPriority, type PricePlanSymbol, type PricesRow, type PriceTier, type ScreenRow, type ScreenStatus,
} from '../_shared/scan/ltTypes.ts'
import type { SpIndex, WikiRow } from '../_shared/scan/ltWiki.ts'
import { ISRAEL_ZONE, sessionsBetween, zoneParts } from '../_shared/scan/marketClock.ts'
import { appToIb, companyKey, isSymbol } from '../_shared/scan/shareClass.ts'

// ------------------------------------------------------------------------------------------------ limits (spec §7)

/** The function's modes: the app's LtMode (synced, _shared/scan/ltTypes.ts) and the server-only 'filings' (filings.ts)
 * and 'scan_run' (a user's saved scan, scans.ts). */
export type Mode = LtMode | 'filings' | 'scan_run'
export const MODES: readonly Mode[] = ['universe', 'facts', 'build', 'refresh', 'price_plan', 'prices', 'digest', 'setup_check', 'filings', 'scan_run']
export type Caller = 'cron' | 'worker' | 'user'
/** Who may call each mode (spec §2.4): cron with x-cron-secret, the IBKR worker with x-ingest-secret, a signed-in user. */
export const MODE_CALLERS: Readonly<Record<Mode, readonly Caller[]>> = {
  universe: ['cron', 'user'], facts: ['cron'], build: ['user'], refresh: ['user'],
  price_plan: ['worker'], prices: ['worker'], digest: ['cron'], setup_check: ['user'], filings: ['cron'], scan_run: ['user'],
}
export const MIN_SECRET = 24
/** A 5-year history for 25 symbols is about 0.7 MB of JSON. */
export const MAX_BODY = 1_500_000
export const FACTS_MAX_PER_CALL = 12
/** Measured JSON parse time per call (spec §3.3; the Edge CPU limit is 2 s). */
export const PARSE_BUDGET_MS = 1_200
/** No new company is started after this much wall time (Edge wall limit 150 s). */
export const WALL_BUDGET_MS = 100_000
export const REFRESH_COOLDOWN_MS = 15_000
export const PRICE_BUDGET_DEFAULT = 300
export const PRICE_BUDGET_MAX = 2_000
/** Core ETFs of the allocation template (risk-diversification@01:03–02:29), priced every session. */
// Index ETFs, then the 11 SPDR sector ETFs: priced daily at tier 0 so the six- and twelve-month sector comparison
// reads lt_prices instead of calling FMP each time a tab opens.
export const CORE_ETFS: readonly string[] = ['QQQ', 'SPY', 'IWM', 'SMH', 'XLK', 'XLF', 'XLV', 'XLE', 'XLI', 'XLY', 'XLP', 'XLU', 'XLB', 'XLRE', 'XLC']
export const QQQ_TOP = 15
/** Bars per price row (5 years of sessions plus margin). */
export const MAX_BARS = 1_400
export const LEAVER_KEEP_DAYS = 90
export const PRICE_KEEP_DAYS_REST = 40
export const PRICE_KEEP_YEARS = 10
/** Extras without a GICS sector whose SIC code is looked up per universe run (SEC calls 150 ms apart). */
export const SIC_LOOKUPS_PER_RUN = 20
export const NO_CONTRACT = 'no_contract'
export const NO_CONTRACT_SKIP_DAYS = 7

const DAY_MS = 86_400_000
const MIN_MS = 60_000
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const iso = (ms: number) => new Date(ms).toISOString()
export const daysBefore = (day: string, n: number) => iso(Date.parse(`${day}T00:00:00Z`) - n * DAY_MS).slice(0, 10)

// ------------------------------------------------------------------------------------------------ auth

/** Constant-time string comparison (as in ingest). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
export const secretUsable = (s: string | null | undefined): s is string => typeof s === 'string' && s.length >= MIN_SECRET

export type AuthDecision =
  | { ok: true; caller: 'cron' | 'worker' }
  | { ok: false; status: 401 | 500; error: string; key: string }
  | null

/** A shared-secret caller from its header; null when neither header is sent (the caller is then checked as a user). The
 * error names the secret, never its value. */
export function secretCaller(h: { cron: string | null; ingest: string | null }, s: { cron?: string; ingest?: string }): AuthDecision {
  if (h.cron != null) {
    if (!secretUsable(s.cron)) return { ok: false, status: 500, error: 'LT_CRON_SECRET is not set (min 24 chars)', key: 'lt_cron_secret_missing' }
    return safeEqual(h.cron, s.cron) ? { ok: true, caller: 'cron' } : { ok: false, status: 401, error: 'Unauthorized', key: 'unauthorized' }
  }
  if (h.ingest != null) {
    if (!secretUsable(s.ingest)) return { ok: false, status: 500, error: 'INGEST_SECRET is not set (min 24 chars)', key: 'ingest_secret_missing' }
    return safeEqual(h.ingest, s.ingest) ? { ok: true, caller: 'worker' } : { ok: false, status: 401, error: 'Unauthorized', key: 'unauthorized' }
  }
  return null
}

// ------------------------------------------------------------------------------------------------ requests

export type LtRequest =
  | { mode: 'universe' }
  | { mode: 'facts' | 'build'; max: number }
  | { mode: 'refresh'; symbol: string }
  | { mode: 'price_plan'; budget: number }
  | { mode: 'prices'; rows: PricesRow[] }
  | { mode: 'digest'; dryRun: boolean }
  | { mode: 'setup_check' }
  | { mode: 'filings'; dryRun: boolean }
  | { mode: 'scan_run'; scanId: string }
export type Parsed = { ok: true; req: LtRequest } | { ok: false; error: string; key: string }

const bad = (error: string, key: string): Parsed => ({ ok: false, error, key })
const intIn = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi

/** One price row: an app symbol, [day, close > 0] bars (at most MAX_BARS, later days win on duplicates), err ≤ 40 chars. */
export function parsePricesRow(v: unknown): PricesRow | null {
  const o = v as { s?: unknown; bars?: unknown; err?: unknown } | null
  if (!o || typeof o !== 'object') return null
  const s = typeof o.s === 'string' ? o.s.toUpperCase() : ''
  if (!isSymbol(s) || !Array.isArray(o.bars) || o.bars.length > MAX_BARS) return null
  if (o.err !== undefined && (typeof o.err !== 'string' || o.err.length > 40 || !/^[\w.:-]+$/.test(o.err))) return null
  const byDay = new Map<string, number>()
  for (const b of o.bars) {
    if (!Array.isArray(b) || b.length !== 2 || typeof b[0] !== 'string' || !DAY_RE.test(b[0]) || !finite(b[1]) || b[1] <= 0 || b[1] > 1e7) return null
    byDay.set(b[0], b[1])
  }
  const bars = [...byDay].sort((a, b) => (a[0] < b[0] ? -1 : 1)) as [string, number][]
  return o.err === undefined ? { s, bars } : { s, bars, err: o.err as string }
}

/** The body `{mode, …}` of spec §2.4, checked; numbers out of range are refused, not clamped. */
export function parseRequest(body: unknown): Parsed {
  const o = body as Record<string, unknown> | null
  if (!o || typeof o !== 'object' || Array.isArray(o)) return bad('Expected a JSON object', 'bad_request')
  const mode = o.mode as Mode
  if (!MODES.includes(mode)) return bad('Unknown mode', 'bad_mode')
  switch (mode) {
    case 'universe': case 'setup_check': return { ok: true, req: { mode } }
    case 'facts': case 'build':
      if (o.max !== undefined && !intIn(o.max, 1, FACTS_MAX_PER_CALL)) return bad(`max must be 1-${FACTS_MAX_PER_CALL}`, 'bad_max')
      return { ok: true, req: { mode, max: (o.max as number | undefined) ?? FACTS_MAX_PER_CALL } }
    case 'refresh': {
      const s = typeof o.symbol === 'string' ? o.symbol.trim().toUpperCase() : ''
      return isSymbol(s) ? { ok: true, req: { mode, symbol: s } } : bad('Invalid symbol', 'bad_symbol')
    }
    case 'price_plan':
      if (o.budget !== undefined && !intIn(o.budget, 1, PRICE_BUDGET_MAX)) return bad(`budget must be 1-${PRICE_BUDGET_MAX}`, 'bad_budget')
      return { ok: true, req: { mode, budget: (o.budget as number | undefined) ?? PRICE_BUDGET_DEFAULT } }
    case 'prices': {
      if (!Array.isArray(o.rows) || o.rows.length === 0 || o.rows.length > LT_PRICES_MAX_ROWS) return bad(`Expected 1-${LT_PRICES_MAX_ROWS} rows`, 'bad_rows')
      const rows: PricesRow[] = []
      for (const r of o.rows) {
        const p = parsePricesRow(r)
        if (!p) return bad('Invalid price row', 'bad_row')
        rows.push(p)
      }
      return { ok: true, req: { mode, rows } }
    }
    case 'digest': case 'filings':
      if (o.dryRun !== undefined && typeof o.dryRun !== 'boolean') return bad('dryRun must be a boolean', 'bad_request')
      return { ok: true, req: { mode, dryRun: o.dryRun === true } }
    case 'scan_run':
      return typeof o.scanId === 'string' && UUID_RE.test(o.scanId) ? { ok: true, req: { mode, scanId: o.scanId.toLowerCase() } } : bad('scanId must be a UUID', 'bad_scan_id')
  }
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ------------------------------------------------------------------------------------------------ facts retries (§3.3)

/** 'deferred': the run's wall budget, not the source, stopped the company; it is released without a failure count. */
export type FactsOutcome = 'ok' | 'too_large' | 'missing' | 'failed' | 'deferred'
export const FACTS_OK_DAYS = 7
export const FACTS_MISSING_DAYS = 30
export const FACTS_FAILED_DAYS = 7
export const FACTS_RETRY_MIN = 15
export const FACTS_MAX_FAILS = 4

export interface FactsState { facts_status: FactsStatus; facts_next_at: string; facts_attempts: number; claimed_at: null; facts_at?: string }

/** Next facts state. Success: again in 7 days (too_large keeps its status so the next run goes straight to the concept
 * files). 404: missing for 30 days. Failure n: retry after 15 min × 2^(n−1), at most a day; the fourth marks failed for
 * 7 days. */
export function backoff(prev: { facts_status: FactsStatus; facts_attempts: number }, outcome: Exclude<FactsOutcome, 'deferred'>, now: number): FactsState {
  if (outcome === 'ok' || outcome === 'too_large') {
    return { facts_status: outcome, facts_next_at: iso(now + FACTS_OK_DAYS * DAY_MS), facts_attempts: 0, claimed_at: null, facts_at: iso(now) }
  }
  if (outcome === 'missing') return { facts_status: 'missing', facts_next_at: iso(now + FACTS_MISSING_DAYS * DAY_MS), facts_attempts: 0, claimed_at: null }
  const n = prev.facts_attempts + 1
  if (n >= FACTS_MAX_FAILS) return { facts_status: 'failed', facts_next_at: iso(now + FACTS_FAILED_DAYS * DAY_MS), facts_attempts: 0, claimed_at: null }
  const wait = Math.min(FACTS_RETRY_MIN * MIN_MS * 2 ** (n - 1), DAY_MS)
  return { facts_status: prev.facts_status === 'failed' ? 'due' : prev.facts_status, facts_next_at: iso(now + wait), facts_attempts: n, claimed_at: null }
}

// ------------------------------------------------------------------------------------------------ universe (§3.2)

export type CompanyCore = Pick<LtCompanyRow, 'symbol' | 'cik' | 'name' | 'sector' | 'sub_industry' | 'sector_src' | 'sic' | 'indexes' | 'in_universe' | 'removed_at' | 'priority'>
export interface IndexMembers { index: SpIndex; ok: boolean; rows: WikiRow[] }
export interface Extra { s: string; cik: string | null; name: string | null; index: Extract<LtIndex, 'held' | 'top10' | 'extra' | 'qqq'> }
export interface UniverseMerge {
  /** Membership columns for every current or leaving company (one key set, so one PostgREST upsert). */
  upserts: CompanyCore[]
  added: string[]
  removed: string[]
  /** Companies out of the universe for more than LEAVER_KEEP_DAYS: delete (cascades to facts and metrics). */
  purge: string[]
  counts: { sp500: number; sp400: number; sp600: number; extra: number }
  /** Indexes whose new list failed its sanity check: their previous members were kept. */
  kept: SpIndex[]
}

const PRIORITY0: ReadonlySet<LtIndex> = new Set<LtIndex>(['held', 'top10', 'extra', 'qqq'])
const INDEX_ORDER: readonly LtIndex[] = ['sp500', 'sp400', 'sp600', 'qqq', 'held', 'top10', 'extra']

/** New membership against the stored companies. An index whose parse failed keeps its previous members (spec §7).
 * Priority 0 = held, Top 10, extras and the QQQ top 15; 1 = last pass or near; 2 = the rest. Leavers get removed_at
 * (kept LEAVER_KEEP_DAYS, then purged). Facts columns are never touched here, so new rows take their defaults (due now). */
export function mergeUniverse(prev: CompanyCore[], members: IndexMembers[], extras: Extra[], passNear: Iterable<string>, now: number): UniverseMerge {
  const old = new Map(prev.map(r => [r.symbol, r]))
  const next = new Map<string, CompanyCore>()
  const kept: SpIndex[] = []
  const touch = (s: string, base: Partial<CompanyCore>, index: LtIndex) => {
    const cur = next.get(s) ?? { ...(old.get(s) ?? { symbol: s, cik: null, name: null, sector: null, sub_industry: null, sector_src: null, sic: null }), indexes: [] as LtIndex[], in_universe: true, removed_at: null, priority: 2 as LtPriority }
    for (const [k, v] of Object.entries(base)) if (v != null) (cur as unknown as Record<string, unknown>)[k] = v
    if (!cur.indexes.includes(index)) cur.indexes = [...cur.indexes, index]
    next.set(s, cur)
  }
  for (const m of members) {
    if (m.ok) {
      for (const r of m.rows) if (isSymbol(r.s)) touch(r.s, { cik: r.cik, name: r.name, sector: r.sector, sub_industry: r.subIndustry, sector_src: 'gics' }, m.index)
    } else {
      kept.push(m.index)
      for (const r of prev) if (r.in_universe && r.indexes.includes(m.index)) touch(r.symbol, {}, m.index)
    }
  }
  for (const e of extras) if (isSymbol(e.s)) touch(e.s, { cik: e.cik, name: e.name }, e.index)
  const pn = new Set(passNear)
  for (const r of next.values()) {
    r.indexes = INDEX_ORDER.filter(i => r.indexes.includes(i))
    r.priority = r.indexes.some(i => PRIORITY0.has(i)) ? 0 : pn.has(r.symbol) ? 1 : 2
  }
  const added = [...next.keys()].filter(s => !old.get(s)?.in_universe).sort()
  const removed: string[] = []
  const purge: string[] = []
  const leavers: CompanyCore[] = []
  for (const r of prev) {
    if (next.has(r.symbol)) continue
    if (r.in_universe) {
      removed.push(r.symbol)
      leavers.push({ ...r, indexes: [], in_universe: false, removed_at: iso(now), priority: 2 })
    } else if (!r.removed_at || Date.parse(r.removed_at) < now - LEAVER_KEEP_DAYS * DAY_MS) purge.push(r.symbol)
  }
  const all = [...next.values()]
  const n = (i: LtIndex) => all.filter(r => r.indexes.includes(i)).length
  const extra = all.filter(r => !r.indexes.some(i => i === 'sp500' || i === 'sp400' || i === 'sp600')).length
  return {
    upserts: [...all, ...leavers].sort((a, b) => (a.symbol < b.symbol ? -1 : 1)),
    added, removed: removed.sort(), purge: purge.sort(), kept,
    counts: { sp500: n('sp500'), sp400: n('sp400'), sp600: n('sp600'), extra },
  }
}

// ------------------------------------------------------------------------------------------------ owner data

export interface TradeLot { symbol: string; entry_price: number | string; quantity: number | string }
export interface HeldName { s: string; cost: number; qty: number }

/** Open LONG LONG_TERM lots (the caller filters the query) folded per company (GOOG → GOOGL). */
export function heldFromTrades(rows: TradeLot[]): HeldName[] {
  const m = new Map<string, HeldName>()
  for (const r of rows) {
    const price = Number(r.entry_price), qty = Number(r.quantity)
    if (!isSymbol(r.symbol) || !(price > 0) || !(qty > 0)) continue
    const s = companyKey(r.symbol)
    const h = m.get(s) ?? { s, cost: 0, qty: 0 }
    h.cost += price * qty
    h.qty += qty
    m.set(s, h)
  }
  return [...m.values()].sort((a, b) => (a.s < b.s ? -1 : 1))
}

/** prefs.top10.symbols and prefs.ltExtras (account_settings.prefs), symbols only. */
export function pricePins(prefs: unknown): string[] {
  const pins = (prefs as {ltPins?: {include?: unknown; exclude?: unknown}} | null)?.ltPins
  if (!Array.isArray(pins?.include)) return []
  const excluded = new Set(Array.isArray(pins.exclude) ? pins.exclude : [])
  return [...new Set(pins.include.filter(isSymbol))].filter(s => !excluded.has(s)).slice(0, 50)
}

export function prefSymbols(prefs: unknown): { top10: string[]; extras: string[] } {
  const p = (prefs && typeof prefs === 'object' ? prefs : {}) as { top10?: { symbols?: unknown }; ltExtras?: unknown }
  const list = (v: unknown, max: number) => (Array.isArray(v) ? [...new Set(v.filter(isSymbol))].slice(0, max) : [])
  return { top10: list(p.top10?.symbols, 30), extras: list(p.ltExtras, 50) }
}

/** The digest owner (spec §2.4): LT_OWNER_USER_ID, else the only account_settings row, else owner_ambiguous. */
export function ownerFrom(secret: string | undefined, settings: { user_id: string }[]): { ok: true; userId: string } | { ok: false; key: 'owner_ambiguous' } {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (secret && uuid.test(secret.trim())) return { ok: true, userId: secret.trim() }
  return settings.length === 1 && uuid.test(settings[0].user_id) ? { ok: true, userId: settings[0].user_id } : { ok: false, key: 'owner_ambiguous' }
}

/** Newest valid inputs per company (rows newest first), keyed by companyKey as the app's latestInputs: inputs saved
 * under GOOG apply to GOOGL. */
export function latestInputs(rows: { symbol: string; data: unknown }[]): Record<string, LtInputs> {
  const out: Record<string, LtInputs> = {}
  for (const r of rows) {
    if (!isSymbol(r.symbol) || !isLtInputs(r.data)) continue
    const k = companyKey(r.symbol)
    if (!(k in out)) out[k] = r.data
  }
  return out
}

/** lt_metrics.m values that look like LtMetrics (v 1, a symbol, a flags list). */
export const validMetrics = (rows: { m: unknown }[]): LtMetrics[] =>
  rows.map(r => r.m as LtMetrics).filter(m => !!m && typeof m === 'object' && m.v === 1 && isSymbol(m.s) && Array.isArray(m.flags))

export type StoredLast = DigestLast & { dropSteps?: number | null }
const STATUSES: readonly ScreenStatus[] = ['pass', 'near', 'data', 'fail']
/** lt_reference 'digest_last'.data, checked; null when absent or malformed. */
export function parseDigestLast(v: unknown): StoredLast | null {
  const o = v as StoredLast | null
  if (!o || typeof o !== 'object' || typeof o.day !== 'string' || !Array.isArray(o.passes) || !o.status || typeof o.status !== 'object') return null
  const status: Record<string, ScreenStatus> = {}
  for (const [s, st] of Object.entries(o.status)) if (isSymbol(s) && STATUSES.includes(st)) status[s] = st
  return { day: o.day, passes: o.passes.filter(isSymbol), status, dropSteps: finite(o.dropSteps) ? o.dropSteps : null }
}
/** Last pass or near (price plan tier 1, universe priority 1). */
export const passNearOf = (last: StoredLast | null): string[] =>
  last ? Object.entries(last.status).filter(([, st]) => st === 'pass' || st === 'near').map(([s]) => s) : []

// ------------------------------------------------------------------------------------------------ price plan (§3.13)

export interface PlanCompany { symbol: string; priority: LtPriority; price_day: string | null; price_err_until: string | null; in_universe: boolean }
export interface PlanPricesInput {
  day: string
  open: boolean
  now: number
  budget: number
  companies: PlanCompany[]
  held: string[]
  passNear: string[]
  /** Symbols with a close stored for `day` already. */
  pricedToday: ReadonlySet<string>
  /** Tier-0 symbols with about a year of closes stored (else the worker asks for '5 Y'). */
  withHistory: ReadonlySet<string>
  /** More tier-0 symbols: the active rule set's add-on-drop index when it is not a core ETF. */
  extra0?: string[]
}

/** What the worker prices tonight: tier 0 (core ETFs, held, priority-0 companies) every session, tier 1 last pass/near
 * older than 2 sessions, tier 2 oldest price_day first; a symbol in its no_contract skip window or already priced today
 * is left out; budget cuts tier 2 first. A closed session plans nothing. */
export function planPrices(i: PlanPricesInput): { due: number; symbols: PricePlanSymbol[] } {
  if (!i.open) return { due: 0, symbols: [] }
  const skip = new Set(i.companies.filter(c => c.price_err_until && Date.parse(c.price_err_until) > i.now).map(c => c.symbol))
  const seen = new Set<string>()
  const out: PricePlanSymbol[] = []
  const add = (s: string, tier: PriceTier) => {
    if (seen.has(s) || !isSymbol(s)) return
    seen.add(s)
    if (skip.has(s) || i.pricedToday.has(s)) return
    out.push({ s, ib: appToIb(s), hist: tier === 0 && !i.withHistory.has(s), tier })
  }
  const live = i.companies.filter(c => c.in_universe)
  for (const s of CORE_ETFS) add(s, 0)
  for (const s of [...(i.extra0 ?? [])].sort()) add(s, 0)
  for (const s of [...i.held].sort()) add(s, 0)
  for (const c of live) if (c.priority === 0) add(c.symbol, 0)
  const byDay = new Map(live.map(c => [c.symbol, c.price_day]))
  const age = (d: string | null | undefined) => {
    if (!d) return null
    try { return sessionsBetween(d, i.day) } catch { return null }
  }
  for (const s of [...i.passNear].sort()) {
    const a = age(byDay.get(s))
    if (byDay.has(s) && (a == null || a > 2)) add(s, 1)
  }
  const rest = live.filter(c => !seen.has(c.symbol))
    .sort((a, b) => (a.price_day ?? '') < (b.price_day ?? '') ? -1 : (a.price_day ?? '') > (b.price_day ?? '') ? 1 : a.symbol < b.symbol ? -1 : 1)
  for (const c of rest) add(c.symbol, 2)
  return { due: out.length, symbols: out.slice(0, i.budget) }
}

// ------------------------------------------------------------------------------------------------ prices (§2.4)

export interface PricesPlan {
  closes: { symbol: string; day: string; close: number }[]
  /** Newest bar per symbol that has bars. */
  latest: Record<string, { day: string; close: number }>
  noContract: string[]
  errors: { s: string; err: string }[]
}
export function pricesPlan(rows: PricesRow[]): PricesPlan {
  const out: PricesPlan = { closes: [], latest: {}, noContract: [], errors: [] }
  for (const r of rows) {
    for (const [day, close] of r.bars) out.closes.push({ symbol: r.s, day, close })
    const last = r.bars[r.bars.length - 1]
    if (last) out.latest[r.s] = { day: last[0], close: last[1] }
    if (r.err === NO_CONTRACT) out.noContract.push(r.s)
    else if (r.err) out.errors.push({ s: r.s, err: r.err })
  }
  return out
}

// ------------------------------------------------------------------------------------------------ digest (§3.14)

export interface DigestData {
  today: string
  now: number
  metrics: LtMetrics[]
  criteriaRows: { version: number; config: unknown }[]
  inputs: Record<string, LtInputs>
  held: HeldName[]
  last: StoredLast | null
  counts: { universe: number; facts: number }
  priceDay: string | null
  metricsRanAt: string | null
  /** Closes of criteria.review.addOnDrop.index, day → close. */
  indexCloses: Record<string, number>
  link: string
}

/** P/E for the P/E-and-gain line: price ÷ the typed non-GAAP TTM EPS when there is one, else GAAP TTM P/E (A, as
 * ltPlan.top10Pe). */
export function heldPe(m: LtMetrics | undefined, i: LtInputs | undefined): number | null {
  if (!m) return null
  if (i?.ttmEpsAdj && i.ttmEpsAdj > 0 && finite(m.price) && m.price > 0) return m.price / i.ttmEpsAdj
  return finite(m.pe) ? m.pe : null
}

/** Screen with the owner's active rule set (ltRules, the browser's code) and assemble the digest. */
export function digestRun(d: DigestData): { text: string; rows: ScreenRow[]; criteria: LtCriteria; store: StoredLast; input: DigestInput } {
  const criteria = activeCriteria(d.criteriaRows).criteria
  const rows = screenAll(d.metrics, criteria, d.inputs, { today: d.today })
  const bySymbol = new Map(d.metrics.map(m => [companyKey(m.s), m]))
  const held = d.held.map(h => h.s)
  const trim = digestTrim(d.held.map(h => {
    const m = bySymbol.get(companyKey(h.s))
    return { s: h.s, cost: h.cost, value: m && finite(m.price) ? m.price * h.qty : null, pe: heldPe(m, d.inputs[companyKey(h.s)]) }
  }), criteria.review.trim)
  const marketDrop = digestDrop(d.indexCloses, criteria.review.addOnDrop, d.today, d.last?.dropSteps ?? null)
  const input: DigestInput = {
    etDay: d.today, israelTime: zoneParts(d.now, ISRAEL_ZONE).time, rows, held, last: d.last,
    top10: criteria.review.topTen.enabled ? top10Reminder(d.today) : null,
    freshness: { universe: d.counts.universe, facts: d.counts.facts, priceDay: d.priceDay, metricsRanAt: d.metricsRanAt },
    link: d.link, marketDrop, trim,
  }
  const store: StoredLast = { ...nextDigestLast(input), dropSteps: marketDrop?.steps ?? d.last?.dropSteps ?? null }
  return { text: buildDigest(input, criteria), rows, criteria, store, input }
}

/** The add-on-drop index to price every session and keep (tier 0, retention) when the rule is on: [] when off or a
 * core ETF already. */
export function dropIndexOf(c: LtCriteria): string[] {
  const a = c.review.addOnDrop
  return a.mode !== 'off' && isSymbol(a.index) && !CORE_ETFS.includes(a.index) ? [a.index] : []
}

/** Day a year and a bit before `day`: tier-0 symbols with a close in [day − 380, day − 350] have about 250 sessions (A). */
export const historyWindow = (day: string): [string, string] => [daysBefore(day, 380), daysBefore(day, 350)]
