/** Position size of a day-plan row for the user's risk unit: the dollar unit when `riskUnit === 'usd'`, otherwise
 * equity × risk_per_trade_pct (TradePlanner.tsx:28-29 stores both in prefs). Pure (synced to Deno; the app passes
 * prefs, equity and settings). Sizes are computed, never stored in day_plan rows. */
import { PLAN_STRATEGIES, type Plan, type PlanNote } from './planTypes'
import { COMMISSION_USD, costR, netR, planShares, planTargetR, positionWarnings, SUGGESTED_RISK_USD } from './planRisk'

export type RiskUnit = 'usd' | 'pct'
export interface RiskBudget {
  unit: RiskUnit
  riskUsd: number | null           // null: no usable risk (no equity, or an empty $ unit)
  fromPct: number | null           // equity × risk % in dollars, for the "%" label and as the starting $ value
  suggestedUsd: number             // $10 (risk-full@00:15-00:21)
}

const toNum = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string' || v.trim() === '') return null
  const n = Number(v.trim())
  return Number.isFinite(n) ? n : null
}

/** The dollar risk per trade. `riskUsd` may be the stored string ('100') or a number. riskPct is in percent units
 * (1.5 = 1.5%, as AccountSettings.risk_per_trade_pct). */
export function riskBudget(prefs: { riskUnit?: unknown; riskUsd?: unknown }, equity: number, riskPct: number): RiskBudget {
  const fromPct = equity > 0 && riskPct > 0 && riskPct <= 100 ? (equity * riskPct) / 100 : null
  if (prefs.riskUnit === 'usd') {
    const usd = toNum(prefs.riskUsd)
    return { unit: 'usd', riskUsd: usd != null && usd > 0 ? usd : null, fromPct, suggestedUsd: SUGGESTED_RISK_USD }
  }
  return { unit: 'pct', riskUsd: fromPct, fromPct, suggestedUsd: SUGGESTED_RISK_USD }
}

export type PlanSize =
  | { ok: true; shares: number; riskUsd: number; riskAmount: number; positionValue: number; costR: number | null
      targetR: number | null; netTargetR: number | null; warnings: PlanNote[]; provisional: boolean }
  | { ok: false; error: string; vars?: Record<string, string | number> }

export interface SizeOptions { equity: number; fractional?: boolean; commissionUsd?: number }

/** Shares and dollars for one plan. Uses the order's entry and the plan's risk per share, so a Bollinger option 2 plan
 * is sized on its provisional stop (1% below the limit, bollinger@19:22-19:33, A) and marked `provisional`.
 * Errors are English keys. */
export function sizePlan(plan: Plan, riskUsd: number | null, o: SizeOptions): PlanSize {
  if (plan.status === 'forming' || !(plan.order.entry > 0) || !(plan.risk > 0)) return { ok: false, error: 'No levels yet: they come from the trigger candle.' }
  if (riskUsd == null || !(riskUsd > 0)) return { ok: false, error: 'Set a risk unit in dollars or a risk percent to see share counts.' }
  // Sized on the order's entry and the plan's original risk per share (a trailed stop does not resize the order).
  const entry = plan.order.entry
  const stop = entry - (plan.side === 'long' ? 1 : -1) * plan.risk
  const shares = planShares(entry, stop, riskUsd, o.fractional ?? false)
  if (!(shares > 0)) return { ok: false, error: 'A risk of {usd} is too small for one share at this stop distance.', vars: { usd: `$${riskUsd.toFixed(2)}` } }
  const dist = Math.abs(entry - stop)
  const positionValue = shares * entry
  const cost = costR(riskUsd, o.commissionUsd ?? COMMISSION_USD)
  const targetR = planTargetR(plan)
  return {
    ok: true, shares, riskUsd, riskAmount: shares * dist, positionValue, costR: cost, targetR,
    netTargetR: targetR == null ? null : netR(targetR, cost),
    warnings: positionWarnings(positionValue, o.equity, PLAN_STRATEGIES[plan.strategy].horizon),
    provisional: plan.stop == null,
  }
}
