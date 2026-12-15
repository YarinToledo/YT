// Saved long-term scans (saved-scan-and-dcf-spec part 2), run by the long-term function: 'scan_run' (a signed-in user,
// one of their own scans) and the weekly scans, inside the Saturday digest. No Deno APIs, so vitest runs this file.
// Reads only stored rows (lt_metrics, lt_inputs, lt_criteria, the previous run): nothing is fetched per ticker.
// The results stored are always scanRunRecord's: runScan, then withDelta, then fitScanResults (_shared/scan/ltScan.ts).
// Every output is a rule check from the course lessons, not a recommendation.
import { activeCriteria } from '../_shared/scan/ltCriteria.ts'
import { parseScanDef, scanCriteriaV, scanMessage, scanRunRecord, type ScanRecord, type ScanRow } from '../_shared/scan/ltScan.ts'
import type { LtInputs, LtMetrics } from '../_shared/scan/ltTypes.ts'
import { inList, q, type Store } from './store.ts'

/** Runs kept a scan: a year of weekly runs (the rest are deleted after each run). */
export const SCAN_RUNS_KEEP = 52
/** A manual run of the same scan is refused this soon after the last one (each run screens the whole universe). */
export const SCAN_COOLDOWN_MS = 60_000

export class ScanError extends Error {
  constructor(public status: number, message: string, public key: string) { super(message) }
}

export interface SavedScan { id: string; user_id: string; name: string; def: unknown; schedule: string }
/** The stored rows a run reads; criteriaRows and inputs are the scan owner's. */
export interface ScanData {
  today: string
  metrics: LtMetrics[]
  criteriaRows: { version: number; config: unknown }[]
  inputs: Record<string, LtInputs>
}
export interface ScanOutcome { record: ScanRecord; runId: string | null; criteriaV: number }

const SCAN_COLS = 'id,user_id,name,def,schedule'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (x: unknown): x is string => typeof x === 'string' && UUID_RE.test(x)

/** One of the user's own scans (the service role reads past RLS, so the owner is in the filter); null when none. */
export async function ownScan(store: Store, scanId: string, userId: string): Promise<SavedScan | null> {
  if (!isUuid(scanId) || !isUuid(userId)) return null
  return (await store.select<SavedScan>(`lt_saved_scans?select=${SCAN_COLS}&id=eq.${q(scanId)}&user_id=eq.${q(userId)}`))[0] ?? null
}

const weeklyScans = (store: Store, userId: string) =>
  store.select<SavedScan>(`lt_saved_scans?select=${SCAN_COLS}&user_id=eq.${q(userId)}&schedule=eq.weekly&order=name`)

/** Run one scan and store it (unless dryRun). It does not prune: the caller calls pruneRuns once the run is final (a
 * weekly run whose message fails is deleted again, and an old run deleted before that would be lost). cooldownMs
 * refuses a run when the previous one is younger (manual runs). */
export async function runSavedScan(
  store: Store, scan: SavedScan, source: 'manual' | 'weekly', data: ScanData,
  o: { nowMs: number; dryRun?: boolean; cooldownMs?: number },
): Promise<ScanOutcome> {
  const def = parseScanDef(scan.def)
  if (!def) throw new ScanError(422, 'The saved scan definition is not valid', 'bad_def')
  const prev = (await store.select<{ ran_at: string; criteria_v: number; results: ScanRow[] }>(
    `lt_scan_runs?select=ran_at,criteria_v,results&scan_id=eq.${q(scan.id)}&order=ran_at.desc&limit=1`))[0] ?? null
  if (o.cooldownMs && prev) {
    const age = o.nowMs - Date.parse(prev.ran_at)
    if (Number.isFinite(age) && age < o.cooldownMs) throw new ScanError(429, 'This scan ran less than a minute ago', 'cooldown')
  }
  const active = activeCriteria(data.criteriaRows)
  const criteriaV = scanCriteriaV(active.version)
  const record = scanRunRecord(def, data.metrics, active.criteria, data.inputs, { today: data.today }, criteriaV, prev)
  if (o.dryRun) return { record, runId: null, criteriaV }
  const [ins] = await store.insertNew<{ id: string }>('lt_scan_runs',
    [{ scan_id: scan.id, user_id: scan.user_id, source, criteria_v: criteriaV, results: record.results }], 'scan_id,id')
  return { record, runId: ins?.id ?? null, criteriaV }
}

/** Keep a scan's SCAN_RUNS_KEEP newest runs. */
export async function pruneRuns(store: Store, scanId: string): Promise<void> {
  const old = await store.select<{ id: string }>(`lt_scan_runs?select=id&scan_id=eq.${q(scanId)}&order=ran_at.desc,id.desc&offset=${SCAN_RUNS_KEEP}&limit=1000`)
  if (old.length) await store.del(`lt_scan_runs?scan_id=eq.${q(scanId)}&id=in.${inList(old.map(r => r.id))}`)
}

export interface WeeklySummary { scans: number; ran: number; failed: number; sent: number; truncated: number; errors: string[] }

/** The owner's weekly scans, with the digest. A scan's message is sent after its run is stored; when the send fails the
 * run is deleted again, so next week compares against the run before and the change is not lost, and nothing is
 * pruned. The prune runs after a successful send or when there is no message. One failing scan does
 * not stop the others; the digest itself never fails on them (the caller catches). */
export async function runWeeklyScans(
  store: Store, ownerId: string, data: ScanData, send: (text: string) => Promise<void>, o: { nowMs: number; dryRun: boolean },
): Promise<WeeklySummary> {
  const scans = await weeklyScans(store, ownerId)
  const out: WeeklySummary = { scans: scans.length, ran: 0, failed: 0, sent: 0, truncated: 0, errors: [] }
  for (const scan of scans) {
    try {
      const r = await runSavedScan(store, scan, 'weekly', data, { nowMs: o.nowMs, dryRun: o.dryRun })
      out.ran++
      out.truncated += r.record.truncated
      if (o.dryRun) continue
      const text = scanMessage(scan.name, r.record.changes)
      if (text) {
        try {
          await send(text)
          out.sent++
        } catch (e) {
          if (r.runId) await store.del(`lt_scan_runs?scan_id=eq.${q(scan.id)}&id=eq.${q(r.runId)}`).catch(() => undefined)
          throw e
        }
      }
      // only now is the run final: a failed send above deleted it and kept every older run
      await pruneRuns(store, scan.id)
    } catch (e) {
      out.failed++
      out.errors.push(String((e as Error)?.message ?? e).slice(0, 120))
    }
  }
  return out
}
