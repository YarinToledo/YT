// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Long-term planner contracts (final spec v1 §2.3), shared by the app, the long-term Edge Function and the digest.
 * Pure (synced to Deno): no React, i18n, storage or clock; imports only ./shareClass.
 * Units: a name ending in Pct is in percent units (35.14 means 35.14%); other ratios are fractions (0.3514).
 * Status and warning strings are English keys or codes for the UI dictionaries, never finished text.
 * Every rule check here is a check of the course lessons, not a recommendation. */
import { isSymbol } from './shareClass.ts'

export type Num = number | null
export interface Tri { low: number; mid: number; high: number }

/** One period of income and cash-flow values (TTM, a fiscal year or a quarter). */
export interface Vals { rev: Num; gp: Num; op: Num; ni: Num; eps: Num; ocf: Num; capex: Num; buyback: Num }

/** SEC companyfacts reduced to what the rules need (ltFacts.toSeries). */
export interface Series {
  v: 1
  cik: string
  taxonomy: 'us-gaap' | 'ifrs-full'
  currency: string
  ttm: (Vals & { end: string; basis: 'ttm' | 'fy' }) | null
  ttmPrev: Vals | null
  /** FY0…FY−3, newest first. */
  fy: (Vals & { start: string; end: string })[]
  q: { cur: Vals & { end: string; derived: boolean }; yearAgo: Vals | null } | null
  bal: { end: string; cash: Num; sti: Num; debt: Num; assets: Num; liab: Num; assetsCur: Num; liabCur: Num; inventory: Num; equity: Num } | null
  balPrev: { end: string; assets: Num; liab: Num } | null
  shares: { val: number; end: string; src: 'dei' | 'balance' | 'diluted' } | null
  src: Record<string, { end: string; filed: string; form: string; accn: string }>
  flags: string[]
}

/** Per-company metrics (ltMetrics.computeMetrics). Income values are TTM; margins and growth are fractions. */
export interface LtMetrics {
  v: 1
  s: string
  name: string
  sector: string | null
  sectorSrc: 'gics' | 'sic' | 'user'
  fin: boolean
  cur: string
  price: Num
  day: string | null
  cap: Num
  rev: Num
  ni: Num
  eps: Num
  ocf: Num
  fcf: Num
  gm: Num
  om: Num
  nm: Num
  ocfm: Num
  revY: Num
  revQ: Num
  epsY: Num
  fcfY: Num
  pe: Num
  ps: Num
  cashDebt: Num
  debtCap: Num
  curRatio: Num
  quick: Num
  ocfNi: Num
  roe: Num
  roa: Num
  gmTrend: Num
  liabChg: Num
  buyback: Num
  profYears: Num
  basis: 'ttm' | 'fy'
  end: string | null
  filed: string | null
  flags: string[]
}

/** One consensus EPS estimate year (Yahoo Analysis, SA earnings estimates …). */
export interface Est { label: string; periodEnd: string; low: number; avg: number; high: number; analysts: number; basis: 'adjusted' | 'gaap' | 'unknown' }

/** Calculator inputs the user typed or saved from an AI preview (lt_inputs.data). URLs are shown, never fetched. */
export interface LtInputs {
  asOf: string
  ttmEpsAdj?: number
  /** SA "EPS FWD Long Term Growth (3-5Y CAGR)", percent units. */
  ltgPct?: number
  /** WACC, percent units. */
  waccPct?: number
  /** Exit P/E chosen by the user; default is the midpoint of trailing and forward P/E. */
  multiple?: number
  fy1?: Est
  fy2?: Est
  sector?: string
  urls: Record<string, string>
}

export type RuleMode = 'gate' | 'score' | 'info' | 'off'
export type RuleStatus = 'pass' | 'fail' | 'na' | 'unknown'
export interface RuleItem { k: string; val: Num; med: Num; medSrc: 'sector' | 'universe' | 'sa'; pct: Num; n: number; better: boolean | null }
export interface RuleResult { id: string; mode: RuleMode; st: RuleStatus; v: Record<string, number | string | null>; items?: RuleItem[] }

export type ScreenStatus = 'pass' | 'near' | 'data' | 'fail'
export interface ScreenRow {
  s: string
  status: ScreenStatus
  score: number
  valFactor: Num
  grades: { prof: string | null; growth: string | null; val: string | null }
  rules: RuleResult[]
  flags: string[]
}

/** Letter grades from worst to best (index = rank, spec §3.5 gradeOf scale). */
export type Grade = 'F' | 'D-' | 'D' | 'D+' | 'C-' | 'C' | 'C+' | 'B-' | 'B' | 'B+' | 'A-' | 'A' | 'A+'
export const GRADES: readonly Grade[] = Object.freeze(['F', 'D-', 'D', 'D+', 'C-', 'C', 'C+', 'B-', 'B', 'B+', 'A-', 'A', 'A+'] as Grade[])
export const isGrade = (g: unknown): g is Grade => typeof g === 'string' && (GRADES as readonly string[]).includes(g)
/** 0 (F) … 12 (A+); -1 for an unknown grade. */
export const gradeRank = (g: string | null | undefined): number => (g == null ? -1 : (GRADES as readonly string[]).indexOf(g))

/** Warning codes of the course calculator (ltValue). */
export type ValueWarning =
  | 'few_analysts'        // fewer than criteria.analysts.warnUnder (5) on the estimate year used
  | 'low_coverage'        // fewer than criteria.analysts.cautionUnder (10)
  | 'single_analyst'      // the FY1 estimate had one analyst and was ignored (future-earnings@01:24–01:55)
  | 'basis_mix'           // GAAP EPS against an adjusted forward estimate
  | 'earnings_down'       // FY1 below the EPS used, or FY2 below FY1
  | 'no_forward'          // no usable FY1 estimate: the multiple was typed
  | 'multiple_outside'    // the typed multiple lies outside trailing…forward P/E
  | 'wacc_fallback'       // no WACC entered: criteria.value.fallbackWaccPct was used
  | 'adjusted_ignored'    // an adjusted EPS was entered but the criteria use GAAP TTM EPS
  | 'eps_adjusted'        // GAAP EPS unknown: the entered adjusted EPS was used

/** Result of the course calculator (method eps5y_pe_wacc v1). g and wacc are fractions; *Pct fields are percent units. */
export interface ValueResult {
  eps: number
  epsBasis: 'gaap_ttm' | 'adjusted'
  g: number
  wacc: number
  years: number
  multiple: Tri & { trailing: number; forward: Num }
  fair: Tri
  marginPct: Tri
  annualPct: Tri
  /** marginPct at criteria.value.checkAt ≥ criteria.value.minMarginPct (40). */
  pass: boolean
  /** ValueWarning codes (typed string[] as in spec §2.3). */
  warnings: string[]
  /** marginPct at checkAt ≥ preferredMarginPct (50). Added from the merged rule set. */
  preferred?: boolean
  /** Price at which the mid fair value gives exactly the minimum margin: fair.mid ÷ (1 + min). Derived, A. */
  priceAtMinMargin?: number
  /** The mid multiple lowered by each conservative delta (45 → 40, 35: invest-summary@01:36–02:25). */
  conservative?: { multiple: number; fair: number; marginPct: number; pass: boolean }[]
}
export type ValueMissing = 'price' | 'eps' | 'growth' | 'wacc' | 'multiple'

// ---- Preferences (spec §2.7; stored in account_settings.prefs, no migration) ----

/** prefs.ltPins: symbols the user always includes, never includes, or holds with conviction (6–7%). */
export interface LtPins { include: string[]; exclude: string[]; conviction: string[] }
export const emptyPins = (): LtPins => ({ include: [], exclude: [], conviction: [] })
export const LT_PINS_MAX = 50
export const LT_EXTRAS_MAX = 50

const symbolList = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every(isSymbol)
export const isLtPins = (v: unknown): v is LtPins => {
  const o = v as LtPins | null
  return !!o && typeof o === 'object' && symbolList(o.include, LT_PINS_MAX) && symbolList(o.exclude, LT_PINS_MAX) && symbolList(o.conviction, LT_PINS_MAX)
}
/** prefs.ltExtras: up to 50 extra symbols to collect and screen. */
export const isLtExtras = (v: unknown): v is string[] => symbolList(v, LT_EXTRAS_MAX)

/** prefs.ltEtfReturn: the user's own expected %/year per ETF (only these ETFs enter the portfolio target). */
export type LtEtfReturn = Record<string, number>
export const isLtEtfReturn = (v: unknown): v is LtEtfReturn =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= 20 &&
  Object.entries(v as Record<string, unknown>).every(([k, x]) => isSymbol(k) && typeof x === 'number' && Number.isFinite(x) && x > -100 && x <= 100)

// ---- Input validation (lt_inputs.data, AI previews) ----

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const optNum = (x: unknown, ok: (n: number) => boolean) => x === undefined || (fin(x) && ok(x))

export function isEst(v: unknown): v is Est {
  const e = v as Est | null
  return !!e && typeof e === 'object' && typeof e.label === 'string' && e.label.length <= 40 && typeof e.periodEnd === 'string' && DAY_RE.test(e.periodEnd) &&
    fin(e.low) && fin(e.avg) && fin(e.high) && e.low <= e.avg && e.avg <= e.high &&
    fin(e.analysts) && Number.isInteger(e.analysts) && e.analysts >= 0 && e.analysts <= 200 &&
    (e.basis === 'adjusted' || e.basis === 'gaap' || e.basis === 'unknown')
}

/** Shape and range check for stored inputs: growth −99…1000%, WACC 0–50%, multiple 0–1000, https links only. */
export function isLtInputs(v: unknown): v is LtInputs {
  const o = v as LtInputs | null
  if (!o || typeof o !== 'object' || typeof o.asOf !== 'string' || !DAY_RE.test(o.asOf)) return false
  if (!optNum(o.ttmEpsAdj, n => Math.abs(n) < 1e6) || !optNum(o.ltgPct, n => n > -100 && n <= 1000) || !optNum(o.waccPct, n => n > 0 && n <= 50) ||
    !optNum(o.multiple, n => n > 0 && n <= 1000)) return false
  if ((o.fy1 !== undefined && !isEst(o.fy1)) || (o.fy2 !== undefined && !isEst(o.fy2))) return false
  if (o.sector !== undefined && (typeof o.sector !== 'string' || o.sector.length > 80)) return false
  const urls = o.urls as unknown
  return !!urls && typeof urls === 'object' && !Array.isArray(urls) && Object.keys(urls).length <= 20 &&
    Object.values(urls as Record<string, unknown>).every(u => typeof u === 'string' && u.length <= 500 && /^https:\/\/[^\s]+$/.test(u))
}
