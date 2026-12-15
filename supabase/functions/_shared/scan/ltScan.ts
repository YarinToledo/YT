// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Saved fundamental scans (saved-scan-and-dcf-spec part 2): a scan definition picks stocks from the long-term
 * universe, the existing rule screen (ltRules.screenAll, stats over the whole universe) checks them, and each stock
 * becomes "must X of Y · should A of B · mid margin · data as of" with the change since the previous run.
 * No rule lives here: gates are the rules in mode 'gate', the score the rules in mode 'score', the margin is
 * ltValue.courseValue's mid. A check with no data is counted apart, never as a pass or a fail; a failed gate leaves no
 * overall score. Pure (synced to Deno): imports only ./ltTypes, ./ltCriteria, ./ltRules and ./ltValue.
 * Every output is a check of the course lessons' rules, not a recommendation. */
import type { LtCriteria, LtCriteriaV1 } from './ltCriteria.ts'
import { asV2, screenAll, type LtRulesCtx } from './ltRules.ts'
import type { LtInputs, LtMetrics, ScreenRow, ScreenStatus } from './ltTypes.ts'
import { courseValue, valueOpts } from './ltValue.ts'

export type ScanUniverse = { kind: 'tickers'; tickers: string[] } | { kind: 'sector'; sector: string } | { kind: 'lt_universe' }
export interface ScanDef {
  universe: ScanUniverse
  /** Applied before the checks; not rules. A stock with no market cap is left out by capMin. */
  filters?: { capMin?: number; sector?: string[] }
  sortBy: 'gates_then_score' | 'margin_mid'
}
export interface ScanDelta {
  gates: number
  /** Null when either run has no overall score. */
  score: number | null
  marginMid: number | null
  /** The previous status, only when it changed. */
  statusFrom?: ScreenStatus
  /** Gates that moved into pass or into fail (a move to no data is not a crossing). */
  crossed: { id: string; to: 'pass' | 'fail' }[]
}
export interface ScanRow {
  ticker: string
  /** ltRules status: pass (all gates pass), near, data (a gate has no data), fail. */
  status: ScreenStatus
  gates: { pass: number; total: number; passed: string[]; failed: string[]; noData: string[] }
  /** Null when a gate fails. noData (unknown) and na (not applicable) are in neither pass nor total. */
  score: { pass: number; total: number; noData: string[]; na: string[] } | null
  marginMid: number | null
  /** The oldest day among the price, the filing and the typed inputs; null when none is known. */
  dataAsOf: string | null
  delta?: ScanDelta
}
export interface ScanResult { rows: ScanRow[]; missing: string[]; truncated: number }

/** At most this many rows a run, after sorting. */
export const SCAN_ROWS_MAX = 500
/** lt_scan_runs.results is checked as octet_length(results::text) <= 262144; the rows are cut to 90% of it, measured
 * as Postgres prints jsonb (jsonbTextBytes). A row is ~370 bytes, up to ~1.3 KB with every check unknown and a delta. */
export const SCAN_BYTES_BUDGET = Math.floor(262144 * 0.9)

/** The day of a date or timestamp; null unless it is a real calendar day (2026-02-30 is not): the round trip through
 * toISOString also rejects any other format. */
const dayOf = (x: string | null | undefined): string | null => {
  const d = typeof x === 'string' ? x.slice(0, 10) : ''
  const t = Date.parse(d + 'T00:00:00Z')
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d ? d : null
}
const round2 = (x: number) => Math.round(x * 100) / 100

/** The stocks of a scan, in universe order, and the typed tickers the universe does not have. */
export function scanSelect(def: ScanDef, metrics: LtMetrics[]): { picked: LtMetrics[]; missing: string[] } {
  const u = def.universe
  let picked: LtMetrics[]
  let missing: string[] = []
  if (u.kind === 'tickers') {
    const want = [...new Set(u.tickers.map(t => t.trim().toUpperCase()).filter(Boolean))]
    const bySym = new Map(metrics.map(m => [m.s, m]))
    picked = want.flatMap(t => bySym.get(t) ?? [])
    missing = want.filter(t => !bySym.has(t))
  } else if (u.kind === 'sector') picked = metrics.filter(m => m.sector === u.sector)
  else picked = [...metrics]
  const f = def.filters
  if (f?.capMin != null) picked = picked.filter(m => m.cap != null && m.cap >= f.capMin!)
  if (f?.sector) { const ok = new Set(f.sector); picked = picked.filter(m => m.sector != null && ok.has(m.sector)) }
  return { picked, missing }
}

/** One stock's scan row from its screen row. */
export function scanRowOf(row: ScreenRow, m: LtMetrics, inputs: LtInputs | null | undefined, crit: LtCriteria | LtCriteriaV1): ScanRow {
  const gateRules = row.rules.filter(r => r.mode === 'gate')
  const ids = (st: (s: string) => boolean, rs = gateRules) => rs.filter(r => st(r.st)).map(r => r.id)
  const passed = ids(s => s === 'pass'), failed = ids(s => s === 'fail'), gateNoData = ids(s => s === 'unknown' || s === 'na')
  const scoreRules = row.rules.filter(r => r.mode === 'score')
  const sPass = ids(s => s === 'pass', scoreRules).length, sFail = ids(s => s === 'fail', scoreRules).length
  const score = failed.length ? null
    : { pass: sPass, total: sPass + sFail, noData: ids(s => s === 'unknown', scoreRules), na: ids(s => s === 'na', scoreRules) }
  const v = courseValue({ price: m.price, eps: m.eps, inputs }, valueOpts(asV2(crit)))
  const marginMid = v.ok && Number.isFinite(v.value.marginPct.mid) ? round2(v.value.marginPct.mid) : null
  const days = [dayOf(m.day), dayOf(m.filed), inputs ? dayOf(inputs.asOf) : null].filter((d): d is string => d != null).sort()
  return {
    ticker: row.s, status: row.status,
    gates: { pass: passed.length, total: gateRules.length, passed, failed, noData: gateNoData },
    score, marginMid, dataAsOf: days[0] ?? null,
  }
}

const allGates = (r: ScanRow) => r.gates.failed.length === 0 && r.gates.noData.length === 0
const byMargin = (a: ScanRow, b: ScanRow) => (b.marginMid ?? -Infinity) - (a.marginMid ?? -Infinity) || 0
const byTicker = (a: ScanRow, b: ScanRow) => (a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0)

/** gates_then_score: all gates pass first, then the score, then the mid margin; margin_mid: the margin only. A missing
 * margin sorts last; ties by ticker. Returns a new list. */
export function sortScan(rows: ScanRow[], sortBy: ScanDef['sortBy']): ScanRow[] {
  const cmp = sortBy === 'margin_mid'
    ? (a: ScanRow, b: ScanRow) => byMargin(a, b) || byTicker(a, b)
    : (a: ScanRow, b: ScanRow) => Number(allGates(b)) - Number(allGates(a)) || (b.score?.pass ?? -1) - (a.score?.pass ?? -1) || byMargin(a, b) || byTicker(a, b)
  return [...rows].sort(cmp)
}

/** Run a scan: the screen over the whole universe (sector stats need all of it), then the scan's stocks, sorted and
 * capped at SCAN_ROWS_MAX. The bytes are capped where the rows are stored: fitScanResults after withDelta. */
export function runScan(def: ScanDef, metrics: LtMetrics[], crit: LtCriteria | LtCriteriaV1, inputs: Record<string, LtInputs | null | undefined>, ctx: LtRulesCtx): ScanResult {
  const { picked, missing } = scanSelect(def, metrics)
  const want = new Set(picked.map(m => m.s))
  const bySym = new Map(picked.map(m => [m.s, m]))
  const screened = screenAll(metrics, crit, inputs, ctx).filter(r => want.has(r.s))
  const rows = sortScan(screened.map(r => scanRowOf(r, bySym.get(r.s)!, inputs[r.s] ?? null, crit)), def.sortBy)
  return { rows: rows.slice(0, SCAN_ROWS_MAX), missing, truncated: Math.max(0, rows.length - SCAN_ROWS_MAX) }
}

const utf8 = new TextEncoder()
/** Bytes of value::jsonb::text: JSON.stringify plus the space Postgres prints after every , and : outside strings. */
export function jsonbTextBytes(value: unknown): number {
  const s = JSON.stringify(value)
  let extra = 0, inStr = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false }
    else if (ch === '"') inStr = true
    else if (ch === ',' || ch === ':') extra++
  }
  return utf8.encode(s).length + extra
}

/** The longest prefix of sorted rows within maxBytes as stored (the best rows are kept), and how many were cut.
 * Call it on the rows as they are inserted, after withDelta. */
export function fitScanResults(rows: ScanRow[], maxBytes = SCAN_BYTES_BUDGET): { rows: ScanRow[]; dropped: number } {
  let total = 2, n = 0
  for (const r of rows) {
    const add = jsonbTextBytes(r) + (n ? 2 : 0)
    if (total + add > maxBytes) break
    total += add
    n++
  }
  return { rows: rows.slice(0, n), dropped: rows.length - n }
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const isStrs = (x: unknown): x is string[] => Array.isArray(x) && x.every(v => typeof v === 'string')
/** A stored row withDelta can read; anything else (an older or broken shape) is skipped. */
function prevRowOk(x: unknown): x is ScanRow {
  if (!isObj(x) || typeof x.status !== 'string' || !isObj(x.gates)) return false
  const g = x.gates
  if (!isNum(g.pass) || !isStrs(g.passed) || !isStrs(g.failed)) return false
  if (x.score !== null && !(isObj(x.score) && isNum(x.score.pass))) return false
  return x.marginMid === null || isNum(x.marginMid)
}

/** Changes against the previous run, only when it ran on the same rules version (lt_criteria.version, not the format
 * field crit.v); otherwise rulesChanged and no delta. A stock not in the previous run, or whose stored row has an
 * unexpected shape, has no delta; a previous run of an unexpected shape counts as none. */
export function withDelta(rows: ScanRow[], criteriaV: number, prev: { criteria_v: number; results: ScanRow[] } | null): { rows: ScanRow[]; rulesChanged: boolean } {
  if (!isObj(prev) || !Number.isInteger(prev.criteria_v) || !Array.isArray(prev.results)) return { rows: rows.map(({ delta: _, ...r }) => r), rulesChanged: false }
  if (prev.criteria_v !== criteriaV) return { rows: rows.map(({ delta: _, ...r }) => r), rulesChanged: true }
  const before = new Map((prev.results as unknown[]).filter(prevRowOk).map(r => [r.ticker, r]))
  return {
    rulesChanged: false,
    rows: rows.map(({ delta: _, ...r }) => {
      const p = before.get(r.ticker)
      if (!p) return r
      const crossed = [
        ...r.gates.passed.filter(id => !p.gates.passed.includes(id)).map(id => ({ id, to: 'pass' as const })),
        ...r.gates.failed.filter(id => !p.gates.failed.includes(id)).map(id => ({ id, to: 'fail' as const })),
      ]
      const delta: ScanDelta = {
        gates: r.gates.pass - p.gates.pass,
        score: r.score && p.score ? r.score.pass - p.score.pass : null,
        marginMid: r.marginMid != null && p.marginMid != null ? round2(r.marginMid - p.marginMid) : null,
        ...(p.status !== r.status ? { statusFrom: p.status } : {}),
        crossed,
      }
      return { ...r, delta }
    }),
  }
}

/** The rows a scheduled scan's Telegram message is about: a status change only. */
export const statusChanges = (rows: ScanRow[]): ScanRow[] => rows.filter(r => r.delta?.statusFrom != null)
