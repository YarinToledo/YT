/** Saved long-term scans, read side (saved-scan-and-dcf-spec.md part 2; tables in 20261217100000_lt_saved_scans.sql):
 * the user's scans (lt_saved_scans, own rows by RLS) and their runs (lt_scan_runs, written only by the long-term
 * function, read here). A run is a rule check from the course lessons ("pass X of Y" for each stock), not a
 * recommendation. Creating, editing and running a scan come with the scan_run mode (#121); this file only reads and
 * deletes. Demo mode keeps two fictional scans in this browser, and computes their runs with the same runScan and
 * withDelta the function uses. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { LT_CRITERIA_V2 } from './ltCriteria'
import { demoDay, demoInputs, demoMetrics } from './ltDemo'
import { runScan, withDelta, type ScanDef, type ScanRow } from './ltScan'
import type { LtInputs } from './ltTypes'
import type { DbError, LtMsg } from './ltApi'

/** The table's trigger refuses the 21st scan of a user. */
export const SAVED_SCANS_MAX = 20
/** The function keeps the newest 52 runs of a scan. */
export const SCAN_RUNS_KEEP = 52
export const SAVED_SCANS_MIGRATION = '20261217100000_lt_saved_scans.sql'
export const SAVED_SCANS_MISSING_KEY = 'Saved scans are not in the database yet (migration {file}).'
export const DEMO_SCANS_KEY = 'tradepilot-lt-demo-scans'

export type ScanSchedule = 'manual' | 'weekly'
export interface SavedScan {
  id: string
  name: string
  /** As stored. Read here only through universeOf; the full check (parseScanDef) comes with the edit form. */
  def: unknown
  criteriaV: number
  schedule: ScanSchedule
  createdAt: string
  updatedAt: string
}
export interface RunMeta { id: string; scanId: string; ranAt: string; source: ScanSchedule; criteriaV: number }
export interface RunView extends RunMeta {
  /** This run used other rules than the run before it, so its rows carry no change against it. */
  rulesChanged: boolean
  /** The scan's oldest kept run: nothing to compare with. */
  first: boolean
}
export type Universe = { kind: 'tickers'; tickers: string[] } | { kind: 'sector'; sector: string } | { kind: 'lt_universe' }

/** The client the screen reads through (a Supabase client; tests pass a stub). null = demo mode. */
export type ScanDb = Pick<SupabaseClient, 'from'>
export type KV = Pick<Storage, 'getItem' | 'setItem'>

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0
const isStrs = (x: unknown): x is string[] => Array.isArray(x) && x.every(v => typeof v === 'string')
const isSchedule = (x: unknown): x is ScanSchedule => x === 'manual' || x === 'weekly'
const isV = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 1

export function toSavedScan(r: unknown): SavedScan | null {
  if (!isObj(r) || !isStr(r.id) || typeof r.name !== 'string' || !r.name.trim() || !isV(r.criteria_v) || !isSchedule(r.schedule)
    || !isStr(r.created_at) || !isStr(r.updated_at)) return null
  return { id: r.id, name: r.name, def: r.def, criteriaV: r.criteria_v as number, schedule: r.schedule, createdAt: r.created_at, updatedAt: r.updated_at }
}

export function toRunMeta(r: unknown): RunMeta | null {
  if (!isObj(r) || !isStr(r.id) || !isStr(r.scan_id) || !isStr(r.ran_at) || !isSchedule(r.source) || !isV(r.criteria_v)) return null
  return { id: r.id, scanId: r.scan_id, ranAt: r.ran_at, source: r.source, criteriaV: r.criteria_v as number }
}

const STATUSES = new Set(['pass', 'near', 'data', 'fail'])
/** A stored result row the screen can show in full; anything else (an older or broken shape) is left out. */
function resultRowOk(x: unknown): x is ScanRow {
  if (!isObj(x) || !isStr(x.ticker) || typeof x.status !== 'string' || !STATUSES.has(x.status) || !isObj(x.gates)) return false
  const g = x.gates
  if (!isNum(g.pass) || !isNum(g.total) || !isStrs(g.passed) || !isStrs(g.failed) || !isStrs(g.noData)) return false
  if (x.score !== null && !(isObj(x.score) && isNum(x.score.pass) && isNum(x.score.total) && isStrs(x.score.noData))) return false
  if (!(x.marginMid === null || isNum(x.marginMid)) || !(x.dataAsOf === null || isStr(x.dataAsOf))) return false
  return x.delta === undefined || deltaOk(x.delta)
}

/** The change since the run before, as withDelta stores it: a shape the screen cannot read drops the whole row. */
function deltaOk(d: unknown): boolean {
  if (!isObj(d) || !isNum(d.gates) || !(d.score === null || isNum(d.score)) || !(d.marginMid === null || isNum(d.marginMid))) return false
  if (d.statusFrom !== undefined && !(typeof d.statusFrom === 'string' && STATUSES.has(d.statusFrom))) return false
  return Array.isArray(d.crossed) && d.crossed.every(c => isObj(c) && isStr(c.id) && (c.to === 'pass' || c.to === 'fail'))
}

/** The universe of a stored definition, read only as far as the list needs; null for a shape it does not know. */
export function universeOf(def: unknown): Universe | null {
  if (!isObj(def) || !isObj(def.universe)) return null
  const u = def.universe
  if (u.kind === 'tickers' && isStrs(u.tickers) && u.tickers.length) return { kind: 'tickers', tickers: u.tickers }
  if (u.kind === 'sector' && isStr(u.sector)) return { kind: 'sector', sector: u.sector }
  if (u.kind === 'lt_universe') return { kind: 'lt_universe' }
  return null
}

/** Newest first. A run whose rules version differs from the run before it is marked (the function then stores no
 * delta: withDelta's rulesChanged), so the screen can say why its rows show no change. */
export function runsView(runs: RunMeta[]): RunView[] {
  const sorted = [...runs].sort((a, b) => b.ranAt.localeCompare(a.ranAt) || b.id.localeCompare(a.id))
  return sorted.map((r, i) => {
    const prev = sorted[i + 1]
    return { ...r, rulesChanged: !!prev && prev.criteriaV !== r.criteriaV, first: !prev }
  })
}

/** The tables are not in this database yet (42P01, PGRST205, or a message naming them): the screen says so instead
 * of showing an error. Other errors (permissions, network) are not "missing". */
export function scansMissing(e: DbError | null | undefined): LtMsg | null {
  if (!e) return null
  const msg = e.message ?? ''
  const named = /\blt_(saved_scans|scan_runs)\b/.test(msg)
  const hit = e.code === '42P01' || e.code === 'PGRST205' || (named && /does not exist|could not find the table|schema cache/i.test(msg))
  return hit ? { key: SAVED_SCANS_MISSING_KEY, vars: { file: SAVED_SCANS_MIGRATION } } : null
}

export interface Loaded<T> { missing: LtMsg | null; error: string | null; value: T }
async function read<T>(q: PromiseLike<{ data: unknown; error: DbError | null }>, map: (data: unknown) => T, empty: T): Promise<Loaded<T>> {
  try {
    const { data, error } = await q
    if (error) { const miss = scansMissing(error); return { missing: miss, error: miss ? null : (error.message ?? 'Error'), value: empty } }
    return { missing: null, error: null, value: map(data) }
  } catch (e) { return { missing: null, error: (e as Error).message, value: empty } }
}
const rowsOf = <T>(data: unknown, f: (r: unknown) => T | null) => (Array.isArray(data) ? data.map(f).filter((x): x is T => x !== null) : [])

/** The user's scans (RLS: own rows), newest first. */
export async function loadSavedScans(db: ScanDb | null, today: string, kv?: KV | null): Promise<{ scans: SavedScan[]; missing: LtMsg | null; error: string | null }> {
  if (!db) return { scans: demoScans(today, kv), missing: null, error: null }
  const r = await read(db.from('lt_saved_scans').select('id, name, def, criteria_v, schedule, created_at, updated_at')
    .order('created_at', { ascending: false }).limit(SAVED_SCANS_MAX) as unknown as PromiseLike<{ data: unknown; error: DbError | null }>,
  d => rowsOf(d, toSavedScan), [] as SavedScan[])
  return { scans: r.value, missing: r.missing, error: r.error }
}

/** A scan's runs without their results (up to 52 rows of up to 256 KB each): the list needs only when and on which rules. */
export async function loadScanRuns(db: ScanDb | null, scanId: string, today: string): Promise<{ runs: RunMeta[]; missing: LtMsg | null; error: string | null }> {
  if (!db) return { runs: demoRuns(scanId, today), missing: null, error: null }
  const r = await read(db.from('lt_scan_runs').select('id, scan_id, ran_at, source, criteria_v').eq('scan_id', scanId)
    .order('ran_at', { ascending: false }).limit(SCAN_RUNS_KEEP) as unknown as PromiseLike<{ data: unknown; error: DbError | null }>,
  d => rowsOf(d, toRunMeta), [] as RunMeta[])
  return { runs: r.value, missing: r.missing, error: r.error }
}

/** One run's stored rows. Rows of an unexpected shape are left out and counted. */
export async function loadRunResults(db: ScanDb | null, scanId: string, runId: string, today: string): Promise<{ rows: ScanRow[]; dropped: number; missing: LtMsg | null; error: string | null }> {
  const split = (results: unknown) => {
    const all = Array.isArray(results) ? results : []
    const rows = all.filter(resultRowOk)
    return { rows, dropped: all.length - rows.length }
  }
  if (!db) return { ...split(demoRunResults(scanId, runId, today)), missing: null, error: null }
  const r = await read(db.from('lt_scan_runs').select('results').eq('scan_id', scanId).eq('id', runId).maybeSingle() as unknown as PromiseLike<{ data: unknown; error: DbError | null }>,
    d => split(isObj(d) ? d.results : null), { rows: [] as ScanRow[], dropped: 0 })
  return { ...r.value, missing: r.missing, error: r.error }
}

/** Delete a scan (its runs go with it: on delete cascade). RLS keeps it to the user's own rows. */
export async function deleteSavedScan(db: ScanDb | null, id: string, today: string, kv?: KV | null): Promise<void> {
  if (!db) { saveDemo(demoScans(today, kv).filter(s => s.id !== id), kv); return }
  const { error } = await (db.from('lt_saved_scans').delete().eq('id', id) as unknown as PromiseLike<{ error: DbError | null }>)
  if (error) { const miss = scansMissing(error); throw Object.assign(new Error(miss?.key ?? error.message ?? 'Error'), { vars: miss?.vars }) }
}

// ---- Demo mode: two fictional scans in this browser; their runs are computed, not stored ----

const DEMO_WEEKLY = 'demo-scan-companies'
const DEMO_SECTOR = 'demo-scan-it'
const DEMO_DEFS: Record<string, ScanDef> = {
  [DEMO_WEEKLY]: { universe: { kind: 'tickers', tickers: ['ORBITL', 'CEDARH', 'NORTHW', 'HARBRL'] }, sortBy: 'gates_then_score' },
  [DEMO_SECTOR]: { universe: { kind: 'sector', sector: 'Information Technology' }, sortBy: 'margin_mid' },
}
const local = (): KV | null => { try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null } }

function seedScans(today: string): SavedScan[] {
  const at = `${demoDay(today)}T08:00:00.000Z`
  return [
    { id: DEMO_WEEKLY, name: 'Demo companies', def: DEMO_DEFS[DEMO_WEEKLY], criteriaV: 2, schedule: 'weekly', createdAt: at, updatedAt: at },
    { id: DEMO_SECTOR, name: 'Information Technology', def: DEMO_DEFS[DEMO_SECTOR], criteriaV: 2, schedule: 'manual', createdAt: `${demoDay(today)}T07:00:00.000Z`, updatedAt: at },
  ]
}
/** The demo scans in this browser (seeded on first read). */
export function demoScans(today: string, kv: KV | null = local()): SavedScan[] {
  try {
    const raw = kv?.getItem(DEMO_SCANS_KEY)
    if (raw) { const v = JSON.parse(raw); if (Array.isArray(v)) return v.map(toSavedScan).filter((s): s is SavedScan => !!s) }
  } catch { /* unreadable: seed again */ }
  const seed = seedScans(today)
  saveDemo(seed, kv)
  return seed
}
function saveDemo(scans: SavedScan[], kv: KV | null = local()) {
  try { kv?.setItem(DEMO_SCANS_KEY, JSON.stringify(scans.map(s => ({ id: s.id, name: s.name, def: s.def, criteria_v: s.criteriaV, schedule: s.schedule, created_at: s.createdAt, updated_at: s.updatedAt })))) } catch { /* ignore */ }
}

const dayMinus = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10) }
/** The demo history: three weekly runs of the demo companies. The oldest ran on an earlier rules version (so the next
 * one shows "rules updated", no change); a week before the newest, the analysts' long-term growth estimate for
 * CEDARH was higher (its value gate passed), and the newest run shows the cut. Fictional, like all demo data. */
function demoHistory(scanId: string, today: string): { meta: RunMeta; rows: ScanRow[] }[] {
  const def = DEMO_DEFS[scanId]
  if (!def) return []
  const ms = Object.values(demoMetrics(today)), inputs = demoInputs(today), ctx = { today }
  const run = (inp: Record<string, LtInputs | null | undefined>) => runScan(def, ms, LT_CRITERIA_V2, inp, ctx).rows
  const day = demoDay(today)
  const meta = (i: number, ago: number, v: number, source: RunMeta['source']): RunMeta => ({ id: `${scanId}-run-${i}`, scanId, ranAt: `${dayMinus(day, ago)}T08:00:00.000Z`, source, criteriaV: v })
  if (scanId === DEMO_SECTOR) return [{ meta: meta(1, 0, 2, 'manual'), rows: withDelta(run(inputs), 2, null).rows }]
  const ced = inputs.CEDARH
  const before = { ...inputs, CEDARH: ced && ced.ltgPct != null ? { ...ced, ltgPct: ced.ltgPct * 1.4 } : ced }
  const r1 = withDelta(run(before), 1, null).rows
  const r2 = withDelta(run(before), 2, { criteria_v: 1, results: r1 }).rows
  const r3 = withDelta(run(inputs), 2, { criteria_v: 2, results: r2 }).rows
  return [{ meta: meta(1, 14, 1, 'weekly'), rows: r1 }, { meta: meta(2, 7, 2, 'weekly'), rows: r2 }, { meta: meta(3, 0, 2, 'weekly'), rows: r3 }]
}
export const demoRuns = (scanId: string, today: string): RunMeta[] => demoHistory(scanId, today).map(h => h.meta)
export const demoRunResults = (scanId: string, runId: string, today: string): ScanRow[] => demoHistory(scanId, today).find(h => h.meta.id === runId)?.rows ?? []
