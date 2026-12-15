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

/** lt_scan_runs.results is capped at 256 KiB; a row is ~200–300 bytes. */
export const SCAN_ROWS_MAX = 500

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const dayOf = (x: string | null | undefined): string | null => {
  const d = typeof x === 'string' ? x.slice(0, 10) : ''
  return DAY_RE.test(d) && Number.isFinite(Date.parse(d + 'T00:00:00Z')) ? d : null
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
 * capped at SCAN_ROWS_MAX. */
export function runScan(def: ScanDef, metrics: LtMetrics[], crit: LtCriteria | LtCriteriaV1, inputs: Record<string, LtInputs | null | undefined>, ctx: LtRulesCtx): ScanResult {
  const { picked, missing } = scanSelect(def, metrics)
  const want = new Set(picked.map(m => m.s))
  const bySym = new Map(picked.map(m => [m.s, m]))
  const screened = screenAll(metrics, crit, inputs, ctx).filter(r => want.has(r.s))
  const rows = sortScan(screened.map(r => scanRowOf(r, bySym.get(r.s)!, inputs[r.s] ?? null, crit)), def.sortBy)
  return { rows: rows.slice(0, SCAN_ROWS_MAX), missing, truncated: Math.max(0, rows.length - SCAN_ROWS_MAX) }
}

/** Changes against the previous run, only when it ran on the same rules version; otherwise rulesChanged and no delta.
 * A stock not in the previous run has no delta. */
export function withDelta(rows: ScanRow[], criteriaV: number, prev: { criteria_v: number; results: ScanRow[] } | null): { rows: ScanRow[]; rulesChanged: boolean } {
  if (!prev) return { rows: rows.map(({ delta: _, ...r }) => r), rulesChanged: false }
  if (prev.criteria_v !== criteriaV) return { rows: rows.map(({ delta: _, ...r }) => r), rulesChanged: true }
  const before = new Map(prev.results.map(r => [r.ticker, r]))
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
