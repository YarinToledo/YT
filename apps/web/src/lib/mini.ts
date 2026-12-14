import { realizedTrades, tradePnl } from './calc'
import { etDay } from './marketClock'
import type { Plan } from './planTypes'
import type { PlanSection } from './sessionData'
import type { Trade } from './types'

/** The plan rows the /mini window lists: every section of today's plan except near misses (they are shown on /plan for
 * learning only, not as a plan). Keeps the page's order. */
export function miniPlans(sections: readonly PlanSection[] | null | undefined): Plan[] {
  if (!sections) return []
  return sections.filter(s => s.id !== 'near').flatMap(s => s.items.map(i => i.plan))
}

/** Realized P&L of trades closed on the New York session day `day` (YYYY-MM-DD), net of fees, the same day the plan
 * and the monthly summary use. Trades without a usable exit price are left out (their result is unknown). */
export function realizedOnEtDay(trades: Trade[], day: string): { pnl: number; n: number } {
  let pnl = 0, n = 0
  for (const t of realizedTrades(trades)) {
    const at = t.closed_at ? Date.parse(t.closed_at) : NaN
    if (!Number.isFinite(at) || etDay(at) !== day) continue
    pnl += tradePnl(t) ?? 0
    n++
  }
  return { pnl, n }
}
