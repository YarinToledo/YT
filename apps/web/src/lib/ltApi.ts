/** Data access for the long-term planner page (/long-term).
 * Reads the lt_* tables of migration 20261202000000_long_term.sql: shared market data (lt_jobs, lt_metrics,
 * lt_companies, lt_prices, lt_reference; read-only) and the user's lt_inputs and lt_criteria (RLS user_id = auth.uid(),
 * so no user filters). Holdings come from the store's trades (allocation.longTermHoldings, LONG_TERM horizon) and
 * prices from lt_prices, then fetchQuotes, the way the existing portfolio builder prices them.
 * The mappers are pure and tested in Node. Loaders degrade to empty data plus ltMissing() when the migration has not
 * been applied. Demo mode reads ltDemo (fictional, no network, no AI) and keeps typed inputs in this browser.
 * Lib code returns English keys and codes, never finished text. Everything here feeds rule checks from the lessons,
 * not recommendations. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { isDemo, supabase } from './data'
import { fetchMarketData, fetchQuotes, type MarketData } from './market'
import { factsChunks, parseFactsReply } from './factsBatch'
import { loadDailyScan } from './tws'
import {
  inputEstimates, isLtInputs, LT_CHECKLIST_TEXT_MAX, LT_ESTIMATES_MAX,
  type Est, type LtChecklist, type LtInputs, type LtMetrics, type LtSectorMed, type ScreenRow,
} from './ltTypes'
import { barCloses, toCloses, type Closes } from './ltTrack'
import type { LtCriteria } from './ltCriteria'
import { courseValue, valueOpts, type ValueOutcome } from './ltValue'
import { toLifeCycle } from './ltLifeCycle'
import { toIndustry } from './ltIndustry'
import { toSustain } from './ltSustainable'
import { orderRows, screenOne, sectorStats, valueCtx, type LtRulesCtx, type SectorStats } from './ltRules'
import type { Trade } from './types'
import { calendarKnown, prevSessionDay, sessionsBetween } from './marketClock'
import { companyKey, isSymbol, toAppSymbol } from './shareClass'
import { demoCloses, demoDay, demoInputs, demoJobs, demoMetrics, DEMO_ETF_PRICES } from './ltDemo'

export const LT_MIGRATION = '20261202000000_long_term.sql'
/** pg_cron and pg_net schedules of the long-term function (design-longSpec §2.2). */
export const LT_CRON_MIGRATION = '20261203010000_long_term_cron.sql'
export const LT_MISSING_KEY = 'The long-term tables are missing. Run the migration {file} in Supabase.'
/** Browser cache of lt_metrics, valid while lt_jobs.metrics.ran_at is unchanged (spec §5 "Refresh"). */
export const LT_METRICS_CACHE_KEY = 'tradepilot-lt-metrics'
/** Demo mode: calculator inputs typed in this browser. */
export const LT_DEMO_INPUTS_KEY = 'tradepilot-lt-demo-inputs'
/** PostgREST returns at most 1,000 rows per request (spec §7). */
export const PAGE = 1000

/** An English message key plus its variables (rendered with t(key, vars)). */
export interface LtMsg { key: string; vars?: Record<string, string | number> }
export interface DbError { code?: string; message?: string }

/** "relation does not exist" (42P01) or "table not in the schema cache" (PGRST205): the migration has not been applied.
 * An lt_* column the app reads that is missing (42703, PGRST204) means an older copy of it. Returns the message that
 * names the migration file, else null. */
export function ltMissing(e: DbError | null | undefined): LtMsg | null {
  if (!e) return null
  const msg = e.message ?? ''
  const lt = /\blt_[a-z_]+/.test(msg)
  const hit = e.code === '42P01' || e.code === 'PGRST205' || ((e.code === '42703' || e.code === 'PGRST204') && lt) ||
    (lt && /does not exist|could not find the (table|column)|schema cache/i.test(msg))
  return hit ? { key: LT_MISSING_KEY, vars: { file: LT_MIGRATION } } : null
}

/** Calendar days added to a 'YYYY-MM-DD' day. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
/** PostgREST numeric columns arrive as strings. */
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

// ---------------------------------------------------------------------------
// Mappers
// ---------------------------------------------------------------------------

const METRIC_NUMS = ['price', 'cap', 'rev', 'ni', 'eps', 'ocf', 'fcf', 'gm', 'om', 'nm', 'ocfm', 'revY', 'revQ', 'epsY', 'fcfY', 'pe', 'ps',
  'cashDebt', 'debtCap', 'curRatio', 'quick', 'ocfNi', 'roe', 'roa', 'gmTrend', 'liabChg', 'buyback', 'profYears'] as const

/** lt_metrics row {symbol, sector, m, updated_at} → LtMetrics, or null when `m` is not a version-1 metrics object.
 * Numbers are coerced (null when not finite); the row's sector column fills a missing m.sector. */
export function toMetrics(r: Record<string, unknown>): LtMetrics | null {
  const m = r.m
  if (!isObj(m) || m.v !== 1) return null
  const s = str(m.s) ?? str(r.symbol)
  if (!s || !isSymbol(s)) return null
  const out = { ...m, v: 1, s } as unknown as LtMetrics & Record<string, unknown>
  for (const k of METRIC_NUMS) out[k] = num(m[k])
  out.name = str(m.name) ?? s
  out.sector = str(m.sector) ?? str(r.sector)
  out.sectorSrc = m.sectorSrc === 'sic' || m.sectorSrc === 'user' ? m.sectorSrc : 'gics'
  out.fin = m.fin === true
  out.cur = str(m.cur) ?? 'USD'
  out.day = typeof m.day === 'string' && DAY_RE.test(m.day) ? m.day : null
  out.basis = m.basis === 'fy' ? 'fy' : 'ttm'
  out.end = str(m.end)
  out.filed = str(m.filed)
  out.flags = Array.isArray(m.flags) ? m.flags.filter((f): f is string => typeof f === 'string') : []
  const lc = toLifeCycle(m.lc)
  if (lc) out.lc = lc
  else delete out.lc
  const ind = toIndustry(m.ind)
  if (ind) out.ind = ind
  else delete out.ind
  const gs = toSustain(m.gs)
  if (gs) out.gs = gs
  else delete out.gs
  return out
}

/** Metrics keyed by company (share classes merged), for lookups with metricsFor(). */
export function metricsMap(rows: LtMetrics[]): Record<string, LtMetrics> {
  const out: Record<string, LtMetrics> = {}
  for (const m of rows) out[companyKey(m.s)] = m
  return out
}
export const metricsFor = (map: Record<string, LtMetrics>, s: string): LtMetrics | undefined => map[companyKey(s)]

export interface LtJob { job: string; ranAt: string; ok: boolean; detail: Record<string, unknown> }
export function toJob(r: Record<string, unknown>): LtJob | null {
  const job = str(r.job), ranAt = str(r.ran_at)
  if (!job || !ranAt || !Number.isFinite(Date.parse(ranAt))) return null
  return { job, ranAt, ok: r.ok !== false, detail: isObj(r.detail) ? r.detail : {} }
}
export const jobAt = (jobs: LtJob[], job: string): string | null => jobs.find(j => j.job === job)?.ranAt ?? null

export interface LtInputsRow { id: string; symbol: string; data: LtInputs; source: 'manual' | 'ai'; asOf: string; createdAt: string }
/** Identity of a saved inputs version: the same across reloads, which re-map the rows into new objects ('' when none). */
export const inputsVersion = (row: LtInputsRow | null | undefined): string => (row ? `${row.id}@${row.createdAt}` : '')
/** lt_inputs row → LtInputsRow; null when the stored data fails isLtInputs (shape and ranges). */
export function toInputsRow(r: Record<string, unknown>): LtInputsRow | null {
  const id = str(r.id), symbol = str(r.symbol), createdAt = str(r.created_at)
  if (!id || !symbol || !isSymbol(symbol) || !createdAt || !isLtInputs(r.data)) return null
  const asOf = typeof r.as_of === 'string' && DAY_RE.test(r.as_of) ? r.as_of : r.data.asOf
  return { id, symbol, data: r.data, source: r.source_kind === 'ai' ? 'ai' : 'manual', asOf, createdAt }
}
/** Newest row per company wins (spec §2.1), keyed by companyKey. */
export function latestInputs(rows: LtInputsRow[]): Record<string, LtInputsRow> {
  const out: Record<string, LtInputsRow> = {}
  for (const r of rows) {
    const k = companyKey(r.symbol), cur = out[k]
    if (!cur || r.createdAt > cur.createdAt) out[k] = r
  }
  return out
}
export const inputsFor = (map: Record<string, LtInputsRow>, s: string): LtInputsRow | undefined => map[companyKey(s)]

export interface CriteriaRow { version: number; config: unknown; note: string | null; createdAt: string }
export function toCriteriaRow(r: Record<string, unknown>): CriteriaRow | null {
  const version = num(r.version)
  if (version == null || !Number.isInteger(version) || version < 1) return null
  return { version, config: r.config, note: str(r.note), createdAt: str(r.created_at) ?? '' }
}

/** lt_prices rows (close may be a numeric string) → {symbol, day, close}; invalid rows are dropped. */
export function toPriceRows(rows: Record<string, unknown>[]): { symbol: string; day: string; close: number }[] {
  const out: { symbol: string; day: string; close: number }[] = []
  for (const r of rows) {
    const symbol = str(r.symbol), day = str(r.day), close = num(r.close)
    if (symbol && day && DAY_RE.test(day.slice(0, 10)) && close != null && close > 0) out.push({ symbol, day: day.slice(0, 10), close })
  }
  return out
}

/** Latest close per symbol. */
export function lastCloses(closes: Closes): Record<string, { close: number; day: string }> {
  const out: Record<string, { close: number; day: string }> = {}
  for (const [s, m] of Object.entries(closes)) {
    let day: string | null = null
    for (const d of Object.keys(m)) if (!day || d > day) day = d
    if (day) out[s] = { close: m[day], day }
  }
  return out
}
/** Symbols without a close on or after `lastSession` (they fall back to a quote). */
export const staleSymbols = (symbols: string[], last: Record<string, { day: string }>, lastSession: string) =>
  symbols.filter(s => !last[s] || last[s].day < lastSession)

/** Merge closes; earlier sources win per day (lt_prices before daily_scan). */
export function mergeCloses(...sets: Closes[]): Closes {
  const out: Closes = {}
  for (const set of sets) for (const [s, m] of Object.entries(set)) {
    const o = (out[s] ??= {})
    for (const [d, c] of Object.entries(m)) if (!(d in o)) o[d] = c
  }
  return out
}

// ---------------------------------------------------------------------------
// Freshness (spec §5 FreshnessBar): amber at 3–10 sessions old, red beyond; "Building data" below 80% facts.
// ---------------------------------------------------------------------------

export type Tone = 'ok' | 'amber' | 'red' | 'none'
export interface Freshness {
  universe: number | null
  facts: number | null
  /** facts ÷ universe, percent units. */
  factsPct: number | null
  building: boolean
  priceDay: string | null
  /** Sessions after priceDay up to today. */
  priceAge: number | null
  priceTone: Tone
  metricsAt: string | null
  universeAt: string | null
  nportAsOf: string | null
  /** The NYSE calendar covers today's year (else weekdays only, A). */
  covered: boolean
  failed: string[]
}
export const BUILDING_BELOW_PCT = 80
export const AMBER_FROM_SESSIONS = 3
export const RED_AFTER_SESSIONS = 10

export function priceTone(age: number | null): Tone {
  if (age == null) return 'none'
  return age > RED_AFTER_SESSIONS ? 'red' : age >= AMBER_FROM_SESSIONS ? 'amber' : 'ok'
}

export function freshness(a: { universe: number | null; facts: number | null; priceDay: string | null; jobs: LtJob[]; nportAsOf: string | null; today: string }): Freshness {
  const factsPct = a.universe && a.universe > 0 && a.facts != null ? a.facts / a.universe * 100 : null
  let age: number | null = null
  if (a.priceDay && DAY_RE.test(a.priceDay)) { try { age = Math.max(0, sessionsBetween(a.priceDay, a.today)) } catch { age = null } }
  return {
    universe: a.universe, facts: a.facts, factsPct,
    building: !!a.universe && (factsPct ?? 0) < BUILDING_BELOW_PCT,
    priceDay: a.priceDay, priceAge: age, priceTone: priceTone(age),
    metricsAt: jobAt(a.jobs, 'metrics'), universeAt: jobAt(a.jobs, 'universe'), nportAsOf: a.nportAsOf,
    // A user's one-symbol refresh ("Why not?") is not a data run: its failure is shown where it was asked, not here.
    covered: calendarKnown(a.today), failed: a.jobs.filter(j => !j.ok && j.job !== 'refresh').map(j => j.job).sort(),
  }
}

// ---------------------------------------------------------------------------
// Metrics cache
// ---------------------------------------------------------------------------

export interface MetricsCache { v: 1; ranAt: string; rows: LtMetrics[] }
type KV = Pick<Storage, 'getItem' | 'setItem'>
const local = (): KV | null => { try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null } }

export function readMetricsCache(store: KV | null = local()): MetricsCache | null {
  try {
    const v = JSON.parse(store?.getItem(LT_METRICS_CACHE_KEY) ?? 'null')
    return isObj(v) && v.v === 1 && typeof v.ranAt === 'string' && Array.isArray(v.rows) ? (v as unknown as MetricsCache) : null
  } catch { return null }
}
export function writeMetricsCache(c: MetricsCache, store: KV | null = local()): void {
  try { store?.setItem(LT_METRICS_CACHE_KEY, JSON.stringify(c)) } catch { /* quota or private mode: load again next time */ }
}
/** Drop the cached copy (after a refresh changed one company's metrics without a new metrics.ran_at). */
export function clearMetricsCache(store: Pick<Storage, 'removeItem'> | null = local() as Storage | null): void {
  try { store?.removeItem(LT_METRICS_CACHE_KEY) } catch { /* ignore */ }
}
/** The cached copy is used only while lt_jobs.metrics.ran_at is unchanged. */
export const cacheUsable = (c: MetricsCache | null, ranAt: string | null): c is MetricsCache => !!c && !!ranAt && c.ranAt === ranAt

// ---------------------------------------------------------------------------
// Calculator input form ↔ LtInputs
// ---------------------------------------------------------------------------

export interface EstForm { label: string; periodEnd: string; low: string; avg: string; high: string; analysts: string; basis: Est['basis'] }
export const URL_KEYS = ['growth', 'wacc', 'estimates', 'other'] as const
export type UrlKey = typeof URL_KEYS[number]
/** Estimate rows in the form: FY1 … FY6 (LT_ESTIMATES_MAX); invest3-merged §7 item 5 asks for at least five. */
export const EST_ROWS = LT_ESTIMATES_MAX
/** Medians copied from the stock's own Seeking Alpha pages (invest3-merged §2.6): P/E TTM and FWD, PEG FWD, LTG %, net margin %. */
export const SM_KEYS = ['peFwd', 'peTtm', 'pegFwd', 'ltgPct', 'nmPct'] as const
export type SmKey = typeof SM_KEYS[number]
export type SectorMedForm = Record<SmKey, string> & { asOf: string }
/** '' = not checked yet; a yes/no answer is saved as true/false. */
export type TriForm = '' | 'yes' | 'no'
export interface ChecklistForm {
  thesis: string
  risks: string
  articlesBull: string
  articlesBear: string
  countryRisk: TriForm
  cyclical: TriForm
  chartViewed: boolean
}
export interface InputsForm {
  asOf: string
  ttmEpsAdj: string
  ltgPct: string
  waccPct: string
  multiple: string
  sector: string
  /** EST_ROWS rows in fiscal order; empty rows are left out. */
  est: EstForm[]
  sectorMed: SectorMedForm
  checklist: ChecklistForm
  urls: Record<UrlKey, string>
  /** Source links of other fields (an AI preview names one per figure), kept as they are. */
  moreUrls: Record<string, string>
}

const numText = (n: number | undefined) => (n == null ? '' : String(n))
const estForm = (e: Est | undefined, label: string, periodEnd: string): EstForm => e
  ? { label: e.label, periodEnd: e.periodEnd, low: String(e.low), avg: String(e.avg), high: String(e.high), analysts: String(e.analysts), basis: e.basis }
  : { label, periodEnd, low: '', avg: '', high: '', analysts: '', basis: 'adjusted' }
const tri = (b: boolean | undefined): TriForm => (b == null ? '' : b ? 'yes' : 'no')

/** First Dec 31 at least 90 days after `today` (A: the default FY1 end; most fiscal years end in December). */
export const defaultFy1End = (today: string): string => `${addDays(today, 90).slice(0, 4)}-12-31`

/** The last day of a 'YYYY-MM' month (the form picks the month a fiscal year ends in); '' when it is not a month. */
export function monthEnd(month: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return ''
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

/** Saved inputs (or none) → form strings. Estimate rows default to the next year ends (defaultFy1End). */
export function inputsToForm(d: LtInputs | null | undefined, today: string): InputsForm {
  const y = Number(defaultFy1End(today).slice(0, 4))
  const ests = d ? inputEstimates(d) : []
  const sm = d?.sectorMed, cl = d?.checklist
  const moreUrls: Record<string, string> = {}
  for (const [k, u] of Object.entries(d?.urls ?? {})) if (!(URL_KEYS as readonly string[]).includes(k)) moreUrls[k] = u
  return {
    asOf: today,
    ttmEpsAdj: numText(d?.ttmEpsAdj), ltgPct: numText(d?.ltgPct), waccPct: numText(d?.waccPct), multiple: numText(d?.multiple), sector: d?.sector ?? '',
    est: Array.from({ length: EST_ROWS }, (_, i) => estForm(ests[i], `FY${i + 1}`, `${y + i}-12-31`)),
    sectorMed: { asOf: sm?.asOf ?? today, peFwd: numText(sm?.peFwd), peTtm: numText(sm?.peTtm), pegFwd: numText(sm?.pegFwd), ltgPct: numText(sm?.ltgPct), nmPct: numText(sm?.nmPct) },
    checklist: {
      thesis: cl?.thesis ?? '', risks: cl?.risks ?? '', articlesBull: numText(cl?.articlesBull), articlesBear: numText(cl?.articlesBear),
      countryRisk: tri(cl?.countryRisk), cyclical: tri(cl?.cyclical), chartViewed: cl?.chartViewed === true,
    },
    urls: { growth: d?.urls.growth ?? '', wacc: d?.urls.wacc ?? '', estimates: d?.urls.estimates ?? '', other: d?.urls.other ?? '' },
    moreUrls,
  }
}

/** '1,234.5' and '12,5' both read as numbers; '' is undefined; anything else is NaN. */
export function parseNum(s: string): number | undefined {
  const t = s.trim().replace(/\s/g, '')
  if (!t) return undefined
  const n = Number(t.includes(',') && t.includes('.') ? t.replace(/,/g, '') : t.replace(',', '.'))
  return Number.isFinite(n) ? n : NaN
}

export type FormResult = { ok: true; data: LtInputs } | { ok: false; error: LtMsg; field: string }

/** The filled estimate rows are an estimate year each: is a row empty? */
export const estRowEmpty = (e: EstForm) => !e.low.trim() && !e.avg.trim() && !e.high.trim() && !e.analysts.trim()

/** Validate the form into LtInputs (ranges as isLtInputs: growth −99…1000%, WACC above 0 up to 50%, multiple up to 1000,
 * https links only). Empty fields are left out; an estimate year is either empty or complete. The filled years are saved
 * in fiscal order: fy1 and fy2 are the first two (the course calculator reads them), and `estimates` holds them all when
 * there are more than two. SA medians are saved when one is filled; the checklist when anything in it is. */
export function formToInputs(f: InputsForm): FormResult {
  const bad = (field: string, key: string, vars?: LtMsg['vars']): FormResult => ({ ok: false, field, error: { key, vars } })
  if (!DAY_RE.test(f.asOf)) return bad('asOf', 'Enter the date the figures were taken.')
  const data: LtInputs = { asOf: f.asOf, urls: {} }
  const eps = parseNum(f.ttmEpsAdj), g = parseNum(f.ltgPct), w = parseNum(f.waccPct), mult = parseNum(f.multiple)
  if (eps !== undefined) { if (Number.isNaN(eps) || Math.abs(eps) >= 1e6) return bad('ttmEpsAdj', 'Enter EPS as a number.'); data.ttmEpsAdj = eps }
  if (g !== undefined) { if (Number.isNaN(g) || g <= -100 || g > 1000) return bad('ltgPct', 'Growth must be between −99% and 1000%.'); data.ltgPct = g }
  if (w !== undefined) { if (Number.isNaN(w) || w <= 0 || w > 50) return bad('waccPct', 'WACC must be above 0% and at most 50%.'); data.waccPct = w }
  if (mult !== undefined) { if (Number.isNaN(mult) || mult <= 0 || mult > 1000) return bad('multiple', 'The P/E multiple must be above 0 and at most 1000.'); data.multiple = mult }
  const sector = f.sector.trim()
  if (sector) { if (sector.length > 80) return bad('sector', 'Keep the sector under 80 characters.'); data.sector = sector }

  const years: { e: Est; field: string }[] = []
  for (const [i, e] of f.est.slice(0, EST_ROWS).entries()) {
    if (estRowEmpty(e)) continue
    const low = parseNum(e.low), avg = parseNum(e.avg), high = parseNum(e.high), n = parseNum(e.analysts)
    const year = `FY${i + 1}`, field = `fy${i + 1}`
    if (low === undefined || avg === undefined || high === undefined || [low, avg, high].some(Number.isNaN) || !(low <= avg && avg <= high))
      return bad(field, 'Fill low, average and high for {y}, with low ≤ average ≤ high.', { y: year })
    if (n === undefined || Number.isNaN(n) || !Number.isInteger(n) || n < 0 || n > 200) return bad(field, 'Enter the number of analysts for {y}.', { y: year })
    if (!DAY_RE.test(e.periodEnd)) return bad(field, 'Enter the fiscal year end for {y}.', { y: year })
    years.push({ field, e: { label: e.label.trim().slice(0, 40) || year, periodEnd: e.periodEnd, low, avg, high, analysts: n, basis: e.basis } })
  }
  years.sort((a, b) => a.e.periodEnd.localeCompare(b.e.periodEnd))
  // Default labels follow the fiscal order, not the form row; a label the user typed is kept.
  years.forEach((y, i) => { if (/^FY\d+$/.test(y.e.label)) y.e.label = `FY${i + 1}` })
  for (let i = 1; i < years.length; i++)
    if (years[i].e.periodEnd === years[i - 1].e.periodEnd) return bad(years[i].field, 'Two estimate years end on the same day ({d}).', { d: years[i].e.periodEnd })
  if (years[0]) data.fy1 = years[0].e
  if (years[1]) data.fy2 = years[1].e
  if (years.length > 2) data.estimates = years.map(x => x.e)

  const sm = f.sectorMed
  const med: LtSectorMed = { asOf: sm.asOf }
  const SM_RULE: Record<SmKey, [ok: (n: number) => boolean, key: string]> = {
    peFwd: [n => n > 0 && n <= 10000, 'A sector P/E must be above 0 and at most 10,000.'],
    peTtm: [n => n > 0 && n <= 10000, 'A sector P/E must be above 0 and at most 10,000.'],
    pegFwd: [n => n > 0 && n <= 1000, 'The sector PEG must be above 0 and at most 1000.'],
    ltgPct: [n => n > -100 && n <= 1000, 'Growth must be between −99% and 1000%.'],
    nmPct: [n => n >= -1000 && n <= 100, 'The sector net margin must be between −1000% and 100%.'],
  }
  for (const k of SM_KEYS) {
    const x = parseNum(sm[k])
    if (x === undefined) continue
    if (Number.isNaN(x) || !SM_RULE[k][0](x)) return bad(`sm_${k}`, SM_RULE[k][1])
    med[k] = x
  }
  if (Object.keys(med).length > 1) {
    if (!DAY_RE.test(sm.asOf)) return bad('sm_asOf', 'Enter the date of the Seeking Alpha figures.')
    data.sectorMed = med
  }

  const c = f.checklist
  const cl: LtChecklist = {}
  for (const k of ['thesis', 'risks'] as const) {
    const s = c[k].trim()
    if (s.length > LT_CHECKLIST_TEXT_MAX) return bad(`cl_${k}`, 'Keep each note under 2,000 characters.')
    if (s) cl[k] = s
  }
  for (const k of ['articlesBull', 'articlesBear'] as const) {
    const x = parseNum(c[k])
    if (x === undefined) continue
    if (Number.isNaN(x) || !Number.isInteger(x) || x < 0 || x > 100) return bad(`cl_${k}`, 'Count the analyses as a whole number from 0 to 100.')
    cl[k] = x
  }
  if (c.countryRisk) cl.countryRisk = c.countryRisk === 'yes'
  if (c.cyclical) cl.cyclical = c.cyclical === 'yes'
  if (c.chartViewed) cl.chartViewed = true
  if (Object.keys(cl).length) data.checklist = cl

  for (const k of URL_KEYS) {
    const u = f.urls[k].trim()
    if (!u) continue
    if (!/^https:\/\/[^\s]+$/.test(u) || u.length > 500) return bad(`url_${k}`, 'Links must start with https://')
    data.urls[k] = u
  }
  for (const [k, u] of Object.entries(f.moreUrls)) if (!(k in data.urls) && /^https:\/\/[^\s]+$/.test(u) && u.length <= 500) data.urls[k] = u
  if (Object.keys(data.urls).length > 20) return bad('url_other', 'Keep at most 20 source links.')
  return isLtInputs(data) ? { ok: true, data } : bad('asOf', 'Check the values.')
}

/** Stable JSON (sorted keys), so stored and form-built inputs compare by content. */
const stable = (v: unknown): string => Array.isArray(v) ? `[${v.map(stable).join(',')}]`
  : isObj(v) ? `{${Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}` : JSON.stringify(v) ?? 'null'
/** The same figures, links and checklist, whatever the date they were taken (the form starts on today's date). */
export const sameInputs = (a: LtInputs | null | undefined, b: LtInputs | null | undefined): boolean =>
  !!a && !!b && stable({ ...a, asOf: '' }) === stable({ ...b, asOf: '' })

/** The row to insert into lt_inputs; user_id comes from the column default auth.uid(). */
export function inputsInsert(symbol: string, data: LtInputs, source: 'manual' | 'ai' = 'manual'): { ok: true; row: { symbol: string; data: LtInputs; source_kind: 'manual' | 'ai'; as_of: string } } | { ok: false; error: LtMsg } {
  const s = toAppSymbol(symbol)
  if (!isSymbol(s)) return { ok: false, error: { key: 'Not a valid symbol: {s}', vars: { s: symbol } } }
  if (!isLtInputs(data)) return { ok: false, error: { key: 'Check the values.' } }
  return { ok: true, row: { symbol: s, data, source_kind: source, as_of: data.asOf } }
}

// ---------------------------------------------------------------------------
// Company snapshot (FMP, with the SEC fallback inside market-data) while lt_metrics is still empty
// ---------------------------------------------------------------------------

/** Price, latest fiscal-year diluted EPS, sector and size from the existing market-data snapshot (lib/market.ts). */
export interface SnapFacts { name: string | null; price: number | null; eps: number | null; epsYear: string | null; sector: string | null; cap: number | null; at: string }
export function snapFacts(d: Pick<MarketData, 'profile' | 'years' | 'fetchedAt'>): SnapFacts {
  let eps: number | null = null, epsYear: string | null = null
  for (let i = d.years.length - 1; i >= 0; i--) { const y = d.years[i]; if (y.eps != null && Number.isFinite(y.eps)) { eps = y.eps; epsYear = y.year; break } }
  return { name: d.profile?.name ?? null, price: d.profile?.price ?? null, eps, epsYear, sector: d.profile?.sector ?? null, cap: d.profile?.marketCap ?? null, at: d.fetchedAt }
}
export async function loadSnapFacts(symbol: string): Promise<SnapFacts> {
  const s = symbol.trim().toUpperCase()
  const got = (await loadSnapFactsMany([s]))[s]
  if (!got) throw new Error(`No facts for ${s}`)
  return got
}
/** Facts for many symbols through market-data's facts route (up to eight per request, PR #138).
 *  A chunk the route cannot answer falls back to one full snapshot per symbol, so the page works
 *  before that server change is deployed too. A symbol that fails both ways is left out. */
export async function loadSnapFactsMany(symbols: string[]): Promise<Record<string, SnapFacts>> {
  if (isDemo || !supabase) throw new Error('Demo mode')
  const db = supabase
  const out: Record<string, SnapFacts> = {}
  for (const chunk of factsChunks(symbols)) {
    const { data, error } = await db.functions.invoke('market-data', { body: { facts: chunk } }).catch(e => ({ data: null, error: e }))
    const parsed = error ? null : parseFactsReply(data)
    if (parsed) { Object.assign(out, parsed); continue }
    for (const s of chunk) {
      try { out[s] = snapFacts(await fetchMarketData(s)) } catch { /* left out: the caller shows it as missing */ }
    }
  }
  return out
}

/** EPS for the calculator: the SEC TTM diluted EPS from lt_metrics, else the latest fiscal-year diluted EPS from the
 * snapshot (the lesson's 11.93 was a fiscal-year GAAP figure), else none (ltValue then uses a typed adjusted EPS). */
export type EpsSrc = 'sec_ttm' | 'snapshot_fy'
export function epsOf(m?: LtMetrics | null, f?: SnapFacts | null): { eps: number | null; src: EpsSrc | null; year: string | null } {
  if (m?.eps != null && Number.isFinite(m.eps)) return { eps: m.eps, src: 'sec_ttm', year: m.end }
  if (f?.eps != null && Number.isFinite(f.eps)) return { eps: f.eps, src: 'snapshot_fy', year: f.epsYear }
  return { eps: null, src: null, year: null }
}

/** The course calculator for one symbol with the active rule set's options (value, analysts). */
export function valueFor(a: { price: number | null | undefined; metrics?: LtMetrics | null; facts?: SnapFacts | null; inputs?: LtInputs | null; criteria: LtCriteria }): ValueOutcome {
  return courseValue({ price: a.price ?? null, eps: epsOf(a.metrics, a.facts).eps, inputs: a.inputs ?? null }, valueOpts(a.criteria))
}

// ---------------------------------------------------------------------------
// The rule screen in the browser (design-longSpec §1: edits re-screen with no call)
// ---------------------------------------------------------------------------

export interface LtScreen { rows: ScreenRow[]; stats: SectorStats; ctx: LtRulesCtx }

/** One company's checks: ltRules.screenOne plus the value results it reads from ltValue. For value.method
 * fy_eps_pe_disc the gate reads valueByMethod (missing inputs give unknown, never a pass); the second way is shown as
 * INFO when its mode is on. Years to the estimate year count from `ctx.today`. */
export function checkOne(m: LtMetrics, stats: SectorStats, c: LtCriteria, inputs: LtInputs | null | undefined, ctx: LtRulesCtx): ScreenRow {
  return screenOne(m, stats, c, inputs ?? null, { ...ctx, ...valueCtx(m, c, inputs, ctx.today) })
}

/** Screen every loaded lt_metrics row with the active rule set and the newest saved inputs per company: sector stats
 * over the whole set, then the rows in screen order (status, valuation factor, score; spec §3.7). */
export function screenUniverse(metrics: Record<string, LtMetrics>, c: LtCriteria, inputs: Record<string, LtInputsRow>, today: string): LtScreen {
  const ms = Object.values(metrics)
  const ctx: LtRulesCtx = { today }
  const stats = sectorStats(ms, c, ctx)
  return { rows: orderRows(ms.map(m => checkOne(m, stats, c, inputsFor(inputs, m.s)?.data, ctx))), stats, ctx }
}

/** The gates a row misses, failing ones first, then unknown ones ("Why not?"). */
export const missedGates = (r: ScreenRow) =>
  [...r.rules.filter(x => x.mode === 'gate' && x.st === 'fail'), ...r.rules.filter(x => x.mode === 'gate' && (x.st === 'unknown' || x.st === 'na'))]

// ---------------------------------------------------------------------------
// The long-term Edge Function (design-longSpec §2.4): only its fixed modes, never a URL from the caller
// ---------------------------------------------------------------------------

/** Companies per Build call (§2.4: max ≤ 12). */
export const BUILD_MAX = 12
export type LtFnBody = { mode: 'build'; max: number } | { mode: 'refresh'; symbol: string } | { mode: 'setup_check' }
/** The client calls the function through (a Supabase client; tests pass a stub). */
export type LtFn = Pick<SupabaseClient, 'functions'>
const defaultFn = (): LtFn | null => (isDemo || !supabase ? null : supabase)

/** The request bodies the page sends; null for a bad symbol. */
export function ltFnBody(mode: 'build', arg?: number): LtFnBody
export function ltFnBody(mode: 'refresh', arg: string): LtFnBody | null
export function ltFnBody(mode: 'setup_check'): LtFnBody
export function ltFnBody(mode: LtFnBody['mode'], arg?: number | string): LtFnBody | null {
  if (mode === 'build') return { mode, max: Math.max(1, Math.min(BUILD_MAX, Math.floor(typeof arg === 'number' && Number.isFinite(arg) ? arg : BUILD_MAX))) }
  if (mode === 'refresh') { const s = toAppSymbol(String(arg ?? '')); return isSymbol(s) ? { mode, symbol: s } : null }
  return { mode: 'setup_check' }
}

/** An English key for a failed call: HTTP status plus the {error, key} body the functions return. */
export function fnErrorMsg(fn: 'long-term' | 'market-data', status: number | null, body: unknown): LtMsg {
  const b = isObj(body) ? body : {}
  if (status === 404) return { key: 'The {fn} Edge Function is not deployed yet.', vars: { fn } }
  if (status === 401) return { key: 'Sign in again to use this.' }
  if (b.key === 'lt_ai_daily_max') {
    const u = isObj(b.usage) ? b.usage : {}
    return { key: 'The daily AI limit is used up ({n} of {max}). The form still works by hand.', vars: { n: num(u.today) ?? 0, max: num(u.max) ?? 0 } }
  }
  if (status === 429) return { key: 'Checked a moment ago. Try again in 15 seconds.' }
  if (b.key === 'unknown_symbol') return { key: 'SEC lists no company under this symbol. Check the spelling.' }
  if (b.key === 'sec_user_agent_missing') return { key: 'The SEC contact (SEC_USER_AGENT) is not set on the server, so nothing is fetched from SEC.' }
  if (status == null) return { key: 'The {fn} Edge Function could not be reached.', vars: { fn } }
  const e = str(b.error)
  return e ? { key: 'The {fn} Edge Function answered: {msg}', vars: { fn, msg: e.slice(0, 200) } } : { key: 'The {fn} Edge Function failed ({status}).', vars: { fn, status } }
}

/** An Error whose message is an English key (render with t(err.message, err.vars)). */
export type LtError = Error & { vars?: LtMsg['vars'] }
const msgError = (m: LtMsg): LtError => Object.assign(new Error(m.key), { vars: m.vars })

async function invokeFn(name: 'long-term' | 'market-data', body: Record<string, unknown>, fn: LtFn | null): Promise<unknown> {
  if (!fn) throw msgError({ key: 'Not available in demo mode.' })
  const { data, error } = await fn.functions.invoke(name, { body })
  if (error) {
    const ctx = (error as { context?: Response }).context
    const status = ctx && typeof ctx.status === 'number' ? ctx.status : null
    let parsed: unknown = null
    try { parsed = await ctx?.json() } catch { /* not JSON */ }
    throw msgError(fnErrorMsg(name, status, parsed))
  }
  if (isObj(data) && typeof data.error === 'string') throw msgError(fnErrorMsg(name, 200, data))
  return data
}

export interface BuildResult { done: { s: string; status: string }[]; due: number | null }
export function toBuildResult(v: unknown): BuildResult | null {
  if (!isObj(v) || !Array.isArray(v.done)) return null
  const done = v.done.filter(isObj).map(d => ({ s: str(d.s) ?? '', status: str(d.status) ?? '' })).filter(d => d.s)
  return { done, due: num(v.due) }
}
export interface RefreshResult { symbol: string; status: string; metrics: LtMetrics | null }
export function toRefreshResult(v: unknown): RefreshResult | null {
  if (!isObj(v)) return null
  const symbol = str(v.symbol)
  if (!symbol || !isSymbol(symbol)) return null
  return { symbol, status: str(v.status) ?? '', metrics: isObj(v.metrics) ? toMetrics({ symbol, m: v.metrics }) : null }
}
/** setup_check: which secrets are set (booleans only, never values) and whether SEC and Wikipedia answer. */
export interface SetupCheck { secrets: Record<string, boolean>; sec: { ok: boolean; ms: number | null } | null; wiki: { ok: boolean; ms: number | null } | null }
export function toSetupCheck(v: unknown): SetupCheck | null {
  if (!isObj(v) || !isObj(v.secrets)) return null
  const secrets: Record<string, boolean> = {}
  for (const [k, b] of Object.entries(v.secrets)) if (/^[A-Z][A-Z0-9_]{0,40}$/.test(k)) secrets[k] = b === true
  const probe = (x: unknown) => (isObj(x) ? { ok: x.ok === true, ms: num(x.ms) } : null)
  return { secrets, sec: probe(v.sec), wiki: probe(v.wiki) }
}

/** Collect facts for up to BUILD_MAX due companies now (the same work the schedule does). */
export async function runBuild(fn: LtFn | null = defaultFn()): Promise<BuildResult> {
  const r = toBuildResult(await invokeFn('long-term', ltFnBody('build'), fn))
  if (!r) throw msgError({ key: 'Unexpected answer from the long-term function.' })
  return r
}
/** Fetch one company's SEC facts again and re-compute its metrics. The cached lt_metrics copy is dropped. */
export async function runRefresh(symbol: string, fn: LtFn | null = defaultFn()): Promise<RefreshResult> {
  const body = ltFnBody('refresh', symbol)
  if (!body) throw msgError({ key: 'Not a valid symbol: {s}', vars: { s: symbol } })
  const r = toRefreshResult(await invokeFn('long-term', body, fn))
  if (!r) throw msgError({ key: 'Unexpected answer from the long-term function.' })
  clearMetricsCache()
  return r
}
export async function runSetupCheck(fn: LtFn | null = defaultFn()): Promise<SetupCheck> {
  const r = toSetupCheck(await invokeFn('long-term', ltFnBody('setup_check'), fn))
  if (!r) throw msgError({ key: 'Unexpected answer from the long-term function.' })
  return r
}

// ---------------------------------------------------------------------------
// "Gather with AI" (market-data ltInputs, design-longSpec §2.6): a preview; nothing is saved until Save
// ---------------------------------------------------------------------------

export interface LtAiPreview {
  symbol: string
  generatedAt: string
  model: string
  proposal: LtInputs
  dropped: { field: string; reason: string }[]
  flags: { field: string; code: string }[]
  missing: string[]
  sources: { title: string; url: string }[]
  usage: { today: number; max: number } | null
}
const pairs = <K extends string>(v: unknown, a: K, b: K): Record<K, string>[] =>
  Array.isArray(v) ? v.filter(isObj).map(x => ({ [a]: String(x[a] ?? ''), [b]: String(x[b] ?? '') }) as Record<K, string>).slice(0, 100) : []
/** The market-data answer → a preview; null when the proposal fails isLtInputs. Source links must be https. */
export function toAiPreview(v: unknown): LtAiPreview | null {
  if (!isObj(v) || !isLtInputs(v.proposal)) return null
  const u = isObj(v.usage) ? { today: num(v.usage.today), max: num(v.usage.max) } : null
  return {
    symbol: str(v.symbol) ?? '', generatedAt: str(v.generatedAt) ?? '', model: str(v.model) ?? '', proposal: v.proposal,
    dropped: pairs(v.dropped, 'field', 'reason'), flags: pairs(v.flags, 'field', 'code'),
    missing: Array.isArray(v.missing) ? v.missing.filter((x): x is string => typeof x === 'string').slice(0, 50) : [],
    sources: pairs(v.sources, 'title', 'url').filter(s => /^https:\/\/[^\s]+$/.test(s.url)).slice(0, 30),
    usage: u && u.today != null && u.max != null ? { today: u.today, max: u.max } : null,
  }
}
/** Ask market-data to copy the figures from the analysis pages (paid; capped per day on the server). */
export async function gatherLtInputs(symbol: string, company: string | null, fn: LtFn | null = defaultFn()): Promise<LtAiPreview> {
  const s = toAppSymbol(symbol)
  if (!isSymbol(s)) throw msgError({ key: 'Not a valid symbol: {s}', vars: { s: symbol } })
  const body = { ltInputs: { symbol: s, ...(company ? { company: company.slice(0, 120) } : {}) } }
  const r = toAiPreview(await invokeFn('market-data', body, fn))
  if (!r) throw msgError({ key: 'The AI preview could not be read. Nothing was saved.' })
  return r
}

/** A preview merged into the form: the AI figures replace the typed ones they cover; the checklist and typed links stay. */
export function applyPreview(f: InputsForm, p: LtInputs, today: string): InputsForm {
  const next = inputsToForm({ ...p, checklist: undefined }, today)
  const keep = (a: string, b: string) => (b.trim() ? b : a)
  return {
    ...next,
    asOf: f.asOf,
    ttmEpsAdj: keep(f.ttmEpsAdj, next.ttmEpsAdj), ltgPct: keep(f.ltgPct, next.ltgPct), waccPct: keep(f.waccPct, next.waccPct),
    multiple: f.multiple, sector: keep(f.sector, next.sector),
    est: next.est.some(e => !estRowEmpty(e)) ? next.est : f.est,
    sectorMed: SM_KEYS.some(k => next.sectorMed[k].trim()) ? next.sectorMed : f.sectorMed,
    checklist: f.checklist,
    urls: { growth: f.urls.growth, wacc: f.urls.wacc, estimates: f.urls.estimates, other: f.urls.other },
    moreUrls: { ...f.moreUrls, ...next.moreUrls },
  }
}

/** Symbols of open LONG positions marked LONG_TERM (the plan's holdings, allocation.longTermHoldings). */
export const heldSymbols = (trades: Trade[]): string[] =>
  [...new Set(trades.filter(t => t.status === 'OPEN' && t.direction === 'LONG' && t.investment_horizon === 'LONG_TERM').map(t => t.symbol))]

// ---------------------------------------------------------------------------
// Loaders
// ---------------------------------------------------------------------------

export interface LtData {
  demo: boolean
  /** Set when the migration is missing; everything else is then empty. */
  missing: LtMsg | null
  error: string | null
  /** Keyed by companyKey. */
  metrics: Record<string, LtMetrics>
  jobs: LtJob[]
  counts: { universe: number | null; facts: number | null }
  priceDay: string | null
  nportAsOf: string | null
  criteriaRows: CriteriaRow[]
  inputs: LtInputsRow[]
}

const emptyData = (demo: boolean): LtData => ({ demo, missing: null, error: null, metrics: {}, jobs: [], counts: { universe: null, facts: null }, priceDay: null, nportAsOf: null, criteriaRows: [], inputs: [] })

type Res<T> = PromiseLike<{ data: T[] | null; error: DbError | null }>
/** Read the pages of a query (PostgREST caps a response at 1,000 rows), at most `maxPages`. `truncated` is set when the
 * last allowed page was full, so more rows may exist. */
async function pagedRows<T>(q: (from: number, to: number) => Res<T>, maxPages: number): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = []
  for (let p = 0; p < maxPages; p++) {
    const { data, error } = await q(p * PAGE, p * PAGE + PAGE - 1)
    if (error) throw Object.assign(new Error(error.message ?? 'Error'), { code: error.code })
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return { rows, truncated: false }
  }
  return { rows, truncated: true }
}
/** Read every page of a query, at most `maxPages`. */
async function pages<T>(q: (from: number, to: number) => Res<T>, maxPages = 10): Promise<T[]> {
  return (await pagedRows(q, maxPages)).rows
}

/** Everything the page needs on load. Shared data: lt_jobs first, then lt_metrics from the cache while
 * metrics.ran_at is unchanged (else every page); counts, the latest price day and the N-PORT date. */
export async function loadLt(today: string): Promise<LtData> {
  if (isDemo || !supabase) {
    const metrics = demoMetrics(today)
    return {
      ...emptyData(true), metrics: metricsMap(Object.values(metrics)), jobs: demoJobs(today),
      counts: { universe: Object.keys(metrics).length, facts: Object.keys(metrics).length }, priceDay: demoDay(today),
      inputs: await listInputs(today),
    }
  }
  const sb = supabase
  const out = emptyData(false)
  const jobs = await sb.from('lt_jobs').select('job, ran_at, ok, detail')
  if (jobs.error) {
    const miss = ltMissing(jobs.error)
    return miss ? { ...out, missing: miss } : { ...out, error: jobs.error.message ?? 'Error' }
  }
  out.jobs = (jobs.data ?? []).map(r => toJob(r as Record<string, unknown>)).filter((j): j is LtJob => !!j)
  const ranAt = jobAt(out.jobs, 'metrics')

  const metricsP = (async () => {
    const cache = readMetricsCache()
    if (cacheUsable(cache, ranAt)) return cache.rows
    const rows = await pages<Record<string, unknown>>((a, b) => sb.from('lt_metrics').select('symbol, sector, m').order('symbol').range(a, b))
    const ms = rows.map(toMetrics).filter((m): m is LtMetrics => !!m)
    if (ranAt) writeMetricsCache({ v: 1, ranAt, rows: ms })
    return ms
  })()
  const count = async (facts: boolean) => {
    let q = sb.from('lt_companies').select('symbol', { count: 'exact', head: true }).eq('in_universe', true)
    if (facts) q = q.eq('facts_status', 'ok')
    const r = await q
    return r.error ? null : r.count ?? 0
  }
  const priceDayP = sb.from('lt_prices').select('day').order('day', { ascending: false }).limit(1)
    .then(r => (r.error ? null : str((r.data?.[0] as { day?: unknown } | undefined)?.day)))
  const nportP = sb.from('lt_reference').select('as_of').eq('key', 'qqq_nport').maybeSingle()
    .then(r => (r.error ? null : str((r.data as { as_of?: unknown } | null)?.as_of)))
  const criteriaP = sb.from('lt_criteria').select('version, config, note, created_at').order('version', { ascending: false }).limit(50)
    .then(r => (r.error ? [] : (r.data ?? []).map(x => toCriteriaRow(x as Record<string, unknown>)).filter((c): c is CriteriaRow => !!c)))

  try {
    const [ms, universe, facts, priceDay, nportAsOf, criteriaRows, inputs] = await Promise.all([metricsP, count(false), count(true), priceDayP, nportP, criteriaP, listInputs(today)])
    return { ...out, metrics: metricsMap(ms), counts: { universe, facts }, priceDay, nportAsOf, criteriaRows, inputs }
  } catch (e) {
    const miss = ltMissing(e as DbError)
    return miss ? { ...out, missing: miss } : { ...out, error: (e as Error).message }
  }
}

// ---- lt_inputs ----

function demoStore(today: string): LtInputsRow[] {
  try {
    const raw = localStorage.getItem(LT_DEMO_INPUTS_KEY)
    if (raw) { const v = JSON.parse(raw); if (Array.isArray(v)) return v.map(toInputsRow).filter((r): r is LtInputsRow => !!r) }
  } catch { /* storage unavailable: seed again */ }
  const createdAt = `${demoDay(today)}T22:00:00.000Z`
  return Object.entries(demoInputs(today)).map(([symbol, data]) => ({ id: `demo-${symbol}`, symbol, data, source: 'manual' as const, asOf: data.asOf, createdAt }))
}
function saveDemoStore(rows: LtInputsRow[]) {
  try { localStorage.setItem(LT_DEMO_INPUTS_KEY, JSON.stringify(rows.map(r => ({ id: r.id, symbol: r.symbol, data: r.data, source_kind: r.source, as_of: r.asOf, created_at: r.createdAt })))) } catch { /* ignore */ }
}

/** All of the user's saved inputs, newest first (latestInputs picks one per company). */
export async function listInputs(today: string): Promise<LtInputsRow[]> {
  if (isDemo || !supabase) return demoStore(today).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const rows = await pages<Record<string, unknown>>((a, b) => supabase!.from('lt_inputs').select('id, symbol, data, source_kind, as_of, created_at').order('created_at', { ascending: false }).range(a, b), 5)
  return rows.map(toInputsRow).filter((r): r is LtInputsRow => !!r)
}

/** Save a new version of a symbol's inputs (append; the newest wins). Throws an Error whose message is an English key. */
export async function saveInputs(symbol: string, data: LtInputs, today: string, source: 'manual' | 'ai' = 'manual'): Promise<void> {
  const r = inputsInsert(symbol, data, source)
  if (!r.ok) throw Object.assign(new Error(r.error.key), { vars: r.error.vars })
  if (isDemo || !supabase) {
    const rows = demoStore(today)
    rows.push({ id: `demo-${Date.now()}`, symbol: r.row.symbol, data, source, asOf: data.asOf, createdAt: new Date().toISOString() })
    saveDemoStore(rows); return
  }
  const { error } = await supabase.from('lt_inputs').insert(r.row)
  if (error) { const miss = ltMissing(error); throw Object.assign(new Error(miss?.key ?? error.message ?? 'Error'), { vars: miss?.vars }) }
}

/** Delete every saved version of a symbol's inputs. */
export async function deleteInputs(symbol: string, today: string): Promise<void> {
  const k = companyKey(symbol)
  if (isDemo || !supabase) { saveDemoStore(demoStore(today).filter(r => companyKey(r.symbol) !== k)); return }
  const rows = await listInputs(today)
  const ids = rows.filter(r => companyKey(r.symbol) === k).map(r => r.id)
  if (!ids.length) return
  const { error } = await supabase.from('lt_inputs').delete().in('id', ids)
  if (error) throw new Error(error.message)
}

// ---- Prices and closes ----

export interface PriceInfo { price: number; day: string | null; src: 'lt_prices' | 'quote' | 'demo' }
/** Latest price per symbol: the IBKR close from lt_prices when it is from the last session or later, else a quote
 * (fetchQuotes, which splits long lists into requests of up to 30 symbols and caches quotes for 10 min, so every
 * stale symbol is quoted), else the older close. Demo: the fictional prices. */
export async function loadPrices(symbols: string[], today: string): Promise<{ prices: Record<string, PriceInfo>; error: string | null }> {
  const syms = [...new Set(symbols.filter(isSymbol))]
  const prices: Record<string, PriceInfo> = {}
  if (!syms.length) return { prices, error: null }
  if (isDemo || !supabase) {
    const m = demoMetrics(today), day = demoDay(today)
    for (const s of syms) { const p = m[s]?.price ?? DEMO_ETF_PRICES[s]; if (p != null) prices[s] = { price: p, day, src: 'demo' } }
    return { prices, error: null }
  }
  const lastSession = prevSessionDay(today)
  let last: Record<string, { close: number; day: string }> = {}
  const since = addDays(today, -21)
  const r = await supabase.from('lt_prices').select('symbol, day, close').in('symbol', syms).gte('day', since).order('day', { ascending: false }).limit(PAGE)
  if (!r.error) last = lastCloses(toCloses(toPriceRows((r.data ?? []) as Record<string, unknown>[])))
  for (const s of syms) if (last[s] && last[s].day >= lastSession) prices[s] = { price: last[s].close, day: last[s].day, src: 'lt_prices' }
  const need = staleSymbols(syms, last, lastSession)
  let error: string | null = null
  if (need.length) {
    try {
      const q = await fetchQuotes(need)
      for (const s of need) { const p = q[s]?.price; if (p != null && p > 0) prices[s] = { price: p, day: null, src: 'quote' } }
    } catch (e) { error = (e as Error).message }
  }
  for (const s of syms) if (!prices[s] && last[s]) prices[s] = { price: last[s].close, day: last[s].day, src: 'lt_prices' }
  return { prices, error }
}

export type ClosesSource = 'lt_prices' | 'daily_scan' | 'demo'
/** The client calls loadCloses makes (a Supabase client; tests pass a stub). */
export type LtDb = Pick<SupabaseClient, 'from'>
const defaultDb = (): LtDb | null => (isDemo || !supabase ? null : supabase)
/** lt_prices pages Tracking reads: 20,000 closes, e.g. 22 symbols × about 3.5 years. */
export const CLOSES_MAX_PAGES = 20
export interface ClosesLoad {
  closes: Closes
  src: Record<string, ClosesSource>
  /** Set when lt_prices held more closes than CLOSES_MAX_PAGES: they are complete from this day on only. The newest are
   * read first, so the older days are the ones left out, and lots opened before this day are listed as missing. */
  cutFrom: string | null
}
/** Daily closes for Tracking: lt_prices since `since`, with the worker's daily_scan bars (one year, tws.loadDailyScan)
 * filling symbols and days that lt_prices lacks. */
export async function loadCloses(symbols: string[], since: string, today: string, db: LtDb | null = defaultDb()): Promise<ClosesLoad> {
  const syms = [...new Set(symbols.filter(isSymbol))]
  const src: Record<string, ClosesSource> = {}
  if (!db) {
    const all = demoCloses(today), closes: Closes = {}
    for (const s of syms) if (all[s]) { closes[s] = all[s]; src[s] = 'demo' }
    return { closes, src, cutFrom: null }
  }
  let lt: Closes = {}, cutFrom: string | null = null
  try {
    // Newest first, then by symbol: (symbol, day) is the table's key, so offset paging neither skips nor repeats rows,
    // and the page limit leaves out the oldest days rather than the newest.
    const r = await pagedRows<Record<string, unknown>>((a, b) => db.from('lt_prices').select('symbol, day, close').in('symbol', syms).gte('day', since)
      .order('day', { ascending: false }).order('symbol').range(a, b), CLOSES_MAX_PAGES)
    let rows = toPriceRows(r.rows)
    if (r.truncated && rows.length) {
      // The last page can stop inside a day: that day is left out too, so every symbol is complete from cutFrom on.
      const oldest = rows.reduce((m, x) => (x.day < m ? x.day : m), rows[0].day)
      rows = rows.filter(x => x.day > oldest)
      cutFrom = rows.reduce<string | null>((m, x) => (m == null || x.day < m ? x.day : m), null) ?? oldest
    }
    lt = toCloses(rows)
  } catch { lt = {} }
  for (const s of Object.keys(lt)) src[s] = 'lt_prices'
  let scan: Closes = {}
  const thin = syms.filter(s => Object.keys(lt[s] ?? {}).length < 5)
  if (thin.length) {
    const d = await loadDailyScan().catch(() => null)
    for (const c of d?.scan.candidates ?? []) if (syms.includes(c.symbol) && c.bars?.length) scan[c.symbol] = barCloses(c.bars)
    scan = Object.fromEntries(Object.entries(scan).filter(([, m]) => Object.keys(m).length > 0))
    for (const s of Object.keys(scan)) if (!src[s] || Object.keys(lt[s] ?? {}).length < 5) src[s] = 'daily_scan'
  }
  return { closes: mergeCloses(lt, scan), src, cutFrom }
}
