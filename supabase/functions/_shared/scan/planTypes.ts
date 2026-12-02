// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Shared types for "Today's trading plan" (the day_plan rows, the plan settings and the rule checks).
 * Pure (synced to Deno): no imports except other synced modules, no React, i18n, storage or wall clock.
 * Every plan is a rule check from the course lessons, not a recommendation. Statuses describe what the rule's order
 * would have done on the bars we have, not the user's fills. Text is English i18n keys plus vars, never finished text.
 * Times are ET wall-clock 'HH:MM' (bar starts), days are ET trading days 'YYYY-MM-DD'. */

export type PlanStrategy =
  | 'scSwing' | 'dayAfter' | 'boll1' | 'boll2' | 'gap' | 'scm' | 'scr' | 'reversal'
  // lesson3-strategies additions: spring (קפיץ, lesson3@0:29:21), IPO day 2 (lesson3@0:10:53), IPO swing (lesson3@0:18:07)
  | 'spring' | 'ipoDay2' | 'ipoSwing'
export type PlanSide = 'long' | 'short'
export type PlanStatus = 'forming' | 'waiting' | 'triggered' | 'stopped' | 'target' | 'eod' | 'expired' | 'blocked' | 'near'
export type PlanQuality = 'A' | 'B'
/** Bars the strategy's trigger is read from. */
export type PlanTimeframe = '1m' | '5m' | '15m' | '30m' | 'daily'
/** 'day': flat by exitBy the same session. 'multi': held across sessions (GTC orders, hold limits). */
export type PlanHorizon = 'day' | 'multi'
export type OrderType = 'STP' | 'STP LMT' | 'LMT' | 'MKT'
export type OrderTif = 'DAY' | 'GTC'
/** 'R': a multiple of the risk. 'mid': the Bollinger middle band. 'none': no fixed target (e.g. a trailed remainder). */
export type TargetKind = 'R' | 'mid' | 'none'
/** 'required' decides whether the plan exists; 'preferred' decides grade A/B; 'manual' (news) never blocks. */
export type CheckLevel = 'required' | 'preferred' | 'manual'

export interface PlanCheck {
  key: string                                   // English i18n key
  vars?: Record<string, string | number>
  pass: boolean | null                          // null: not computable from the data we have (never grade A)
  level: CheckLevel
  value: string                                 // short display value ('+6.5%', '2.3×', '$13.51'); may be ''
  cite: string                                  // lesson@mm:ss
  assumption: boolean                           // A: our reading where the lesson is silent
}

export interface PlanNote { key: string; vars?: Record<string, string | number> }

/** The entry order. For 'LMT' the entry is the limit price and `limit` repeats it. For 'STP LMT' `limit` is the cap. */
export interface PlanOrder { type: OrderType; entry: number; limit: number | null; tif: OrderTif }

export interface PlanFill { price: number; day: string; time: string | null }   // time null: filled on a daily bar
export type ExitReason = 'stop' | 'target' | 'eod' | 'hold'
export interface PlanExit { price: number; day: string; time: string | null; reason: ExitReason; r: number }

/** Partial exit (SCM: 75% at 2R, scm-1@02:51-03:17). */
export interface PlanPartial { fraction: number; r: number; price: number; done: boolean; time: string | null }

/** State the tracker has committed after the completed bars up to `through` ('YYYY-MM-DD HH:MM' for an intraday bar,
 * 'YYYY-MM-DD ~' after a session's daily bar). The plan's top-level fields may also include the forming bar; the
 * next tracking run starts from this snapshot, so a bar is never counted twice. */
export interface PlanTrackState {
  through: string | null
  status: PlanStatus
  stop: number | null
  target: number | null
  risk: number
  fill: PlanFill | null
  triggeredAt: string | null
  exit: PlanExit | null
  best: number | null
  rMax: number | null
  rNow: number | null
  partial: PlanPartial | null
  sessionsHeld: number
  notes: PlanNote[]
  /** STP LMT only: the stop price was reached while price was beyond the limit, so the order now rests as a limit at
   * `order.limit` until it fills or lapses (IBKR stop-limit behaviour, A). Absent in snapshots saved before it existed. */
  touched?: boolean
}

export interface Plan {
  key: string                    // planKey(entryDay, strategy, symbol, side, seq)
  symbol: string
  strategy: PlanStrategy
  side: PlanSide
  seq: number
  entryDay: string               // first session the order may fill
  lastEntryDay: string | null    // last session the order may fill; null = open-ended (A)
  status: PlanStatus
  quality: PlanQuality | null    // null for near misses and plans without checks
  order: PlanOrder
  stop: number | null            // null only for Bollinger option 2 before the fill day's close
  target: number | null
  targetR: number | null
  targetKind: TargetKind
  partial: PlanPartial | null
  risk: number                   // |entry − stop| per share; provisional for Bollinger option 2 until its stop exists
  armedAt: string | null         // first bar start (ET) on entryDay that may fill the order; null = from the open
  entryUntil: string | null      // ET time on lastEntryDay after which an unfilled order lapses; null = the close
  exitBy: string | null          // same-day plans: flat by this ET time (15:55, 12:55 on half days); null = multi-day
  holdSessions: number | null    // multi-day: exit at the close of this many sessions held (Bollinger: 10)
  sessionsHeld: number           // sessions closed while triggered
  sessionN: number | null        // Day After: day N after the big day (2..4)
  refs: Record<string, number>
  checks: PlanCheck[]
  fill: PlanFill | null
  triggeredAt: string | null     // ET 'HH:MM' of the fill bar (null for daily-bar fills)
  exit: PlanExit | null
  rNow: number | null
  rMax: number | null
  notes: PlanNote[]
  track: PlanTrackState | null
}

/** One `day_plan` row: all plans of one symbol on one ET day. No size is stored (it depends on the risk unit). */
export interface DayPlanPrice { last: number | null; prev_close: number | null; high: number | null; low: number | null }
export interface DayPlanRow {
  v: 1
  symbol: string
  day: string
  as_of: string | null
  delayed: boolean
  halted: boolean
  price: DayPlanPrice | null
  plans: Plan[]
}

export interface StrategyMeta {
  tag: string                    // journal tag / English i18n key (strategies.ts)
  horizon: PlanHorizon
  bars: PlanTimeframe
  sides: readonly PlanSide[]
}

export const PLAN_STRATEGIES: Readonly<Record<PlanStrategy, StrategyMeta>> = Object.freeze({
  scSwing: { tag: 'SC Swing', horizon: 'multi', bars: 'daily', sides: ['long'] },
  dayAfter: { tag: 'Day after', horizon: 'day', bars: '30m', sides: ['long'] },
  // Option 1: entry the session that opens outside the band (lesson3@0:07:41-0:08:14), then held ≤ 10 sessions (bollinger@12:28-12:32)
  boll1: { tag: 'Bollinger', horizon: 'multi', bars: '30m', sides: ['long', 'short'] },
  boll2: { tag: 'Bollinger', horizon: 'multi', bars: 'daily', sides: ['long', 'short'] },
  gap: { tag: 'Gap', horizon: 'day', bars: '5m', sides: ['long', 'short'] },
  scm: { tag: 'SCM', horizon: 'day', bars: '1m', sides: ['long'] },
  scr: { tag: 'SCR', horizon: 'day', bars: '5m', sides: ['long'] },
  reversal: { tag: 'Reversal', horizon: 'day', bars: '30m', sides: ['long', 'short'] },
  spring: { tag: 'Spring', horizon: 'day', bars: '5m', sides: ['long', 'short'] },          // lesson3@0:43:31-0:44:20
  ipoDay2: { tag: 'IPO day 2', horizon: 'day', bars: '15m', sides: ['long'] },              // lesson3@0:10:53-0:17:47
  ipoSwing: { tag: 'IPO swing', horizon: 'multi', bars: 'daily', sides: ['long'] },         // lesson3@0:18:07-0:29:12
})

export const PLAN_STRATEGY_IDS = Object.keys(PLAN_STRATEGIES) as PlanStrategy[]
export const PLAN_STATUSES: readonly PlanStatus[] = ['forming', 'waiting', 'triggered', 'stopped', 'target', 'eod', 'expired', 'blocked', 'near']
/** Statuses after which the tracker changes nothing. */
export const CLOSED_STATUSES: readonly PlanStatus[] = ['stopped', 'target', 'eod', 'expired', 'blocked', 'near']
export const isClosedStatus = (s: PlanStatus) => CLOSED_STATUSES.includes(s)

/** Settings of the plan page, stored in `account_settings.prefs.plan` (no migration). Clamped by parsePlanSettings. */
export interface PlanTargets {
  scSwing: number; dayAfter: number; boll1: number; boll2: number | 'mid'; gap: number; scm: number; scr: number
  reversal: number; spring: number; ipoDay2: number; ipoSwing: number
}
export interface PlanSettings {
  v: 1
  targets: PlanTargets
  dayAfterStop: 'full' | 'twoThirds'
  stpLmtPct: number
  /** SC Swing: largest stop distance as a share of the entry before the grade drops (A, default 0.25). Optional: absent
   * means SC_SWING_MAX_STOP (planDaily). */
  scSwingMaxStopPct?: number
  bollK: number
  boll2Pct: { index: number; stock: number }
  commissionUsd: number
  /** The plan's own minimum reward:risk (lesson3 §4.11: targets are 1.5–2R). Not the app's min_reward_risk setting. */
  minRR: number
  statusAlerts: boolean
  muteFastWhenDelayed: boolean
}

export const r2 = (n: number) => Math.round(n * 100) / 100
export const planKey = (entryDay: string, strategy: PlanStrategy, symbol: string, side: PlanSide, seq: number) =>
  `${entryDay}:${strategy}:${symbol}:${side}:${seq}`

/** Signed direction: +1 long, −1 short. */
export const sideSign = (side: PlanSide) => (side === 'long' ? 1 : -1)

export type NewPlan = Pick<Plan, 'symbol' | 'strategy' | 'side' | 'entryDay' | 'order' | 'stop' | 'target' | 'risk'> & Partial<Plan>

/** A plan with every optional field defaulted (status 'waiting', seq 1, no fill). The key is derived unless given. */
export function makePlan(p: NewPlan): Plan {
  const seq = p.seq ?? 1
  const plan: Plan = {
    key: p.key ?? planKey(p.entryDay, p.strategy, p.symbol, p.side, seq),
    symbol: p.symbol, strategy: p.strategy, side: p.side, seq, entryDay: p.entryDay,
    lastEntryDay: p.lastEntryDay === undefined ? p.entryDay : p.lastEntryDay,
    status: p.status ?? 'waiting', quality: p.quality ?? null, order: p.order, stop: p.stop, target: p.target,
    targetR: p.targetR ?? null, targetKind: p.targetKind ?? (p.target == null ? 'none' : 'R'), partial: p.partial ?? null,
    risk: p.risk, armedAt: p.armedAt ?? null, entryUntil: p.entryUntil ?? null, exitBy: p.exitBy ?? null,
    holdSessions: p.holdSessions ?? null, sessionsHeld: p.sessionsHeld ?? 0, sessionN: p.sessionN ?? null,
    refs: p.refs ?? {}, checks: p.checks ?? [], fill: p.fill ?? null, triggeredAt: p.triggeredAt ?? null,
    exit: p.exit ?? null, rNow: p.rNow ?? null, rMax: p.rMax ?? null, notes: p.notes ?? [], track: p.track ?? null,
  }
  return plan
}
