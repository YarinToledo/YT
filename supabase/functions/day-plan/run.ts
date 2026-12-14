// The day-plan function's logic (day-plan spec §2 "day-plan Edge Function"): pure, no Deno, no fetch. index.ts loads the
// rows, calls these functions and writes what they return. The rules are the app's own engine (synced into
// _shared/scan by `npm run sync:shared`). Every plan and message is a rule check from the course lessons, not a
// recommendation; statuses describe what the rule's order would have done, not the user's fills. A = assumption.
import { parseSessionRow, type SessionRow } from '../_shared/scan/intraday.ts'
import { etDay, etInstant, nextSessionDay, sessionInfo } from '../_shared/scan/marketClock.ts'
import {
  alertMessages, diffEvents, eodMessages, listedPlans, preopenMessages, type MessageContext, type PlanEvent, type SentAlert,
} from '../_shared/scan/planAlerts.ts'
import { evaluateSession, scanStockType, sessionRowsFromScan, type ScanCandidate, type WatchHint } from '../_shared/scan/planEngine.ts'
import { parsePlanSettings, strategyHorizon, takenKey } from '../_shared/scan/planRisk.ts'
import { parseDayPlan } from '../_shared/scan/planRows.ts'
import { isClosedStatus, type DayPlanRow, type Plan, type PlanSettings } from '../_shared/scan/planTypes.ts'
import { blockForLoss, lossBlocked, type LossState } from './loss.ts'
import { earningsAlert, earningsMessage, reportsIn, withEarnings, type Calendar } from './earnings.ts'

export type Mode = 'preopen' | 'live' | 'eod' | 'test'
export const MODES: readonly Mode[] = ['preopen', 'live', 'eod', 'test']
/** session_bars read per live/eod call (spec §2), SPY added. */
export const LIVE_SYMBOLS = 40
/** Telegram messages a day at most (spec §2 Dedupe, A). */
export const DAILY_MESSAGE_CAP = 30
/** day_plan and plan_alerts rows are kept this many days (spec §2 retention). */
export const KEEP_DAYS = 30
/** As ingest checks symbols (without the space): a symbol ingest stored is never refused here. */
export const SYMBOL = /^[A-Z0-9.\-]{1,12}$/

export interface DayPlanRequest { mode: Mode; symbols: string[] | null; send: boolean }

/** The request body: `{mode, symbols?, send?}`. Symbols are upper-cased, checked and deduped; more than LIVE_SYMBOLS
 * (SPY included) is refused rather than cut silently. send defaults to true. */
export function parseRequest(body: unknown): { ok: true; req: DayPlanRequest } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Expected a JSON object' }
  const b = body as Record<string, unknown>
  if (!MODES.includes(b.mode as Mode)) return { ok: false, error: "mode must be 'preopen', 'live', 'eod' or 'test'" }
  if (b.send !== undefined && typeof b.send !== 'boolean') return { ok: false, error: 'send must be a boolean' }
  let symbols: string[] | null = null
  if (b.symbols !== undefined && b.symbols !== null) {
    if (!Array.isArray(b.symbols) || b.symbols.length > 200) return { ok: false, error: `symbols must be a list of up to ${LIVE_SYMBOLS} symbols` }
    const up = b.symbols.map(s => (typeof s === 'string' ? s.trim().toUpperCase() : ''))
    if (up.some(s => !SYMBOL.test(s))) return { ok: false, error: 'Invalid symbol' }
    symbols = [...new Set(up)]
    if (symbols.length > LIVE_SYMBOLS) return { ok: false, error: `symbols must be a list of up to ${LIVE_SYMBOLS} symbols` }
  }
  return { ok: true, req: { mode: b.mode as Mode, symbols, send: b.send !== false } }
}

// ---------------------------------------------------------------------------------------------------------------
// Inputs as index.ts loads them
// ---------------------------------------------------------------------------------------------------------------

/** A market_signals row (session_bars, day_plan or daily_scan). */
export interface SignalRow { symbol: string | null; trading_day: string; payload: unknown }
/** An account_settings row (`prefs,starting_capital,risk_per_trade_pct,user_id`). */
export interface SettingsRow { user_id?: string | null; prefs?: unknown }
/** A journal trade (`symbol,direction,status,opened_at,investment_horizon`). */
export interface TradeRow { symbol?: unknown; direction?: unknown; status?: unknown; opened_at?: unknown; investment_horizon?: unknown }

export interface RunContext {
  settings: PlanSettings
  msg: MessageContext
  /** The single user's id when exactly one settings row exists (trades are then filtered to that user). */
  userId: string | null
}

const toNum = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string' || v.trim() === '') return null
  const n = Number(v.trim())
  return Number.isFinite(n) ? n : null
}
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {})

/** Settings and the risk unit from account_settings, used only when exactly one row exists (spec §2; otherwise the
 * defaults and R only). */
export function contextFrom(rows: readonly SettingsRow[] | null, appUrl: string | null): RunContext {
  if (!rows || rows.length !== 1) return { settings: parsePlanSettings(undefined), msg: { riskUnit: null, riskUsd: null, appUrl }, userId: null }
  const prefs = obj(rows[0].prefs)
  const usd = toNum(prefs.riskUsd)
  return {
    settings: parsePlanSettings(prefs.plan),
    msg: { riskUnit: prefs.riskUnit === 'usd' ? 'usd' : 'pct', riskUsd: prefs.riskUnit === 'usd' && usd != null && usd > 0 ? usd : null, appUrl },
    userId: typeof rows[0].user_id === 'string' ? rows[0].user_id : null,
  }
}

/** ET midnight of `day` as an ISO instant (the trades query: opened_at ≥ this). */
export const etMidnightIso = (day: string) => new Date(etInstant(day, '00:00')).toISOString()

/** The journal's trades opened on the ET session `day` (OPEN or CLOSED; long-term buys not counted), as the app counts
 * them (sessionData.tradesOpenedOn): how many, and takenKey() of each. */
export function tradesOn(trades: readonly TradeRow[] | null, day: string): { n: number; taken: string[] } {
  let n = 0
  const taken: string[] = []
  for (const t of trades ?? []) {
    if (t.status !== 'OPEN' && t.status !== 'CLOSED') continue
    if (t.investment_horizon === 'LONG_TERM') continue
    const at = typeof t.opened_at === 'string' ? Date.parse(t.opened_at) : NaN
    if (!Number.isFinite(at) || etDay(at) !== day || typeof t.symbol !== 'string') continue
    n += 1
    taken.push(takenKey(t.symbol, t.direction === 'SHORT' ? 'short' : 'long'))
  }
  return { n, taken: taken.sort() }
}

/** Stored day_plan rows parsed, by symbol (the rows of one day). */
export function parseStored(rows: readonly SignalRow[], day: string): Map<string, DayPlanRow> {
  const out = new Map<string, DayPlanRow>()
  for (const r of rows) {
    if (!r.symbol || r.trading_day !== day) continue
    const row = parseDayPlan(r.symbol, day, r.payload)
    if (row) out.set(row.symbol, row)
  }
  return out
}

/** Open multi-day plans to carry into `day` (spec §2 "open multi-day day_plan rows"): per symbol, the plans of the
 * day's own stored row when it exists (written by an earlier run for `day`), otherwise of the latest earlier day's row.
 * The engine keeps only multi-day plans with an earlier entry day and drops those that closed before `day`. */
export function carriedPlans(today: ReadonlyMap<string, DayPlanRow>, earlier: ReadonlyMap<string, DayPlanRow>, day: string): Plan[] {
  const out: Plan[] = []
  for (const s of new Set([...earlier.keys(), ...today.keys()])) {
    const row = today.get(s) ?? earlier.get(s)!
    out.push(...row.plans.filter(p => p.entryDay < day && strategyHorizon(p) === 'multi'))
  }
  return out
}

/** Keys sorted at every level, undefined dropped: equal payloads give equal text whatever order jsonb returns. */
export function canon(x: unknown): string {
  if (x === undefined) return 'null'
  if (x === null || typeof x !== 'object') return JSON.stringify(x)
  if (Array.isArray(x)) return `[${x.map(v => (v === undefined ? 'null' : canon(v))).join(',')}]`
  const o = x as Record<string, unknown>
  return `{${Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`
}

export interface Upsert { kind: 'day_plan'; trading_day: string; symbol: string; payload: DayPlanRow }

/** The rows that differ from what is stored (spec: only changed day_plan rows are upserted). */
export function changedRows(next: readonly DayPlanRow[], stored: readonly SignalRow[], day: string): Upsert[] {
  const before = new Map(stored.filter(r => r.symbol && r.trading_day === day).map(r => [r.symbol!, canon(r.payload)]))
  return next.filter(r => before.get(r.symbol) !== canon(r)).map(r => ({ kind: 'day_plan', trading_day: day, symbol: r.symbol, payload: r }))
}

// ---------------------------------------------------------------------------------------------------------------
// Modes
// ---------------------------------------------------------------------------------------------------------------

/** A plan_alerts row to insert before sending. */
export interface AlertRow { plan_key: string; event: string; trading_day: string }

export interface RunResult {
  day: string | null
  upserts: Upsert[]
  /** New events (setup, update, limit, status), not yet deduped against concurrent runs. */
  events: PlanEvent[]
  /** Rows to insert for this run besides the events (preopen's evening message and its setups, eod's summary). */
  extraAlerts: AlertRow[]
  /** Messages that do not depend on which events survive the dedupe (evening plan, eod summary). Sent only when the
   * first extraAlert row is new. */
  fixedMessages: string[]
  /** Reply fields (index.ts adds `sent`, `events` after the dedupe). */
  reply: Record<string, unknown>
  watch: WatchHint[]
  /** How messages show sizes and the app link (from the settings row). */
  msg: MessageContext
  /** live: today's daily loss state (loss.ts), for the 75% / 100% alerts; absent when not checked. */
  loss?: LossState | null
  /** live: symbol → report date for the open plans with an earnings note (earnings.ts); index.ts warns once per symbol
   * and day, for the symbols of the setups it sends. */
  reports?: Map<string, string>
}

const EMPTY = (reply: Record<string, unknown>, msg: MessageContext): RunResult => ({ day: null, upserts: [], events: [], extraAlerts: [], fixedMessages: [], reply, watch: [], msg })

export interface PreopenInput {
  now: number
  /** Trading day of the newest daily_scan (null without one). */
  scanDay: string | null
  scan: readonly SignalRow[]
  /** day_plan rows of the next session (from an earlier preopen run) and of the latest day before it. */
  nextStored: readonly SignalRow[]
  earlierStored: readonly SignalRow[]
  earlierDay: string | null
  sent: readonly SentAlert[]
  ctx: RunContext
  /** Symbols of the open holdings (journal trades with status OPEN; holdingSymbols()). They are added to `keep`, so the
   * worker's evening scan fetches their daily bars even when no plan holds them (the portfolio's price fallback).
   * null or missing: plan-only keep (for example when the trades read failed). */
  holdings?: readonly string[] | null
  /** The earnings calendar (earnings.ts); null or absent: no earnings notes. */
  earnings?: Calendar | null
}

/** The worker's symbol pattern (worker.py SYMBOL): a symbol it would drop from `keep` is not sent. */
export const WORKER_SYMBOL = /^[A-Z][A-Z0-9.\-]{0,11}$/
/** At most this many holdings are added to `keep` (each costs the worker a year of daily bars every evening and a
 * daily_scan row the next preopen reads). */
export const MAX_KEEP_HOLDINGS = 50
/** The preopen daily_scan read: one scan is ~230 rows (scanners, gainers/losers, index ETFs, movers, KEEP). */
export const SCAN_READ_LIMIT = 1000

/** The open holdings' trades read (PostgREST path), limited to the single user when contextFrom found one (as the
 * live trades read): the service role bypasses RLS. */
export function holdingsPath(userId: string | null): string {
  return 'trades?select=symbol,status&status=eq.OPEN' + (userId ? `&user_id=eq.${encodeURIComponent(userId)}` : '') + '&limit=1000'
}

/** The open holdings' symbols via `read` (index.ts select). A failed read is logged (its message only) and gives null:
 * the preopen then keeps plan-only `keep` and still replies in full. */
export async function readHoldings(read: (path: string) => Promise<TradeRow[]>, userId: string | null, log: (...a: unknown[]) => void = console.error): Promise<string[] | null> {
  try {
    return holdingSymbols(await read(holdingsPath(userId)))
  } catch (e) {
    log('day-plan: open holdings read failed, keep is plan-only:', e instanceof Error ? e.message : String(e))
    return null
  }
}

/** A daily_scan row the worker wrote only because the symbol is held (tagged KEEP, no scanner source), for a symbol no
 * carried plan holds: it is there for the portfolio price, not as a scanner candidate. */
function holdingOnlyRow(c: ScanCandidate, holdings: ReadonlySet<string>, planned: ReadonlySet<string>): boolean {
  const src = c.sources ?? []
  return holdings.has(c.symbol) && !planned.has(c.symbol) && src.length > 0 && src.every(s => s === 'KEEP')
}

/** The open holdings' symbols from journal trades (`symbol,status`): status OPEN only, upper-cased, checked with the
 * worker's pattern, deduped and sorted. */
export function holdingSymbols(trades: readonly TradeRow[] | null): string[] {
  const out = new Set<string>()
  for (const t of trades ?? []) {
    if (t.status !== 'OPEN' || typeof t.symbol !== 'string') continue
    const s = t.symbol.trim().toUpperCase()
    if (WORKER_SYMBOL.test(s)) out.add(s)
  }
  return [...out].sort()
}

/** Scan candidates from daily_scan rows ({sources, bars, name?, stock_type?}). */
export function scanCandidates(rows: readonly SignalRow[], day: string): ScanCandidate[] {
  const out: ScanCandidate[] = []
  for (const r of rows) {
    const p = obj(r.payload)
    if (!r.symbol || r.trading_day !== day || !Array.isArray(p.bars)) continue
    out.push({ symbol: r.symbol, name: typeof p.name === 'string' ? p.name : null, sources: Array.isArray(p.sources) ? p.sources.filter((s): s is string => typeof s === 'string') : [], bars: p.bars, stock_type: scanStockType(p.stock_type) })
  }
  return out
}

/** preopen: the evening plan for the session after the scan. Empty when the scan's day is not a session (holiday,
 * weekend) or when its next session has already passed. Reply: {ok, scanDay, nextDay, plans, symbols:[{s,every}],
 * keep}; index.ts adds `sent`. */
export function runPreopen(i: PreopenInput): RunResult {
  const today = etDay(i.now)
  const empty = (reason: string) => EMPTY({ ok: true, scanDay: i.scanDay, nextDay: null, plans: 0, symbols: [], keep: [], reason }, i.ctx.msg)
  if (!i.scanDay) return empty('no daily scan')
  if (!sessionInfo(i.scanDay).open) return empty('the scan day is not a session')
  const nextDay = nextSessionDay(i.scanDay)
  if (nextDay < today) return empty('the scan is older than the last session')
  const carried = carriedPlans(parseStored(i.nextStored, nextDay), i.earlierDay ? parseStored(i.earlierStored, i.earlierDay) : new Map(), nextDay)
  const holdings = [...new Set((i.holdings ?? []).map(h => h.trim().toUpperCase()).filter(h => WORKER_SYMBOL.test(h)))].sort().slice(0, MAX_KEEP_HOLDINGS)
  // Rows that are in the scan only for a holding's price do not go through the strategy scanner: a held stock would
  // otherwise get a new entry plan, a setup message and one of the worker's intraday slots.
  const held = new Set(holdings)
  const planned = new Set(carried.map(p => p.symbol))
  const rows = sessionRowsFromScan(scanCandidates(i.scan, i.scanDay).filter(c => !holdingOnlyRow(c, held, planned)), null, nextDay)
  const res = evaluateSession({ day: nextDay, now: i.now, rows, carried, settings: i.ctx.settings, tradesToday: 0 })
  // Earnings notes on the next session's open plans; the evening message is followed by one warning listing them.
  const planRows = withEarnings(res.rows, nextDay, i.earnings ?? null)
  const listed = listedPlans(planRows)
  // The worker polls these symbols the next session: open plans first (5 for SCR/SCM, else 10), A: at most 14 kept by
  // the worker (PLAN_CAP), so order matters.
  const symbols = nextSessionSymbols(listed.map(({ p }) => p))
  // keep: the open multi-day plans' symbols and the open holdings' (not polled intraday: `symbols` stays plan-only)
  const planKeep = res.plans.filter(p => strategyHorizon(p) === 'multi' && !isClosedStatus(p.status) && p.status !== 'near').map(p => p.symbol)
  const keep = [...new Set([...planKeep, ...holdings])].sort()
  // The evening message is the setup of each order it lists: live runs do not alert them again.
  const setups: AlertRow[] = listed.filter(({ p }) => (p.status === 'waiting' || p.status === 'triggered') && p.quality != null && p.stop != null)
    .map(({ p }) => ({ plan_key: p.key, event: 'setup', trading_day: nextDay }))
  const evening = preopenMessages(planRows, { scanDay: i.scanDay, nextDay, ctx: i.ctx.msg })
  return {
    day: nextDay,
    upserts: changedRows(planRows, i.nextStored, nextDay),
    events: [],
    // the evening warning covers the next session: live does not warn again for these symbols
    extraAlerts: [{ plan_key: `preopen:${nextDay}`, event: 'plan', trading_day: nextDay }, ...setups,
      ...(evening.length ? [...reportsIn(planRows).keys()].map(s => earningsAlert(nextDay, s)) : [])],
    fixedMessages: evening.length ? [...evening, ...earningsMessage(reportsIn(planRows))] : [],
    reply: { ok: true, scanDay: i.scanDay, nextDay, plans: listed.length, symbols, keep },
    watch: [],
    msg: i.ctx.msg,
  }
}

/** How much a plan needs the worker's intraday bars next session (lower first). The worker keeps only the first
 * PLAN_CAP − 1 symbols (worker.py), so the order decides who is dropped when the plan is long:
 * 0 – the plan cannot act without intraday bars: forming (levels come from an intraday candle), a same-day order, or
 *     an open same-day position (stop/target/exit by the close);
 * 1 – an open multi-day position (intraday stop and target alerts);
 * 2 – a multi-day GTC order waiting at the broker (fill alerts);
 * 3 – blocked by a limit (shown for the record). */
export function intradayNeed(p: Pick<Plan, 'status' | 'strategy'>): number {
  if (p.status === 'blocked') return 3
  const day = strategyHorizon(p) === 'day'
  if (p.status === 'forming' || day) return 0
  return p.status === 'triggered' ? 1 : 2
}

/** The next-session symbols for the worker, most-needed first (intradayNeed, then quality A before B, then the
 * symbol): before, rows went in alphabetical order and late-alphabet grade A setups were cut by PLAN_CAP. SCR/SCM are
 * polled every 5 minutes, the rest every 10. */
export function nextSessionSymbols(plans: readonly Plan[]): { s: string; every: 5 | 10 }[] {
  const qual = (q: Plan['quality']) => (q === 'A' ? 0 : q === 'B' ? 1 : 2)
  const best = new Map<string, { need: number; q: number; every: 5 | 10 }>()
  for (const p of plans) {
    const cur = { need: intradayNeed(p), q: qual(p.quality), every: (p.strategy === 'scm' || p.strategy === 'scr' ? 5 : 10) as 5 | 10 }
    const old = best.get(p.symbol)
    if (!old) { best.set(p.symbol, cur); continue }
    best.set(p.symbol, {
      need: Math.min(old.need, cur.need),
      q: old.need < cur.need ? old.q : cur.need < old.need ? cur.q : Math.min(old.q, cur.q),
      every: Math.min(old.every, cur.every) as 5 | 10,
    })
  }
  return [...best].sort(([a, x], [b, y]) => x.need - y.need || x.q - y.q || (a < b ? -1 : a > b ? 1 : 0)).map(([s, v]) => ({ s, every: v.every }))
}

export interface LiveInput {
  mode: 'live' | 'eod'
  now: number
  /** session_bars rows of today (the requested symbols and SPY). */
  bars: readonly SignalRow[]
  /** The requested symbols (null: every row in `bars`). */
  symbols: readonly string[] | null
  /** Today's stored day_plan rows, and the latest earlier day's. */
  todayStored: readonly SignalRow[]
  earlierStored: readonly SignalRow[]
  earlierDay: string | null
  sent: readonly SentAlert[]
  trades: readonly TradeRow[] | null
  ctx: RunContext
  /** Today's daily loss state (loss.ts); null or absent: not checked, nothing is blocked for it. */
  loss?: LossState | null
  /** The earnings calendar (earnings.ts); null or absent: no earnings notes. */
  earnings?: Calendar | null
}

/** live / eod: evaluate today's session bars, upsert the changed rows of the evaluated symbols, and the events.
 * live reply: {ok, asOf, evaluated, upserted, watch}; eod reply: {ok, closed}; index.ts adds `events` and `sent`.
 * A symbol evaluated without any plan keeps its stored row (A: a row with daily-only context missing would otherwise
 * erase the evening plan). A symbol not polled today whose open multi-day plans were carried from an earlier day gets
 * today's row when it has none yet (for example after a missed evening preopen): earlier() reads only the latest
 * day_plan day, so without it the plan would be gone from the next evening on. */
export function runLive(i: LiveInput): RunResult {
  const day = etDay(i.now)
  const eod = i.mode === 'eod'
  if (!sessionInfo(day).open) {
    return EMPTY(eod ? { ok: true, closed: 0, reason: 'no session today' } : { ok: true, asOf: null, evaluated: 0, upserted: 0, watch: [], reason: 'no session today' }, i.ctx.msg)
  }
  const want = i.symbols ? new Set(i.symbols) : null
  let spy: SessionRow | null = null
  const rows: SessionRow[] = []
  for (const r of i.bars) {
    if (!r.symbol || r.trading_day !== day) continue
    const row = parseSessionRow(r.symbol, day, r.payload)
    if (!row) continue
    if (row.symbol === 'SPY') spy = row
    if (!want || want.has(row.symbol) || row.symbol === 'SPY') rows.push(row)
  }
  const todayRows = parseStored(i.todayStored, day)
  const carried = carriedPlans(todayRows, i.earlierDay ? parseStored(i.earlierStored, i.earlierDay) : new Map(), day)
  const trades = tradesOn(i.trades, day)
  const res = evaluateSession({ day, now: i.now, rows, spy, carried, settings: i.ctx.settings, tradesToday: trades.n, takenToday: trades.taken, final: eod })
  const evaluated = new Set(rows.map(r => r.symbol))
  // The daily loss limit blocks today's unfilled orders (loss.ts); the loss alert says why, not a per-plan 'limit'.
  const loss = i.loss && i.loss.day === day ? i.loss : null
  const next = withEarnings(res.rows.filter(r => evaluated.has(r.symbol) || !todayRows.has(r.symbol)), day, i.earnings ?? null)
    .map(r => (loss?.locked ? { ...r, plans: blockForLoss(r.plans, loss) } : r))
  const prev = next.map(r => todayRows.get(r.symbol)).filter((r): r is DayPlanRow => r != null)
  const events = diffEvents(prev, next, { day, now: i.now, settings: i.ctx.settings, sent: i.sent }).filter(e => !(e.kind === 'limit' && lossBlocked(e.plan)))
  const upserts = changedRows(next, i.todayStored, day)
  if (eod) {
    // The summary covers every row of the day: the fresh ones and the stored rows of symbols not evaluated now.
    const all = [...next, ...[...todayRows.values()].filter(r => !evaluated.has(r.symbol))]
    const closed = all.flatMap(r => r.plans).filter(p => p.status === 'stopped' || p.status === 'target' || p.status === 'eod' || p.status === 'expired').length
    return {
      day, upserts, events, extraAlerts: [{ plan_key: `eod:${day}`, event: 'summary', trading_day: day }],
      fixedMessages: eodMessages(all, day, i.ctx.msg), reply: { ok: true, closed }, watch: res.watch, msg: i.ctx.msg,
    }
  }
  return {
    day, upserts, events, extraAlerts: [], fixedMessages: [],
    reply: { ok: true, asOf: res.asOf, evaluated: rows.length, upserted: upserts.length, watch: res.watch, ...(loss ? { lossUsed: Math.round(loss.used * 100) / 100 } : {}) },
    watch: res.watch, msg: i.ctx.msg, loss,
    reports: reportsIn(next),
  }
}

/** Messages for the events that survived the dedupe. */
export const eventMessages = (events: readonly PlanEvent[], day: string, msg: MessageContext) => alertMessages(events, day, msg)

/** A stored plan_alerts row. */
export interface StoredAlert extends SentAlert { trading_day: string }
/** plan_alerts rows are read back this many days, so carried multi-day plans keep their earlier setup alert (A). */
export const SENT_LOOKBACK_DAYS = 20

/** Messages already sent on `day` (the cap): plan_alerts rows with event 'msg'. */
export const messagesSentOn = (sent: readonly StoredAlert[], day: string) => sent.filter(a => a.event === 'msg' && a.trading_day === day).length

/** The calendar day `n` days before `day` ('YYYY-MM-DD'): the pruning cutoff and the plan_alerts lookback. */
export function daysBefore(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)
}

/** The rows to upsert before sending, and the rows of symbols with an `update` event, upserted only after the sends
 * succeed. An update is found by comparing the stored row's entry with the new one, so storing the new entry before a
 * send that then fails would lose the update for good (Dedupe step 4: the next run retries). */
export function splitUpserts(upserts: readonly Upsert[], events: readonly Pick<PlanEvent, 'kind' | 'symbol'>[]): { now: Upsert[]; afterSend: Upsert[] } {
  const later = new Set(events.filter(e => e.kind === 'update').map(e => e.symbol))
  return { now: upserts.filter(u => !later.has(u.symbol)), afterSend: upserts.filter(u => later.has(u.symbol)) }
}

/** Upsert batches of at most `size` rows, each stamped with a strictly later `updated_at` than the one before: the app
 * polls with `updated_at > newest seen`, so a poll between two batches must not skip the later one. */
export function upsertBatches(rows: readonly Upsert[], clock: () => number, size = 50): (Upsert & { updated_at: string })[][] {
  const out: (Upsert & { updated_at: string })[][] = []
  let last = 0
  for (let i = 0; i < rows.length; i += size) {
    last = Math.max(clock(), last + 1)
    const at = new Date(last).toISOString()
    out.push(rows.slice(i, i + size).map(r => ({ ...r, updated_at: at })))
  }
  return out
}

/** The plan_alerts rows to insert once the run's head row (preopen:<day> or eod:<day>) is known to be new or not. The
 * evening message is the setup of each order it lists, so those setup rows are recorded only when that message goes
 * out: on a rerun for the same day (head not new) new plans keep no setup row, and live alerts them as usual. */
export function alertRowsAfterHead(res: Pick<RunResult, 'extraAlerts' | 'events' | 'day'>, headNew: boolean): AlertRow[] {
  return [...(headNew ? res.extraAlerts.slice(1) : []), ...res.events.map(e => ({ plan_key: e.key, event: e.event, trading_day: res.day! }))]
}

/** The key of message slot `n` of `day` (a plan_alerts 'msg' row). Slots are reserved before sending, with
 * ignore-duplicates, so overlapping runs cannot both use the same part of the daily cap. */
export const msgSlotKey = (day: string, n: number) => `msg:${day}:${n}`

/** Slot keys not yet taken on `day`, at most the messages left under the cap. */
export function freeMsgSlots(sent: readonly StoredAlert[], day: string, cap = DAILY_MESSAGE_CAP): string[] {
  const taken = new Set(sent.filter(a => a.event === 'msg' && a.trading_day === day).map(a => a.plan_key))
  const left = cap - messagesSentOn(sent, day)
  const out: string[] = []
  for (let n = 1; n <= cap && out.length < left; n++) {
    const k = msgSlotKey(day, n)
    if (!taken.has(k)) out.push(k)
  }
  return out
}
