// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Risk rules of the day plan: settings, shares per risk unit, costs in R, the 2-trades-a-day limit, quality grades and
 * position-value warnings. Pure (synced to Deno). Lib text is English keys plus vars.
 * Course: risk-intro and risk-full lessons; lesson3 §4.11 (targets 1.5–2R). A = assumption. */
import { isClosedStatus, PLAN_STRATEGIES, type Plan, type PlanCheck, type PlanNote, type PlanQuality, type PlanSettings, type PlanSide, type PlanTargets } from './planTypes.ts'

/** Smallest target the plan accepts, in R (risk-full@15:03-15:24; lesson3@0:28:08 targets 1.5–2R). */
export const PLAN_MIN_TARGET_R = 1.5
/** New setups are blocked once this many trades were opened today (risk-full@15:38-15:50). */
export const DAILY_TRADE_LIMIT = 2
/** Suggested first risk unit in dollars (risk-full@00:15-00:21). */
export const SUGGESTED_RISK_USD = 10
/** Commission per side in dollars (risk-full@00:25-00:51). */
export const COMMISSION_USD = 2.5
/** Slippage as a share of the risk unit, fitted to the lesson's two cost examples (A). */
export const SLIPPAGE_FRACTION = 0.15
/** Position value above this multiple of equity gets a warning: intraday buying power (risk-full@16:34); 1× for
 * multi-day plans (A). */
export const MAX_POSITION_X = { day: 6, multi: 1 } as const

export const DEFAULT_PLAN_TARGETS: Readonly<PlanTargets> = Object.freeze({
  scSwing: 3,        // 2–5R, 3R 56% win +0.86R (sc-swing@05:56-09:00)
  dayAfter: 1.7,     // day-after@05:19-06:11
  boll1: 3,          // A: 1R 66% win, 3R +1.16R, best at 5–6R (bollinger@15:13-16:55)
  boll2: 'mid',      // middle band (bollinger@19:14-19:38)
  gap: 2,            // gaps@09:54-10:15
  scm: 2,            // 75% at 2R (scm-1@02:51-03:17)
  scr: 4,            // at least 2R, about 4R (scr@02:22-02:27)
  reversal: 2,       // 1.5 allowed (reversals@04:19-04:48)
  spring: 2,         // buy 80, stop 79, target 82 (lesson3 fr 37-15)
  ipoDay2: 2,        // lesson3@0:17:16-0:17:47
  ipoSwing: 2,       // 1.5–2R (lesson3 fr 21-15); 2 is A
} as PlanTargets)

export const DEFAULT_PLAN_SETTINGS: Readonly<PlanSettings> = Object.freeze({
  v: 1,
  targets: DEFAULT_PLAN_TARGETS,
  dayAfterStop: 'full',
  stpLmtPct: 0.02,                         // 3.37 → 3.45 "by judgement" (sc-swing@09:46-09:53); 2% is A
  bollK: 2.1,                              // bollinger@14:44-14:52
  boll2Pct: { index: 0.01, stock: 0.02 },  // bollinger@17:54-18:45, @22:11-22:29
  commissionUsd: COMMISSION_USD,
  minRR: PLAN_MIN_TARGET_R,                // the plan's own minimum (lesson3 §4.11), not the app's min_reward_risk (3)
  statusAlerts: false,
  muteFastWhenDelayed: true,
  scSwingMaxStopPct: 0.25,                 // A: mirrors the 25% IPO-swing limit (lesson3@0:28:08-0:29:02)
} as PlanSettings)

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const numIn = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** `prefs.plan` → settings. Anything malformed falls back to the default. Clamps: minRR ≥ 1.5 and every R target ≥ minRR
 * (risk-full@15:03-15:24); bollK 2–3 (≥ 2, bollinger@14:44-14:52; 3 cap A); boll2Pct 1–3% (@22:11-22:29);
 * stpLmtPct 0.5–5% (A); commission $0–50 (A); R targets ≤ 10 (A); scSwingMaxStopPct 5–50% (A). */
export function parsePlanSettings(v: unknown): PlanSettings {
  const p = obj(v), d = DEFAULT_PLAN_SETTINGS
  const minRR = numIn(p.minRR, PLAN_MIN_TARGET_R, 10, d.minRR)
  const t = obj(p.targets)
  const tr = (k: keyof PlanTargets) => numIn(t[k], minRR, 10, Math.max(minRR, d.targets[k] as number))
  const b2 = obj(p.boll2Pct)
  return {
    v: 1,
    targets: {
      scSwing: tr('scSwing'), dayAfter: tr('dayAfter'), boll1: tr('boll1'),
      boll2: t.boll2 === 'mid' ? 'mid' : typeof t.boll2 === 'number' && Number.isFinite(t.boll2) ? clamp(t.boll2, minRR, 10) : d.targets.boll2,
      gap: tr('gap'), scm: tr('scm'), scr: tr('scr'), reversal: tr('reversal'), spring: tr('spring'), ipoDay2: tr('ipoDay2'), ipoSwing: tr('ipoSwing'),
    },
    dayAfterStop: p.dayAfterStop === 'twoThirds' ? 'twoThirds' : 'full',
    stpLmtPct: numIn(p.stpLmtPct, 0.005, 0.05, d.stpLmtPct),
    bollK: numIn(p.bollK, 2, 3, d.bollK),
    boll2Pct: { index: numIn(b2.index, 0.01, 0.03, d.boll2Pct.index), stock: numIn(b2.stock, 0.01, 0.03, d.boll2Pct.stock) },
    commissionUsd: numIn(p.commissionUsd ?? p.commission, 0, 50, d.commissionUsd),
    minRR,
    statusAlerts: typeof p.statusAlerts === 'boolean' ? p.statusAlerts : d.statusAlerts,
    muteFastWhenDelayed: typeof p.muteFastWhenDelayed === 'boolean' ? p.muteFastWhenDelayed : d.muteFastWhenDelayed,
    scSwingMaxStopPct: numIn(p.scSwingMaxStopPct, 0.05, 0.5, d.scSwingMaxStopPct ?? 0.25),
  }
}

/** Shares for a dollar risk: floor(riskUsd / |entry − stop|) (risk-intro@00:52-01:41), to 3 decimals with fractional
 * shares (as calc.ts planPosition). 0 when the input is unusable. */
export function planShares(entry: number, stop: number, riskUsd: number, fractional = false): number {
  const dist = Math.abs(entry - stop)
  if (!(entry > 0) || !(stop > 0) || !(dist > 0) || !(riskUsd > 0)) return 0
  const raw = riskUsd / dist + 1e-9
  return fractional ? Math.floor(raw * 1000) / 1000 : Math.floor(raw)
}

/** Round-trip costs in R: (2 × commission + 0.15 × riskUsd) / riskUsd. 0.20R at $100 (risk-full@10:48-11:09), 0.65R at
 * $10, near the lesson's $15–18 on a $10 risk (@00:25-00:51). The 0.15 slippage factor is A. */
export function costR(riskUsd: number, commissionUsd = COMMISSION_USD, slippage = SLIPPAGE_FRACTION): number | null {
  if (!(riskUsd > 0) || !(commissionUsd >= 0) || !(slippage >= 0)) return null
  return (2 * commissionUsd + slippage * riskUsd) / riskUsd
}

/** A gross R multiple less the costs. */
export const netR = (r: number, cost: number | null) => (cost == null ? r : r - cost)

export interface QualityResult { verdict: 'ok' | 'near' | 'fail'; quality: PlanQuality | null; failed: PlanCheck[] }

/** Grade from the checks: every computable required check must pass; exactly one failing required check → 'near';
 * more → 'fail'. A = every required and preferred check passes; B = otherwise (a check we cannot compute is never A).
 * Manual checks (news) never block. */
export function planQuality(checks: PlanCheck[]): QualityResult {
  const failed = checks.filter(c => c.level === 'required' && c.pass === false)
  if (failed.length > 1) return { verdict: 'fail', quality: null, failed }
  if (failed.length === 1) return { verdict: 'near', quality: null, failed }
  const a = checks.every(c => c.level === 'manual' || c.pass === true)
  return { verdict: 'ok', quality: a ? 'A' : 'B', failed }
}

/** The plan with its quality set and status 'near' when exactly one required check fails. Null when more fail. */
export function withQuality(plan: Plan): Plan | null {
  const q = planQuality(plan.checks)
  if (q.verdict === 'fail') return null
  if (q.verdict === 'near') return { ...plan, status: 'near', quality: null }
  return { ...plan, quality: q.quality }
}

const OPEN_ORDER: readonly Plan['status'][] = ['waiting', 'forming']

/** Key of a symbol and side in the daily limit's `taken` list: 'ABC:long'. */
export const takenKey = (symbol: string, side: PlanSide) => `${symbol.trim().toUpperCase()}:${side}`

export interface DailyLimitOptions {
  /** The ET session evaluated. A plan the rule filled on it is blocked as well, also once it reached its target or stop:
   * once the limit is reached no new trade opens that day, whether the rule's order filled before or after that
   * (risk-full@15:38-15:50). Default: each plan's entryDay. A multi-day plan filled on an earlier session is a held
   * position and keeps its status. */
  day?: string
  /** takenKey() of each of the journal's trades opened that day, one entry per trade ('ABC:long' twice for two ABC
   * longs). Each entry leaves one plan the rule filled that day on that symbol and side as it is (the earliest fill),
   * because it is a trade counted, not a new one (A). Orders that have not filled, re-arms and other rules on the same
   * stock are still blocked: re-entering after a stop-out is a new trade. */
  taken?: readonly string[]
}

/** Daily limit: once `tradesToday` (the journal's trades opened on the session, ET) reaches the limit, every plan whose
 * order has not filled, and every plan the rule filled that session, is 'blocked': no Act now, no Plan trade, no setup
 * alert (risk-full@15:38-15:50). The rule's fill stays on the plan for the "what the order did" lines. A filled plan
 * matched to one of the journal's trades that day (`taken`) is left as it is. The tracker's snapshot keeps the
 * unblocked state, so a later run with fewer trades resumes an order that has not filled. */
export function applyDailyLimit(plans: Plan[], tradesToday: number, limit = DAILY_TRADE_LIMIT, o: DailyLimitOptions = {}): Plan[] {
  if (!(tradesToday >= limit)) return plans
  const note: PlanNote = { key: 'Daily limit: {n} trades opened today (the lesson allows {max})', vars: { n: tradesToday, max: limit } }
  const filledThatDay = (p: Plan) => p.fill != null && p.fill.day === (o.day ?? p.entryDay) && (p.status === 'triggered' || isClosedStatus(p.status))
  // match each journal trade to the earliest plan the rule filled that day on its symbol and side
  const left = new Map<string, number>()
  for (const k of o.taken ?? []) left.set(k, (left.get(k) ?? 0) + 1)
  const exempt = new Set<Plan>()
  const byFill = plans.filter(filledThatDay).sort((a, b) => (a.fill!.time ?? '').localeCompare(b.fill!.time ?? ''))
  for (const p of byFill) {
    const k = takenKey(p.symbol, p.side), n = left.get(k) ?? 0
    if (n > 0) { exempt.add(p); left.set(k, n - 1) }
  }
  return plans.map(p => {
    if (!OPEN_ORDER.includes(p.status) && !filledThatDay(p)) return p
    if (exempt.has(p)) return p
    const track = p.track ?? { through: null, status: p.status, stop: p.stop, target: p.target, risk: p.risk, fill: p.fill, triggeredAt: p.triggeredAt,
      exit: p.exit, best: p.fill ? p.fill.price : null, rMax: p.rMax, rNow: p.rNow, partial: p.partial, sessionsHeld: p.sessionsHeld, notes: p.notes }
    return { ...p, status: 'blocked', track, notes: [...p.notes.filter(n => n.key !== note.key), note] }
  })
}

/** Note keys for a stock with open plans on both sides (e.g. CBIO on 2026-12-03: a gap short held while a day-after
 * long waited). Each rule's plan stays as its rule made it; the note tells that only one side can be held. */
export const SIDE_CONFLICT_KEYS = Object.freeze({
  long: 'Conflict: a short plan is also open on this stock. Only one side can be held.',
  short: 'Conflict: a long plan is also open on this stock. Only one side can be held.',
})
const CONFLICT_OPEN: readonly Plan['status'][] = ['waiting', 'forming', 'triggered']

/** Adds (or clears) the side-conflict note: a plan gets it while another plan on the same symbol, on the other side, is
 * still open. Statuses, levels and orders are unchanged. Idempotent. */
export function markSideConflicts(plans: Plan[]): Plan[] {
  const sides = new Map<string, Set<PlanSide>>()
  for (const p of plans) if (CONFLICT_OPEN.includes(p.status)) {
    const s = sides.get(p.symbol) ?? new Set<PlanSide>()
    s.add(p.side); sides.set(p.symbol, s)
  }
  const keys = new Set<string>(Object.values(SIDE_CONFLICT_KEYS))
  return plans.map(p => {
    const had = p.notes.some(n => keys.has(n.key))
    const conflict = CONFLICT_OPEN.includes(p.status) && (sides.get(p.symbol)?.size ?? 0) > 1
    if (!conflict && !had) return p
    const notes = p.notes.filter(n => !keys.has(n.key))
    return { ...p, notes: conflict ? [...notes, { key: SIDE_CONFLICT_KEYS[p.side] }] : notes }
  })
}

/** Warnings for the position value at a size: above 6× equity for same-day plans (risk-full@16:34), above 1× for
 * multi-day plans (A). */
export function positionWarnings(positionValue: number, equity: number, horizon: 'day' | 'multi'): PlanNote[] {
  if (!(equity > 0) || !(positionValue > 0)) return []
  const x = positionValue / equity, max = MAX_POSITION_X[horizon]
  if (x <= max) return []
  return [{ key: horizon === 'day' ? 'Position value is {x}× the account, above the {max}× intraday limit' : 'Position value is {x}× the account; a multi-day plan above {max}× needs margin', vars: { x: Math.round(x * 10) / 10, max } }]
}

/** The plan's target in R, when it is a fixed multiple; null for the middle band before a fill. */
export function planTargetR(plan: Plan): number | null {
  if (plan.targetR != null) return plan.targetR
  if (plan.target == null || !(plan.risk > 0)) return null
  return Math.abs(plan.target - plan.order.entry) / plan.risk
}

/** Check that the target clears the plan's minimum reward:risk (lesson3 §4.11). Null target R (middle band): not computable. */
export function rewardRiskCheck(targetR: number | null, minRR: number): PlanCheck {
  return { key: 'Target at least {min}R', vars: { min: minRR }, pass: targetR == null ? null : targetR >= minRR - 1e-9, level: 'required',
    value: targetR == null ? '' : `${Math.round(targetR * 100) / 100}R`, cite: 'risk-full@15:03-15:24', assumption: false }
}

export const strategyHorizon = (p: Pick<Plan, 'strategy'>) => PLAN_STRATEGIES[p.strategy].horizon
