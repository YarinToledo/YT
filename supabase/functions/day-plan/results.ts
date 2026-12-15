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
const INT_MIN = -2147483648
const INT_MAX = 2147483647

/** A real calendar day 'YYYY-MM-DD' (2026-02-30 is not): the string survives a round trip through Date.UTC. */
export function realDay(v: unknown): v is string {
  if (typeof v !== 'string' || !DAY.test(v)) return false
  const [y, m, d] = v.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === v
}

/** As Postgres round(numeric)::integer, half away from zero; null outside integer (the migration's backfill). */
function pgInt(v: number | null): number | null {
  if (v == null) return null
  const r = Math.sign(v) * Math.round(Math.abs(v))
  return r >= INT_MIN && r <= INT_MAX ? r + 0 : null
}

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
export function planResultRows(rows: readonly SignalRow[], today: string, riskUsd: number | null, recordedAt: string, log: (msg: string) => void = () => {}): PlanResultRow[] {
  const usd = riskUsd != null && Number.isFinite(riskUsd) && riskUsd > 0 ? riskUsd : null
  const out = new Map<string, PlanResultRow>()
  for (const r of [...rows].sort((a, b) => a.trading_day.localeCompare(b.trading_day))) {
    if (!realDay(r.trading_day)) {
      log(`day-plan: plan_results: a day_plan row with trading_day ${JSON.stringify(String(r.trading_day).slice(0, 20))} skipped`)
      continue
    }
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
      const entryDay = p.entryDay
      out.set(key, {
        plan_key: key,
        result_day: r.trading_day,
        entry_day: realDay(entryDay) ? entryDay : null,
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
        sessions_held: pgInt(num(p.sessionsHeld)),
        risk_usd: r.trading_day === today ? usd : null,
        plan: p,
        recorded_at: recordedAt,
      })
    }
  }
  return [...out.values()]
}

/** plan_results rows written per request, and day_plan rows read per page (PostgREST's max rows is 1000). */
export const RESULT_BATCH = 500
export const PAGE = 1000
const MAX_PAGES = 200

/** One page of the day_plan rows to record: today's and those before `cutoff`, in a total order ((trading_day, symbol) is
 * unique for a kind), so pages neither overlap nor skip a row. */
export const dayPlanPagePath = (day: string, cutoff: string, offset: number, size: number) =>
  `market_signals?select=symbol,trading_day,payload&kind=eq.day_plan&or=(trading_day.eq.${day},trading_day.lt.${cutoff})`
  + `&order=trading_day.asc,symbol.asc&offset=${offset}&limit=${size}`

/** The total of a PostgREST Content-Range header (`0-999/1234`, `*\/0`); null when absent or not exact (`/*`). */
export function contentRangeTotal(h: string | null): number | null {
  const m = h?.match(/\/(\d+)$/)
  return m ? Number(m[1]) : null
}

export interface Page { rows: SignalRow[]; total: number | null }

/** Every row, page after page until a short page; throws unless the rows read equal the exact count (a server limit
 * below `size` or rows changing meanwhile), so nothing is deleted that was not read. */
export async function loadAllPages(page: (offset: number, size: number) => Promise<Page>, size = PAGE): Promise<SignalRow[]> {
  const rows: SignalRow[] = []
  let total: number | null = null
  for (let n = 0; ; n++) {
    if (n >= MAX_PAGES) throw new Error(`day_plan read stopped after ${MAX_PAGES} pages`)
    const p = await page(n * size, size)
    if (n === 0) total = p.total
    rows.push(...p.rows)
    if (p.rows.length < size) break
  }
  if (total == null || rows.length !== total) throw new Error(`day_plan read ${rows.length} rows of ${total ?? 'an unknown number'}`)
  return rows
}

export interface RetentionDeps {
  /** day_plan rows of `day` and of every day before `cutoff` (the ones about to be deleted); throws unless all read. */
  load: (day: string, cutoff: string) => Promise<SignalRow[]>
  /** Insert, ignoring keys already recorded; returns the HTTP status and, on an error, the body's `code` (no throw). */
  insert: (rows: PlanResultRow[]) => Promise<InsertResult>
  pruneAlerts: (cutoff: string) => Promise<unknown>
  prunePlans: (cutoff: string) => Promise<unknown>
  log: (msg: string) => void
}

/** An insert's outcome: the HTTP status, and the error body's `code` (a Postgres SQLSTATE, or PostgREST's PGRST…). */
export interface InsertResult { status: number; code: string | null }

const ok = (r: InsertResult) => r.status >= 200 && r.status < 300
/** The row itself was refused: Postgres classes 22 (data exception: a bad value) and 23 (integrity: a check, not null).
 * PostgREST answers 400 for request and schema errors too (PGRST204 a missing column, PGRST102 a bad body): those are
 * not the row's fault and must never let rows be skipped and day_plan deleted. */
export const badRow = (r: InsertResult) => r.status === 400 && r.code != null && /^2[23][0-9A-Z]{3}$/.test(r.code)
const fail = (r: InsertResult) => new Error(`plan_results insert HTTP ${r.status}${r.code ? ` ${r.code}` : ''}`)

/** Write `rows`; a batch refused as bad data is written again row by row, and a row refused as bad data is skipped and
 * logged (one bad row must not keep every day_plan row for ever). Any other failure throws, and so does a batch whose
 * rows were all refused (more likely a fault of the request than of every row). Returns the rows skipped. */
async function writeResults(d: RetentionDeps, rows: PlanResultRow[]): Promise<number> {
  let skipped = 0
  for (let i = 0; i < rows.length; i += RESULT_BATCH) {
    const batch = rows.slice(i, i + RESULT_BATCH)
    const res = await d.insert(batch)
    if (ok(res)) continue
    if (!badRow(res)) throw fail(res)
    let refused = 0
    for (const r of batch) {
      const one = await d.insert([r])
      if (ok(one)) continue
      if (!badRow(one)) throw fail(one)
      refused += 1
      d.log(`day-plan: plan_results refused plan ${r.plan_key} (${r.result_day}, ${one.code}); skipped`)
    }
    if (refused === batch.length) throw new Error(`plan_results refused all ${refused} rows of a batch`)
    skipped += refused
  }
  return skipped
}

/** End of day: record the final plans of today and of the rows about to be deleted, then delete plan_alerts and day_plan
 * rows before `cutoff`. day_plan rows are deleted only once every row was read and written (a row the table refuses as
 * bad is skipped and logged): a failed or partial read, or any other failed write (no table before the migration, a
 * network error), keeps them for the next day's run. Prune errors are ignored (spec §2). */
export async function recordAndPrune(d: RetentionDeps, day: string, cutoff: string, riskUsd: number | null, nowIso: string): Promise<{ recorded: number | null; skipped: number }> {
  let recorded: number | null = null
  let skipped = 0
  try {
    const rows = planResultRows(await d.load(day, cutoff), day, riskUsd, nowIso, d.log)
    skipped = await writeResults(d, rows)
    recorded = rows.length - skipped
  } catch (e) {
    d.log(`day-plan: plan_results not written (${(e as Error).message}); day_plan rows before ${cutoff} kept`)
  }
  await Promise.all([
    d.pruneAlerts(cutoff).catch(() => null),
    recorded != null ? d.prunePlans(cutoff).catch(() => null) : null,
  ])
  return { recorded, skipped }
}
