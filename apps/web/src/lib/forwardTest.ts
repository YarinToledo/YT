/** Forward-test summary (Yarin's decision ה(4), docs/team/yarin-decisions-2026-12-15.md): what each strategy's rules
 * would have done, from the plans the `day-plan` function saved, per strategy and quality, with costs and the Wilson
 * range. Pure: no React, storage or clock.
 *
 * A trade is a plan that filled and closed with an exit R (planTrack: `exit.r`, partial exits already blended in).
 * Net R = gross R − the round-trip cost in R (planRisk costR at the risk unit; the caller passes it). A win is net R
 * above 0. These are the rules on market bars, not the user's fills, and not a recommendation. */
import type { Plan, PlanQuality, PlanStatus, PlanStrategy } from './planTypes'
import { PLAN_STRATEGY_IDS } from './planTypes'
import { SMALL_SAMPLE, wilson } from './wilson'

/** One saved day of plans (a `day_plan` row's day and plans, from any symbol). */
export interface PlanDay { day: string; plans: readonly Plan[] }

/** One plan per key, from the latest day it was saved on: a multi-day plan is saved again each session, and the last
 * snapshot has its outcome. Order: by first appearance in that latest-first pass. */
export function latestPlans(days: readonly PlanDay[]): Plan[] {
  const sorted = [...days].sort((a, b) => b.day.localeCompare(a.day))
  const seen = new Map<string, Plan>()
  for (const d of sorted) for (const p of d.plans) if (!seen.has(p.key)) seen.set(p.key, p)
  return [...seen.values()]
}

/** The win rate at which the expectancy (lib/expectancy.ts: p × target − (1 − p) − cost) is zero:
 * (1 + cost) ÷ (target + 1). Null without a target or a cost. */
export function breakevenWinRate(targetR: number | null, costR: number | null): number | null {
  if (targetR == null || !(targetR > 0) || costR == null || !Number.isFinite(costR)) return null
  return (1 + costR) / (targetR + 1)
}

export interface FtGroup {
  /** Closed trades with an exit R. */
  n: number
  /** Trades with net R above 0; null when the cost is not known. */
  wins: number | null
  winRate: number | null
  /** 95% Wilson range of winRate. */
  range: { lo: number; hi: number } | null
  /** Fewer than SMALL_SAMPLE trades. */
  small: boolean
  grossAvg: number | null
  netAvg: number | null
  /** Sum of net R (0 with no trades); null when the cost is not known. */
  netTotal: number | null
  /** breakevenWinRate when every trade has the same target R; else null. */
  breakeven: number | null
}

export interface FtStrategy extends FtGroup {
  strategy: PlanStrategy
  /** Plans that never filled and are over: expired, blocked or near. */
  notTriggered: number
  /** Filled and not closed yet. */
  open: number
  /** Closed without a usable exit R (shown as not checked). */
  noR: number
  byQuality: Record<PlanQuality, FtGroup>
}

export interface ForwardTest {
  strategies: FtStrategy[]
  /** First and last entry day of the plans read; null with none. */
  days: { first: string; last: string } | null
}

const NOT_TRIGGERED: readonly PlanStatus[] = ['expired', 'blocked', 'near']

const hasR = (p: Plan) => p.fill != null && p.exit != null && Number.isFinite(p.exit.r)

function summarize(trades: readonly Plan[], costR: number | null): FtGroup {
  const n = trades.length
  const known = costR != null && Number.isFinite(costR)
  const gross = trades.map(p => p.exit!.r)
  const net = known ? gross.map(r => r - costR!) : null
  const wins = net ? net.filter(r => r > 0).length : null
  const winRate = wins != null && n > 0 ? wins / n : null
  const targets = new Set(trades.map(p => p.targetR))
  const target = targets.size === 1 ? [...targets][0] : null
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
  return {
    n, wins, winRate,
    range: winRate != null ? wilson(winRate, n) : null,
    small: n < SMALL_SAMPLE,
    grossAvg: n > 0 ? sum(gross) / n : null,
    netAvg: net && n > 0 ? sum(net) / n : null,
    netTotal: net ? sum(net) : null,
    breakeven: n > 0 ? breakevenWinRate(target ?? null, known ? costR : null) : null,
  }
}

/** The summary per strategy (every strategy, most trades first, then PLAN_STRATEGY_IDS order). `costR` is the
 * round-trip cost in R at the risk unit, or null when it is not known (then the net numbers and the win rate are). */
export function forwardTest(plans: readonly Plan[], costR: number | null): ForwardTest {
  const strategies = PLAN_STRATEGY_IDS.map((strategy): FtStrategy => {
    const mine = plans.filter(p => p.strategy === strategy)
    const trades = mine.filter(hasR)
    return {
      strategy,
      ...summarize(trades, costR),
      notTriggered: mine.filter(p => p.fill == null && NOT_TRIGGERED.includes(p.status)).length,
      open: mine.filter(p => p.fill != null && p.exit == null).length,
      noR: mine.filter(p => p.fill != null && p.exit != null && !Number.isFinite(p.exit.r)).length,
      byQuality: {
        A: summarize(trades.filter(p => p.quality === 'A'), costR),
        B: summarize(trades.filter(p => p.quality === 'B'), costR),
      },
    }
  })
  const order = (s: PlanStrategy) => PLAN_STRATEGY_IDS.indexOf(s)
  strategies.sort((a, b) => b.n - a.n || order(a.strategy) - order(b.strategy))
  const dayList = plans.map(p => p.entryDay).sort()
  return { strategies, days: dayList.length ? { first: dayList[0], last: dayList[dayList.length - 1] } : null }
}
