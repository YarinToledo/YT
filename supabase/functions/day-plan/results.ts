// The plan_results rows (20261216100000_plan_results.sql): the permanent forward-test record of every final day plan.
// Pure, no Deno. index.ts writes them at the end-of-day run, before day_plan rows older than KEEP_DAYS are deleted; a
// failed write keeps those rows. The rules are the migration's backfill, so a row looks the same whichever wrote it:
// one row per plan key, from the first day the plan was final; a malformed entry is skipped; a number that is not a
// finite number is null. Each row is what the rule's order would have done, not a fill of the user's.
import type { PlanStatus } from '../_shared/scan/planTypes.ts'
import type { SignalRow } from './run.ts'

/** The final statuses (CLOSED_STATUSES, near included): the table's status check. */
export const RESULT_STATUSES: readonly PlanStatus[] = ['stopped', 'target', 'eod', 'expired', 'blocked', 'near']
const SYMBOL = /^[A-Z0-9.^-]{1,16}$/
const STRATEGY = /^[a-zA-Z0-9_]{1,40}$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
const EXIT_REASONS = ['stop', 'target', 'eod', 'hold']

export interface PlanResultRow {
  plan_key: string
  result_day: string
  entry_day: string | null
  symbol: string
  strategy: string
  side: 'long' | 'short'
  quality: 'A' | 'B' | null
  status: PlanStatus
  filled: boolean
  entry: number | null
  stop: number | null
  risk: number | null
  exit_price: number | null
  exit_reason: string | null
  r_gross: number | null
  r_max: number | null
  sessions_held: number | null
  risk_usd: number | null
  plan: Record<string, unknown>
  recorded_at: string
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)

/** The final plans in `rows` (day_plan rows of any days) as plan_results rows. `riskUsd` (the dollar-risk setting now)
 * is kept only on rows whose day is `today`: for an earlier day the setting then is not known. */
export function planResultRows(rows: readonly SignalRow[], today: string, riskUsd: number | null, recordedAt: string): PlanResultRow[] {
  const usd = riskUsd != null && Number.isFinite(riskUsd) && riskUsd > 0 ? riskUsd : null
  const out = new Map<string, PlanResultRow>()
  for (const r of [...rows].sort((a, b) => a.trading_day.localeCompare(b.trading_day))) {
    if (!DAY.test(r.trading_day)) continue
    const plans = obj(r.payload)?.plans
    if (!Array.isArray(plans)) continue
    for (const raw of plans) {
      const p = obj(raw)
      if (!p) continue
      const key = str(p.key), symbol = str(p.symbol), strategy = str(p.strategy), side = p.side, status = p.status as PlanStatus
      if (!key || key.length > 200 || out.has(key)) continue
      if (!RESULT_STATUSES.includes(status) || !symbol || !SYMBOL.test(symbol) || !strategy || !STRATEGY.test(strategy)) continue
      if (side !== 'long' && side !== 'short') continue
      const exit = obj(p.exit)
      const reason = str(exit?.reason)
      const held = num(p.sessionsHeld)
      const entryDay = str(p.entryDay)
      out.set(key, {
        plan_key: key,
        result_day: r.trading_day,
        entry_day: entryDay && DAY.test(entryDay) ? entryDay : null,
        symbol, strategy, side, status,
        quality: p.quality === 'A' || p.quality === 'B' ? p.quality : null,
        filled: obj(p.fill) != null,
        entry: num(obj(p.order)?.entry),
        stop: num(p.stop),
        risk: num(p.risk),
        exit_price: num(exit?.price),
        exit_reason: reason && EXIT_REASONS.includes(reason) ? reason : null,
        r_gross: num(exit?.r),
        r_max: num(p.rMax),
        sessions_held: held == null ? null : Math.round(held),
        risk_usd: r.trading_day === today ? usd : null,
        plan: p,
        recorded_at: recordedAt,
      })
    }
  }
  return [...out.values()]
}

/** plan_results rows written per request. */
export const RESULT_BATCH = 500

export interface RetentionDeps {
  /** day_plan rows of `day` and of every day before `cutoff` (the ones about to be deleted). */
  load: (day: string, cutoff: string) => Promise<SignalRow[]>
  /** Insert, ignoring keys already recorded; throws on an error. */
  insert: (rows: PlanResultRow[]) => Promise<void>
  pruneAlerts: (cutoff: string) => Promise<unknown>
  prunePlans: (cutoff: string) => Promise<unknown>
  log: (msg: string) => void
}

/** End of day: record the final plans of today and of the rows about to be deleted, then delete plan_alerts and day_plan
 * rows before `cutoff`. day_plan rows are deleted only once the record is written: a failed load or write (no table
 * before the migration, a network error) keeps them for the next day's run. Prune errors are ignored (spec §2). */
export async function recordAndPrune(d: RetentionDeps, day: string, cutoff: string, riskUsd: number | null, nowIso: string): Promise<{ recorded: number | null }> {
  let recorded: number | null = null
  try {
    const rows = planResultRows(await d.load(day, cutoff), day, riskUsd, nowIso)
    for (let i = 0; i < rows.length; i += RESULT_BATCH) await d.insert(rows.slice(i, i + RESULT_BATCH))
    recorded = rows.length
  } catch (e) {
    d.log(`day-plan: plan_results not written (${(e as Error).message}); day_plan rows before ${cutoff} kept`)
  }
  await Promise.all([
    d.pruneAlerts(cutoff).catch(() => null),
    recorded != null ? d.prunePlans(cutoff).catch(() => null) : null,
  ])
  return { recorded }
}
