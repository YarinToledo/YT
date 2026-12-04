// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** The day-plan engine: one deterministic function from (day, now, bars, carried plans, settings, trades today) to the
 * plans, the `day_plan` rows and the worker's watch hints. Pure (synced to Deno): the browser (D0 and fallback, from
 * daily_scan + opening_bars) and the later `day-plan` function run the same code; the backend only feeds more bars.
 * Every plan is a rule check from the course lessons, not a recommendation; statuses describe what the rule's order
 * would have done on the bars we have, not the user's fills. Text is English keys plus vars.
 *
 * Steps (spec §3 "Engine"): bars are cut at `now` (only bars that ended by then count, the forming bar is shown on top);
 * daily-bar rules run for `day` (planDaily: SC Swing, Day After, Bollinger options 1 and 2, IPO swing), then the
 * intraday rules whenever session bars exist (planIntraday: Gap, Spring, SCR, SCM, Reversal, IPO day 2); carried
 * multi-day plans are advanced (advanceDailyPlan); every plan is tracked; the daily trade limit applies; plans sort
 * triggered, waiting, blocked, forming, closed, expired, near. */
import { asOfTime, dayStats, OPEN_MIN, sessionPace, toDailyBars, toMinuteBars, type MinuteBar, type SessionRow } from './intraday.ts'
import { etParts, nextSessionDay, phaseAt, sessionInfo, type MarketPhase, type SessionInfo } from './marketClock.ts'
import { dailyPlans } from './planDaily.ts'
import { intradayPlans, prevCloseOf } from './planIntraday.ts'
import { applyDailyLimit, DAILY_TRADE_LIMIT, markSideConflicts, strategyHorizon } from './planRisk.ts'
import { advanceDailyPlan, trackPlan } from './planTrack.ts'
import { isClosedStatus, PLAN_STRATEGIES, PLAN_STRATEGY_IDS, type DayPlanRow, type Plan, type PlanSettings, type PlanStatus } from './planTypes.ts'

export interface EngineInput {
  /** The ET session evaluated ('YYYY-MM-DD'). */
  day: string
  /** Wall clock. Bars that had not ended by then are ignored, so the same rows replay any moment of the day. */
  now: Date | number
  /** Session bars per symbol (empty m5 before the open, or for daily-only rows). */
  rows: SessionRow[]
  /** SPY's session (Reversal's market check, halt detection). Not evaluated for plans unless also in `rows`. */
  spy?: SessionRow | null
  /** Open multi-day plans from earlier `day_plan` rows (SC Swing, Bollinger, IPO swing). */
  carried?: Plan[]
  settings: PlanSettings
  /** The journal's trades opened on `day` (ET); 2 or more blocks new setups (risk-full@15:38-15:50). Count them for
   * the session evaluated: trades of an earlier day never block the next session's plans. */
  tradesToday?: number
  /** planRisk.takenKey() of those trades ('ABC:long'): their plans are not blocked (A). */
  takenToday?: readonly string[]
  /** No more bars will come today (EOD sweep): same-day plans still open are closed at the last bar. */
  final?: boolean
  /** Advanced gap variant (lesson3@1:30:57-1:32:10). */
  gapStop70?: boolean
}

export type WatchEvery = 0 | 5 | 10
/** Worker focus: poll this symbol every `every` minutes (0 = drop it). `score` is the paced volume, for ordering. */
export interface WatchHint { s: string; every: WatchEvery; score: number | null }

export interface EngineResult {
  day: string
  session: SessionInfo
  /** Where `now` falls relative to `day`: 'pre' (before its open, including the evening before), 'open', 'post',
   * or 'closed' when `day` is not a session. */
  phase: MarketPhase
  asOf: string | null            // newest as_of over the rows
  delayed: boolean               // any row's data is delayed
  plans: Plan[]                  // every plan, sorted
  rows: DayPlanRow[]             // one per symbol with plans, sorted by its first plan
  watch: WatchHint[]
}

/** Display order of statuses (spec: triggered, waiting, forming, closed, expired, near; blocked sits after waiting). */
export const PLAN_RANK: Readonly<Record<PlanStatus, number>> = Object.freeze({
  triggered: 0, waiting: 1, blocked: 2, forming: 3, stopped: 4, target: 4, eod: 4, expired: 5, near: 6,
})
const STRAT_ORDER = new Map(PLAN_STRATEGY_IDS.map((s, i) => [s, i]))

export function sortPlans(plans: Plan[]): Plan[] {
  return [...plans].sort((a, b) => PLAN_RANK[a.status] - PLAN_RANK[b.status] || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0)
    || (STRAT_ORDER.get(a.strategy) ?? 0) - (STRAT_ORDER.get(b.strategy) ?? 0) || (a.side < b.side ? -1 : a.side > b.side ? 1 : 0) || a.seq - b.seq)
}

/** The session a plan page shows at `now`: today's ET session before and during it, otherwise the next session. */
export function planDayAt(now: Date | number): string {
  const ph = phaseAt(now)
  return ph.session.open && (ph.phase === 'pre' || ph.phase === 'open') ? ph.day : nextSessionDay(ph.day)
}

/** Where `now` falls relative to the session `day`. */
export function phaseFor(day: string, now: Date | number): MarketPhase {
  const info = sessionInfo(day)
  if (!info.open || info.openMin == null || info.closeMin == null) return 'closed'
  const p = etParts(now)
  if (p.day < day) return 'pre'
  if (p.day > day) return 'post'
  return p.min < info.openMin ? 'pre' : p.min < info.closeMin ? 'open' : 'post'
}

/** The row as it was at `now`: completed bars that ended by then, and the forming bar only if it had started. */
export function clipRow(row: SessionRow, now: Date | number): SessionRow {
  const p = etParts(now)
  if (p.day > row.day) return row
  const cut = p.day < row.day ? -1 : p.min
  const m5 = row.m5.filter(b => b.min + 5 <= cut), m1 = row.m1.filter(b => b.min + 1 <= cut)
  const live = (b: MinuteBar | null) => (b && b.min < cut ? b : null)
  const m5Live = live(row.m5Live), m1Live = live(row.m1Live)
  if (m5.length === row.m5.length && m1.length === row.m1.length && m5Live === row.m5Live && m1Live === row.m1Live) return row
  return { ...row, m5, m1, m5Live, m1Live, asOf: m5.length === row.m5.length ? row.asOf : asOfTime(m5, 5) }
}

const OPEN: readonly PlanStatus[] = ['waiting', 'triggered', 'forming', 'blocked']
const isOpen = (p: Plan) => OPEN.includes(p.status)

/** A carried plan the rule filled after an earlier session's daily limit: not taken, so it ends with its session (A)
 * and is dropped before tracking (its snapshot would otherwise bring it back as a held position). A fill blocked by
 * today's limit (`day`, read back from today's own stored row) is not dropped: it is tracked again and re-blocked. */
const blockedFill = (p: Plan, day: string) => p.status === 'blocked' && p.fill != null && p.fill.day < day

/** A carried plan blocked by an earlier session's daily limit: the limit is per day, so an order that had not filled
 * resumes from its tracker snapshot. */
function resumeBlocked(p: Plan): Plan {
  if (p.status !== 'blocked' || p.fill != null || !p.track) return p
  return { ...p, status: p.track.status, notes: [...p.track.notes] }
}

/** A plan already over before `day`: closed, and its exit (or its last tracked bar) is on an earlier session. */
function closedBefore(p: Plan, day: string): boolean {
  if (!isClosedStatus(p.status)) return false
  if (p.exit) return p.exit.day < day
  return !(p.track?.through ?? '').startsWith(day)
}

const BOLL_UNIVERSE_KEY = 'Large, liquid instrument (the lesson trades QQQ, SPY and large caps)'
const NOT_ETF_KEY = 'Not an ETF'
/** A near miss only because the symbol is outside the rule's universe: a Bollinger symbol outside the lesson's universe
 * (bollinger@10:00-10:37), or an ETF for the rules that allow none (lesson3@1:28:57-1:29:10). The rule does not apply
 * to it at all, as in the evening watch rows and option 2 limits, so it is not listed. */
const outsideUniverse = (p: Plan) => p.status === 'near' && p.checks.some(c => c.pass === false
  && (c.key === NOT_ETF_KEY || (c.key === BOLL_UNIVERSE_KEY && (p.strategy === 'boll1' || p.strategy === 'boll2'))))

/** Track a fresh plan on today's bars: 1-minute bars for SCM, 5-minute bars otherwise. */
function trackToday(p: Plan, r: SessionRow, day: string, final: boolean): Plan {
  const oneMin = PLAN_STRATEGIES[p.strategy].bars === '1m'
  return oneMin
    ? trackPlan(p, r.m1, { day, live: r.m1Live, barMin: 1, final })
    : trackPlan(p, r.m5, { day, live: r.m5Live, barMin: 5, final })
}

/** Carried multi-day plans replace or yield to today's rebuild of the same rule and side (A): a carried plan the rule
 * already filled wins (one position); a carried order still waiting yields to today's re-priced order; otherwise both
 * stay. Carried plans that closed before `day` are dropped. */
export function mergeCarried(fresh: Plan[], carried: Plan[], day: string): Plan[] {
  const out: Plan[] = []
  const keep = carried.filter(p => !closedBefore(p, day))
  const id = (p: Plan) => `${p.symbol}:${p.strategy}:${p.side}`
  const filled = new Set(keep.filter(p => p.fill != null).map(id))
  const freshReal = new Set(fresh.filter(p => p.status !== 'near').map(id))
  for (const p of keep) {
    if (p.fill == null && freshReal.has(id(p))) continue
    out.push(p)
  }
  for (const p of fresh) {
    if (filled.has(id(p))) continue
    if (p.status === 'near' && keep.some(c => id(c) === id(p))) continue
    out.push(p)
  }
  return out
}

/** Halted (A): during the session the symbol's newest bar is more than 10 minutes behind SPY's. */
export function isHalted(row: SessionRow, spy: SessionRow | null | undefined): boolean {
  if (!spy) return false
  const newest = (r: SessionRow) => r.m5Live?.min ?? (r.m5.length ? r.m5[r.m5.length - 1].min : null)
  const a = newest(row), b = newest(spy)
  return a != null && b != null && b - a > 10
}

function priceOf(r: SessionRow): DayPlanRow['price'] {
  const st = dayStats(r.m5, r.m5Live)
  const prev = prevCloseOf(r)
  if (!st) return prev == null ? null : { last: prev, prev_close: prev, high: null, low: null }
  return { last: st.last, prev_close: prev, high: st.high, low: st.low }
}

/** Worker focus (spec §3 "Watch hints", thresholds from each rule's filters; A): 5 minutes for SCR candidates before
 * 12:05 and SCM candidates 09:45–15:30, 10 for symbols with open plans, SPY and 8% movers (Reversal, Spring), 0 to
 * drop. Outside 'pre'/'open' every symbol gets 0. */
export function watchHints(rows: SessionRow[], plans: Plan[], o: { day: string; now: Date | number; spy?: SessionRow | null }): WatchHint[] {
  const phase = phaseFor(o.day, o.now)
  const nowMin = etParts(o.now).day === o.day ? etParts(o.now).min : phase === 'post' ? 24 * 60 : 0
  const syms = new Map<string, SessionRow | null>()
  for (const r of rows) syms.set(r.symbol, r)
  for (const p of plans) if (!syms.has(p.symbol)) syms.set(p.symbol, null)
  if (o.spy && !syms.has('SPY')) syms.set('SPY', o.spy)
  const active = phase === 'pre' || phase === 'open'
  const out: WatchHint[] = []
  for (const [s, r] of syms) {
    const pace = r && r.m5.length ? sessionPace(r.m5, r.daily, r.day, sessionInfo(o.day).sessionMin || 390).paced : null
    const score = pace == null ? null : Math.round(pace * 10) / 10
    if (!active) { out.push({ s, every: 0, score }); continue }
    const mine = plans.filter(p => p.symbol === s && isOpen(p))
    let every: WatchEvery = 0
    if (s === 'SPY' || mine.length) every = 10
    if (mine.some(p => p.strategy === 'scm' || (p.strategy === 'scr' && nowMin < 12 * 60 + 5))) every = 5
    const st = r ? dayStats(r.m5, r.m5Live) : null
    const prev = r ? prevCloseOf(r) : null
    if (st && prev) {
      const up = st.high / prev - 1, down = st.low / prev - 1
      if (every === 0 && Math.max(up, -down) >= 0.08) every = 10                                                        // Reversal / Spring movers
      if (nowMin < 12 * 60 + 5 && st.last >= 1 && st.last <= 10 && up >= 0.25) every = 5                                  // SCR (scr@00:29-01:01)
      if (nowMin >= OPEN_MIN + 15 && nowMin <= 15 * 60 + 30 && prev >= 1 && st.last <= 11 && up >= 0.4) every = 5        // SCM (scm-1@00:15-01:26)
    }
    out.push({ s, every, score })
  }
  return out.sort((a, b) => b.every - a.every || (b.score ?? -1) - (a.score ?? -1) || (a.s < b.s ? -1 : 1))
}

/** Evaluate one session. Deterministic: the same input always gives the same output. */
export function evaluateSession(input: EngineInput): EngineResult {
  const { day, now, settings } = input
  const session = sessionInfo(day)
  const phase = phaseFor(day, now)
  if (!session.open) {
    return { day, session, phase, asOf: null, delayed: false, plans: [], rows: [], watch: input.rows.map(r => ({ s: r.symbol, every: 0, score: null })) }
  }
  const final = input.final === true
  const spy = input.spy ? clipRow(input.spy, now) : null
  const rows = input.rows.filter(r => r.day === day).map(r => clipRow(r, now))
  const bySym = new Map(rows.map(r => [r.symbol, r]))
  const carried = (input.carried ?? []).filter(p => p.entryDay < day && strategyHorizon(p) === 'multi' && !blockedFill(p, day)).map(resumeBlocked)
  const all: Plan[] = []
  const syms = new Set<string>([...bySym.keys(), ...carried.map(p => p.symbol)])
  for (const s of syms) {
    const r = bySym.get(s)
    const mineCarried = carried.filter(p => p.symbol === s).map(p => (r ? advanceDailyPlan(p, r.daily, { day, m5: r.m5, live: r.m5Live, final }) : p))
    if (!r) { all.push(...mineCarried.filter(p => !closedBefore(p, day))); continue }
    const daily = dailyPlans({ symbol: s, name: r.name, daily: r.daily, day, settings, stockType: r.stockType, m5: r.m5.length ? r.m5 : undefined })
      .filter(p => !outsideUniverse(p)).map(p => trackToday(p, r, day, final))
    const intra = r.m5.length || r.m1.length
      ? intradayPlans({ row: r, settings, spy, gapStop70: input.gapStop70 }).filter(p => !outsideUniverse(p)).map(p => trackToday(p, r, day, final))
      : []
    all.push(...mergeCarried([...daily, ...intra], mineCarried, day))
  }
  const plans = sortPlans(markSideConflicts(applyDailyLimit(all, input.tradesToday ?? 0, DAILY_TRADE_LIMIT, { day, taken: input.takenToday })))
  const grouped = new Map<string, Plan[]>()
  for (const p of plans) { const xs = grouped.get(p.symbol); if (xs) xs.push(p); else grouped.set(p.symbol, [p]) }
  const out: DayPlanRow[] = []
  for (const [s, ps] of grouped) {
    const r = bySym.get(s)
    out.push({
      v: 1, symbol: s, day, as_of: r?.asOf ?? null, delayed: r?.delayed ?? false,
      halted: r != null && phase === 'open' && isHalted(r, spy), price: r ? priceOf(r) : null, plans: ps,
    })
  }
  const asOfs = rows.map(r => r.asOf).filter((x): x is string => x != null).sort()
  return {
    day, session, phase, asOf: asOfs.length ? asOfs[asOfs.length - 1] : null, delayed: rows.some(r => r.delayed),
    plans, rows: out, watch: watchHints(rows, plans, { day, now, spy }),
  }
}

// ---------------------------------------------------------------------------------------------------------------
// D0 / fallback input: the evening daily_scan plus the opening_bars of `day`
// ---------------------------------------------------------------------------------------------------------------

/** One `daily_scan` candidate. `stock_type` is the IBKR ContractDetails.stockType the worker adds ('COMMON', 'ETF',
 * 'ETN', 'ADR', 'REIT', …); null or absent = unknown (older payloads have none). */
export interface ScanCandidate { symbol: string; name?: string | null; sources?: string[]; bars: unknown; stock_type?: string | null }

/** A daily_scan payload's `stock_type`: a non-empty string, else null (unknown). */
export function scanStockType(x: unknown): string | null {
  return typeof x === 'string' && x.trim() !== '' ? x.trim() : null
}

/** Session rows built from the worker's `daily_scan` candidates (a year of daily bars) and, when they are for `day`,
 * its `opening_bars` (today's 5-minute bars 09:30–09:55). The stock type is the candidate's `stock_type` when the
 * worker sent one (null = unknown, as in older scans: 'Not an ETF' is then not computable). No previous
 * first-5-minute volumes and no delay figures exist in these rows, so the checks that need them are not computable
 * (grade B, never blocking). */
export function sessionRowsFromScan(candidates: ScanCandidate[], opening: ReadonlyMap<string, unknown> | null, day: string): SessionRow[] {
  const out: SessionRow[] = []
  for (const c of candidates) {
    if (!c.symbol) continue
    const daily = toDailyBars(c.bars).filter(b => b.date < day)
    const m5 = opening ? toMinuteBars(opening.get(c.symbol)).filter(b => b.min >= OPEN_MIN) : []
    const prev = daily.length ? daily[daily.length - 1].close : null
    out.push({
      v: 1, symbol: c.symbol, day, fetchedAt: null, asOf: asOfTime(m5, 5), lagS: null, delayed: false, name: c.name ?? null, stockType: scanStockType(c.stock_type),
      sources: c.sources ?? [], prevClose: prev, prevCloseSrc: prev == null ? null : 'daily', daily, prevFirst5: [], m5, m5Live: null, m1: [], m1Live: null,
    })
  }
  return out.sort((a, b) => (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0))
}
