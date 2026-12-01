// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Parsing of stored `day_plan` rows (day-plan spec §2): one row per symbol and day, written by the `day-plan` function.
 * Pure (synced to Deno): the app (sessionData.ts) and the function (carried multi-day plans, change detection) read
 * rows the same way. Every plan is a rule check from the course lessons, not a recommendation. */
import { sortPlans } from './planEngine.ts'
import {
  makePlan, PLAN_STATUSES, PLAN_STRATEGY_IDS, type DayPlanPrice, type DayPlanRow, type Plan, type PlanCheck, type PlanNote,
  type PlanOrder, type PlanStatus, type PlanStrategy,
} from './planTypes.ts'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^\d{2}:\d{2}$/
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const numOrNull = (x: unknown): number | null => (num(x) ? x : null)
const obj = (x: unknown): x is Record<string, unknown> => x != null && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown): string | null => (typeof x === 'string' && x ? x : null)
const timeOrNull = (x: unknown): string | null => (typeof x === 'string' && TIME.test(x) ? x : null)

const ORDER_TYPES: readonly PlanOrder['type'][] = ['STP', 'STP LMT', 'LMT', 'MKT']

function parseChecks(x: unknown): PlanCheck[] {
  if (!Array.isArray(x)) return []
  return x.filter((c): c is PlanCheck => obj(c) && typeof c.key === 'string' && (c.pass === true || c.pass === false || c.pass === null)
    && (c.level === 'required' || c.level === 'preferred' || c.level === 'manual'))
}
const parseNotes = (x: unknown): PlanNote[] => (Array.isArray(x) ? x.filter((n): n is PlanNote => obj(n) && typeof n.key === 'string') : [])

/** One stored plan. Plans without a known strategy, status, side or a numeric entry are dropped. The symbol comes from
 * the row; entryDay comes from the plan, else from its key ('YYYY-MM-DD:strategy:SYMBOL:side:seq'), else the row's day. */
export function parsePlan(x: unknown, symbol: string, day: string): Plan | null {
  if (!obj(x)) return null
  const { strategy, status, side, order } = x
  if (typeof strategy !== 'string' || !PLAN_STRATEGY_IDS.includes(strategy as PlanStrategy)) return null
  if (typeof status !== 'string' || !PLAN_STATUSES.includes(status as PlanStatus)) return null
  if (side !== 'long' && side !== 'short') return null
  if (!obj(order) || !num(order.entry) || !ORDER_TYPES.includes(order.type as PlanOrder['type'])) return null
  const key = str(x.key) ?? undefined
  const entryDay = typeof x.entryDay === 'string' && DAY.test(x.entryDay) ? x.entryDay : key && DAY.test(key.slice(0, 10)) ? key.slice(0, 10) : day
  const refs: Record<string, number> = {}
  if (obj(x.refs)) for (const [k, v] of Object.entries(x.refs)) if (num(v)) refs[k] = v
  return makePlan({
    ...(x as Partial<Plan>), key, symbol, entryDay, strategy: strategy as PlanStrategy, side, status: status as PlanStatus,
    order: { type: order.type as PlanOrder['type'], entry: order.entry, limit: numOrNull(order.limit), tif: order.tif === 'GTC' ? 'GTC' : 'DAY' },
    stop: numOrNull(x.stop), target: numOrNull(x.target), risk: num(x.risk) ? x.risk : 0, seq: num(x.seq) ? x.seq : 1,
    refs, checks: parseChecks(x.checks), notes: parseNotes(x.notes),
  })
}

/** Parse a `day_plan` payload (§2). Null when the payload is not an object; bad plans are dropped; plans come sorted. */
export function parseDayPlan(symbol: string, day: string, payload: unknown): DayPlanRow | null {
  if (!obj(payload) || !symbol || !DAY.test(day)) return null
  const plans = Array.isArray(payload.plans) ? payload.plans.map(p => parsePlan(p, symbol, day)).filter((p): p is Plan => p != null) : []
  const pr = payload.price
  const price: DayPlanPrice | null = obj(pr) ? { last: numOrNull(pr.last), prev_close: numOrNull(pr.prev_close), high: numOrNull(pr.high), low: numOrNull(pr.low) } : null
  return {
    v: 1, symbol, day, as_of: timeOrNull(payload.as_of), delayed: payload.delayed === true, halted: payload.halted === true, price,
    plans: sortPlans(plans),
  }
}
