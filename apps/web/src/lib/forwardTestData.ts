/** Reads the plans for the forward-test summary: the `day_plan` rows of the last FORWARD_DAYS days (the function keeps
 * them 30 days, supabase/functions/day-plan/run.ts KEEP_DAYS). A table that keeps the results longer is planned in the
 * backend; until then the screen says "Last 30 days". Never throws. */
import { isDemo, supabase } from './data'
import { latestPlans, type PlanDay } from './forwardTest'
import { etDay } from './marketClock'
import { buildDemoDay } from './planDemo'
import { parseDayPlan } from './planRows'
import type { Plan } from './planTypes'
import type { Db } from './sessionData'

export const FORWARD_DAYS = 30
const PAGE = 1000

/** ok: the plans read (one per key, latest copy). demo: the demo day's plans (sample data, nothing saved). */
export type FtRead = { state: 'ok'; plans: Plan[] } | { state: 'demo'; plans: Plan[] } | { state: 'error' }

/** The first New York day read: FORWARD_DAYS calendar days before the New York day of `now`. */
export function forwardFromDay(now: number): string {
  const d = new Date(`${etDay(now)}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - FORWARD_DAYS)
  return d.toISOString().slice(0, 10)
}

export async function loadForwardPlans(now: number, db: Db | null = isDemo || !supabase ? null : supabase): Promise<FtRead> {
  if (!db) {
    try { return { state: 'demo', plans: buildDemoDay(etDay(now)).result.plans } } catch { return { state: 'demo', plans: [] } }
  }
  try {
    const from = forwardFromDay(now)
    const byDay = new Map<string, Plan[]>()
    for (let start = 0; ; start += PAGE) {
      const { data, error } = await db.from('market_signals').select('symbol, trading_day, payload').eq('kind', 'day_plan').gte('trading_day', from)
        .order('trading_day', { ascending: true }).order('symbol', { ascending: true }).range(start, start + PAGE - 1)
      if (error || !Array.isArray(data)) return { state: 'error' }
      for (const r of data as { symbol?: unknown; trading_day?: unknown; payload?: unknown }[]) {
        if (typeof r.symbol !== 'string' || typeof r.trading_day !== 'string') continue
        const row = parseDayPlan(r.symbol, r.trading_day, r.payload)
        if (!row) continue
        const list = byDay.get(r.trading_day) ?? []
        list.push(...row.plans)
        byDay.set(r.trading_day, list)
      }
      if (data.length < PAGE) break
    }
    const days: PlanDay[] = [...byDay].map(([day, plans]) => ({ day, plans }))
    return { state: 'ok', plans: latestPlans(days) }
  } catch {
    return { state: 'error' }
  }
}
