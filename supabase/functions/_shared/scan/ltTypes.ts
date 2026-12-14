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
export interface Vals {
  rev: Num; gp: Num; op: Num; ni: Num; eps: Num; ocf: Num; capex: Num; buyback: Num
  /** Life-cycle data (phase 1b): CapEx including PaymentsToAcquireProductiveAssets, D&A, dividends paid, stock-based
   * compensation, interest expense. Absent in series stored before they were read; no rule reads them. */
  /** Written only by the phase-1b build before capex read PaymentsToAcquireProductiveAssets (PR #47); no longer
   * written. ltLifeCycle still prefers it when present, so such stored series read as before. */
  capexAll?: Num
  da?: Num; div?: Num; sbc?: Num; intExp?: Num
}

/** SEC companyfacts reduced to what the rules need (ltFacts.toSeries). */
export interface Series {
  v: 1
  cik: string
  taxonomy: 'us-gaap' | 'ifrs-full'
  currency: string
  ttm: (Vals & { end: string; basis: 'ttm' | 'fy' }) | null
  ttmPrev: Vals | null
  /** FY0…FY−5, newest first (FY0…FY−3 in series stored before the life-cycle phase 1b). The rules read FY0…FY−3. */
  fy: (Vals & { start: string; end: string; sharesDil?: Num; equity?: Num })[]
  q: { cur: Vals & { end: string; derived: boolean }; yearAgo: Vals | null } | null
  bal: { end: string; cash: Num; sti: Num; debt: Num; assets: Num; liab: Num; assetsCur: Num; liabCur: Num; inventory: Num; equity: Num } | null
  /** The balance sheet a year before bal; debt and equity are absent in series stored before phase 1b. */
  balPrev: { end: string; assets: Num; liab: Num; debt?: Num; equity?: Num } | null
  shares: { val: number; end: string; src: 'dei' | 'balance' | 'diluted' } | null
  src: Record<string, { end: string; filed: string; form: string; accn: string }>
  flags: string[]
}

/** Corporate life-cycle stage (ltLifeCycle, life-cycle-stage-spec §3). 'n/a' = financials; 'unknown' = missing data or
 * an operating loss without growth (why says which). A description of the filings, not a recommendation. */
export type LtStage = 'n/a' | 'unknown' | 'start-up' | 'young growth' | 'high growth' | 'mature growth' | 'mature stable' | 'decline'

/** damodaran-additions-spec §ב: bank / insurance / financial-other and an automatic cyclical tag (the manual
 * checklist mark wins and alone feeds riskFlags), with ROE, a 2-year average ROE, book equity (for P/BV) and a
 * normalized EPS (§ב.3 v2: average clamped FY net margin over ≥ 3 material years × TTM revenue ÷ shares; null unless
 * nmAvg > 0, epsNormWhy says why; shown only under the cyclical tag, see ltIndustry.epsNormShown). */
export interface LtIndustry {
  v: 1
  fin: 'bank' | 'insurance' | 'financial-other' | null
  cycAuto: boolean
  roe: Num
  roeAvg: Num
  roeAvgN: number
  equity: Num
  epsNorm: Num
  nmAvg: Num
  epsNormN: number
  epsNormWhy: 'few_years' | 'not_profitable' | 'no_data' | null
}

/** Sustainable growth (damodaran-additions-spec §א v3): gSust = (1 − payout) × ROE, ROE on start-of-period equity
 * (roeBasis 'end' when no previous balance sheet). div: 'reported'; 'reported_zero' (values exist, none > 0);
 * 'stopped' (payout 0: the latest years paid nothing after a paying one); 'missing'; 'assumed_zero' only on rows stored
 * before v3. why: 'non_positive' (net income or equity ≤ 0), 'missing_equity' (no equity on either balance sheet),
 * 'missing_div' (series stored before dividends were read, or FY0 without a dividend line after a paying FY−1),
 * 'no_div_tag' (no dividend value at all: gSustMax = ROE is the upper bound the g check uses instead). divBasis: the
 * year of the payout and ROE ('fy0' when the TTM line is null; its ROE on equity at the end of FY−1, else of FY0, with
 * roeBasis 'end' — v4). */
export interface LtSustain {
  v: 1
  roe: Num
  roeBasis: 'start' | 'end'
  payout: Num
  gSust: Num
  /** Buybacks counted as payout too (stricter; information). */
  gSustBB: Num
  /** Upper bound ROE (payout 0) when no dividend tag has any value (why 'no_div_tag'); null otherwise. */
  gSustMax: Num
  div: 'reported' | 'reported_zero' | 'stopped' | 'missing' | 'assumed_zero'
  /** 'fy0' when the TTM dividend line is null and FY0 reports one (payout, ROE and buyback from FY0); null when neither is used. */
  divBasis: 'ttm' | 'fy0' | null
  /** FY0's end date (for "FY{year}") when divBasis is 'fy0', or div is 'stopped' off the TTM basis; null otherwise (a TTM
   * 'stopped' shows no year, v6) and on rows before it. */
  fyEnd: string | null
  why: 'non_positive' | 'missing_equity' | 'missing_div' | 'no_div_tag' | null
}

/** Stage, the measures behind it and the value-trap signs (ltLifeCycle.lifeCycle). Information only: no rule reads it.
 * Fractions like LtMetrics. gBasis '1y' marks a provisional stage; near is the stage across a growth threshold within
 * ±2 points. vt1 and vt3 are 'check' (TTM) or 'warn' (TTM and the 3-year sum); null means the data is missing (series
 * stored before phase 1b have no dividends, previous debt or yearly share counts). */
export interface LtLifeCycle {
  v: 1
  stage: LtStage
  why: string | null
  near: LtStage | null
  provisional: boolean
  gBasis: '5y' | '3y' | '1y' | null
  /** How VT5 was decided (spec v2.2): 'slope' = least-squares trend over FY0…FY−5, 'drop' = FY0 against the margin
   * vt5Years back; null when VT5 is null. Absent on lc stored before it. */
  vt5Basis?: 'slope' | 'drop' | null
  /** Fiscal years back to the start of VT5's window (5 for 'slope', `last` for 'drop'), and that year's end date. */
  vt5Years?: number | null
  vt5FromEnd?: string | null
  /** 5-year revenue CAGR (phase 1b; needs six fiscal years). Absent on lc stored before it. */
  g5?: Num
  g3: Num
  g1: Num
  gUse: Num
  om: Num
  omTrend: Num
  capexInt: Num
  /** (CapEx − D&A) ÷ revenue, TTM: net reinvestment (phase 1b). */
  reinvest?: Num
  roic: Num
  fcfNi: Num
  /** (OCF − SBC) ÷ net income, TTM (phase 1b; shown next to S10). */
  ocfNiExSbc?: Num
  /** Operating income ÷ interest expense, TTM (phase 1b; data for a later rule decision, not a rule). */
  intCov?: Num
  revM: Num
  /** TTM end (om, capexInt, roic, revM) and the newest fiscal-year end (g3, omTrend). */
  end: string | null
  fyEnd: string | null
  vt: { vt1: 'check' | 'warn' | false | null; vt2: boolean | null; vt3: 'check' | 'warn' | false | null; vt4: boolean | null; vt5: boolean | null; vt6: boolean | null }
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
  /** Balance-sheet debt (Series.bal.debt), so a reprice can rebuild debtCap; absent on metrics stored before it existed. */
  debt?: Num
  curRatio: Num
  quick: Num
  ocfNi: Num
  roe: Num
  roa: Num
  gmTrend: Num
  liabChg: Num
  buyback: Num
  profYears: Num
  /** Life-cycle stage and value-trap signs; absent on metrics stored before it existed. No rule reads it. */
  lc?: LtLifeCycle
  /** Industry tags and their measures (ltIndustry; information only). Absent on rows stored before it. */
  ind?: LtIndustry
  /** Growth the company can fund from earnings (ltSustainable; information only). Absent on rows stored before it. */
  gs?: LtSustain
  basis: 'ttm' | 'fy'
  end: string | null
  filed: string | null
  flags: string[]
}

/** One consensus EPS estimate year (Yahoo Analysis, SA earnings estimates …). */
export interface Est { label: string; periodEnd: string; low: number; avg: number; high: number; analysts: number; basis: 'adjusted' | 'gaap' | 'unknown' }

/** Sector medians copied from the stock's own Seeking Alpha pages (invest3-merged §2.6); percent units where named Pct. */
export interface LtSectorMed { asOf: string; peTtm?: number; peFwd?: number; pegFwd?: number; ltgPct?: number; nmPct?: number }

/** The checks the lessons do by hand (invest3-merged §2.6): thesis and risks in the user's words, analyses read for
 * and against, manual risk flags, and whether the chart was looked at. */
export interface LtChecklist {
  thesis?: string
  risks?: string
  articlesBull?: number
  articlesBear?: number
  countryRisk?: boolean
  cyclical?: boolean
  chartViewed?: boolean
}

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
  /** Up to LT_ESTIMATES_MAX estimate years in fiscal order (periodEnd ascending); fy1/fy2 are derived when absent. */
  estimates?: Est[]
  sectorMed?: LtSectorMed
  checklist?: LtChecklist
  sector?: string
  urls: Record<string, string>
}
export const LT_ESTIMATES_MAX = 6
export const LT_CHECKLIST_TEXT_MAX = 2000

/** The estimate years of an input set in fiscal order: estimates when given, else fy1 and fy2. */
export const inputEstimates = (i: Pick<LtInputs, 'estimates' | 'fy1' | 'fy2'>): Est[] =>
  i.estimates?.length ? i.estimates : [i.fy1, i.fy2].filter((e): e is Est => !!e)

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
  | 'multiple_default'    // second way: no exit P/E typed, the v1 midpoint was used (A)
  | 'year_too_near'       // second way: the estimate year ends less than half a year away (A)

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

/** Lesson 5's second calculator, method fy_eps_pe_disc (invest3-merged §3.2). r is a fraction (0.12); *Pct fields are
 * percent units. futureValue = epsFY × exitPe; valueToday = futureValue ÷ (1 + r)^years;
 * buyBelow = valueToday ÷ (1 + minMarginPct/100), the price at which the margin is exactly the minimum. */
export interface SecondWayResult {
  method: 'fy_eps_pe_disc'
  /** The estimate year used (Est.label) and its period end. */
  label: string
  epsFY: number
  periodEnd: string
  analysts: number
  years: number
  exitPe: number
  r: number
  futureValue: number
  valueToday: number
  marginPct: number
  buyBelow: number
  /** marginPct ≥ criteria.value.minMarginPct (40). */
  pass: boolean
  /** ValueWarning codes: few_analysts, multiple_default, wacc_fallback, year_too_near. */
  warnings: string[]
}
export type SecondWayMissing = 'price' | 'eps' | 'years' | 'multiple' | 'wacc'

/** One estimate year on the forward path: forward P/E = price ÷ that year's EPS. */
export interface ForwardPoint { label: string; pe: number; analysts: number }
/** forwardPath (invest3-merged §3.3): the years kept (≥ ignoreYearUnder analysts) against the sector forward P/E. */
export interface ForwardPath {
  kept: ForwardPoint[]
  dropped: ForwardPoint[]
  sectorFwdPe: number
  /** Some kept year among the first focusYears is at or below the sector forward P/E. */
  withinFocus: boolean
  /** Label of the first kept year at or below the sector; null when none is. */
  firstAtOrBelow: string | null
  /** 1-based index of that year among the kept ones; null when none is. */
  yearsToSector: number | null
  /** Every kept year's P/E is below the year before. */
  falling: boolean
}
/** Sector forward median above its TTM median: sector earnings expected to worsen (invest-workshop-1@1:13:43–1:13:56). */
export type SectorOutlook = 'worse' | 'not_worse'

/** Long-dated call checks (§5.2) and management checks (§5.3) of invest3-merged. */
export type OptionCheckId =
  | 'buy_only' | 'underlying_pass' | 'days_to_expiry' | 'farthest_expiry' | 'strike_not_itm' | 'strike_near' | 'potential'
  | 'eps_year_analysts' | 'risk_reward' | 'premium_share'
  | 'loss_alert' | 'expiry_soon' | 'partial'
/** loss_alert outcomes: the lesson's sell condition is met only when the user answers that something fundamental changed. */
export type OptionExitCode = 'no_alert' | 'ask_fundamental_change' | 'hold_per_lesson' | 'lesson_sell_condition_met'
/** One option rule check. mode follows RuleMode ('score' = SHOULD, 'info' = shown only); missing data gives na/unknown. */
export interface OptionCheck {
  id: OptionCheckId
  mode: RuleMode
  st: RuleStatus
  v: Record<string, number | string | boolean | null>
  /** lesson@time citations, or 'A…' for an assumption. */
  src: string
  code?: OptionExitCode
}

// ---- Pipeline rows and payloads (spec §2.1, §2.4, §3.13, §3.14) ----

export type LtIndex = 'sp500' | 'sp400' | 'sp600' | 'qqq' | 'held' | 'top10' | 'extra'
export type FactsStatus = 'due' | 'ok' | 'missing' | 'failed' | 'too_large'
/** 0 held / Top 10 / extra / QQQ top 15, 1 last pass or near, 2 the rest. */
export type LtPriority = 0 | 1 | 2

/** lt_companies row as stored (timestamps ISO strings, days YYYY-MM-DD). */
export interface LtCompanyRow {
  symbol: string
  cik: string | null
  name: string | null
  sector: string | null
  sub_industry: string | null
  sector_src: 'gics' | 'sic' | null
  sic: number | null
  indexes: LtIndex[]
  in_universe: boolean
  removed_at: string | null
  priority: LtPriority
  facts_status: FactsStatus
  facts_at: string | null
  facts_next_at: string
  facts_attempts: number
  claimed_at: string | null
  price: number | null
  price_day: string | null
  price_err_until: string | null
}
export interface LtFactsRow { symbol: string; cik: string | null; series: Series; fetched_at: string }
/** The add-on-drop check's look-back for the index high (ltTrack.marketDrop in the app, ltDigest.digestDrop in the digest):
 * both read the same window so the app's Review card and the digest agree (A: the 5-year chart the lessons show). */
export const MARKET_DROP_WINDOW_DAYS = 5 * 366

export interface LtMetricsRow { symbol: string; sector: string | null; m: LtMetrics; updated_at: string }
export interface LtPriceRow { symbol: string; day: string; close: number }
export interface LtReferenceRow { key: string; as_of: string | null; data: Record<string, unknown> }

/** long-term function modes (spec §2.4). */
export type LtMode = 'universe' | 'facts' | 'build' | 'refresh' | 'price_plan' | 'prices' | 'digest' | 'setup_check'
/** lt_jobs.job: one row per mode, plus 'metrics' (its ran_at is the app's cache version). */
export type LtJobName = LtMode | 'metrics'
export interface LtJobRow { job: LtJobName | string; ran_at: string; ok: boolean; detail: Record<string, unknown> }

/** price_plan tiers (§3.13): 0 every session, 1 last pass/near older than 2 sessions, 2 oldest price_day. */
export type PriceTier = 0 | 1 | 2
export interface PricePlanRequest { mode: 'price_plan'; budget?: number }
export interface PricePlanSymbol {
  /** App symbol (BRK.B). */
  s: string
  /** IBKR symbol (BRK B). */
  ib: string
  /** true: fewer than 250 closes stored, ask for '5 Y'; false: '10 D'. */
  hist: boolean
  tier: PriceTier
}
export interface PricePlanResponse {
  day: string
  session: { open: boolean; early: boolean; closeEt: string | null; closeIsrael: string | null }
  due: number
  /** Empty on a closed session. */
  symbols: PricePlanSymbol[]
}
/** One symbol's daily closes from the worker: bars are [YYYY-MM-DD, close]; err is an IBKR error code or text. */
export interface PricesRow { s: string; bars: [string, number][]; err?: string }
export const LT_PRICES_MAX_ROWS = 25
export interface PricesRequest { mode: 'prices'; rows: PricesRow[] }
export interface PricesResponse { ok: boolean; symbols: number; closes: number; repriced: number }

/** lt_reference 'digest_last': what the previous digest reported, to find new and dropped passes. */
export interface DigestLast { day: string; passes: string[]; status: Record<string, ScreenStatus> }
/** Everything ltDigest.buildDigest needs; the caller resolves the clock and the data (the digest stays pure). */
export interface DigestInput {
  /** ET session day and the Israel time of sending (HH:MM), passed in by the caller. */
  etDay: string
  israelTime: string
  rows: ScreenRow[]
  held: string[]
  last: DigestLast | null
  /** From 14 days before the first session of the year. */
  top10: { firstSession: string; daysLeft: number } | null
  freshness: { universe: number; facts: number; priceDay: string | null; metricsRanAt: string | null }
  /** Absolute /long-term link. */
  link: string
  /** invest3-merged §7 item 13; each optional until its producer exists. */
  options?: { s: string; label: string; pnlPct: number | null; daysToExpiry: number; itm: boolean | null }[]
  marketDrop?: { index: string; dropPct: number; steps: number; stepsLast: number; stepPct: number } | null
  trim?: { s: string; gainPct: number; pe: number }[]
}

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

/** Up to LT_ESTIMATES_MAX valid estimates, period ends strictly ascending (fiscal order). */
export const isEstimateList = (v: unknown): v is Est[] =>
  Array.isArray(v) && v.length <= LT_ESTIMATES_MAX && v.every(isEst) && v.every((e, i) => i === 0 || (v[i - 1] as Est).periodEnd < e.periodEnd)

/** P/E and PEG above 0 (P/E ≤ 10,000, PEG ≤ 1,000), LTG −99…1000%, net margin −1000…100%. */
export function isLtSectorMed(v: unknown): v is LtSectorMed {
  const o = v as LtSectorMed | null
  return !!o && typeof o === 'object' && !Array.isArray(o) && typeof o.asOf === 'string' && DAY_RE.test(o.asOf) &&
    Object.keys(o).every(k => ['asOf', 'peTtm', 'peFwd', 'pegFwd', 'ltgPct', 'nmPct'].includes(k)) &&
    optNum(o.peTtm, n => n > 0 && n <= 10000) && optNum(o.peFwd, n => n > 0 && n <= 10000) && optNum(o.pegFwd, n => n > 0 && n <= 1000) &&
    optNum(o.ltgPct, n => n > -100 && n <= 1000) && optNum(o.nmPct, n => n >= -1000 && n <= 100)
}

const optText = (x: unknown) => x === undefined || (typeof x === 'string' && x.length <= LT_CHECKLIST_TEXT_MAX)
const optCount = (x: unknown) => optNum(x, n => Number.isInteger(n) && n >= 0 && n <= 100)
const optBool = (x: unknown) => x === undefined || typeof x === 'boolean'
export function isLtChecklist(v: unknown): v is LtChecklist {
  const o = v as LtChecklist | null
  return !!o && typeof o === 'object' && !Array.isArray(o) &&
    Object.keys(o).every(k => ['thesis', 'risks', 'articlesBull', 'articlesBear', 'countryRisk', 'cyclical', 'chartViewed'].includes(k)) &&
    optText(o.thesis) && optText(o.risks) && optCount(o.articlesBull) && optCount(o.articlesBear) &&
    optBool(o.countryRisk) && optBool(o.cyclical) && optBool(o.chartViewed)
}

/** Shape and range check for stored inputs: growth −99…1000%, WACC 0–50%, multiple 0–1000, https links only. */
export function isLtInputs(v: unknown): v is LtInputs {
  const o = v as LtInputs | null
  if (!o || typeof o !== 'object' || typeof o.asOf !== 'string' || !DAY_RE.test(o.asOf)) return false
  if (!optNum(o.ttmEpsAdj, n => Math.abs(n) < 1e6) || !optNum(o.ltgPct, n => n > -100 && n <= 1000) || !optNum(o.waccPct, n => n > 0 && n <= 50) ||
    !optNum(o.multiple, n => n > 0 && n <= 1000)) return false
  if ((o.fy1 !== undefined && !isEst(o.fy1)) || (o.fy2 !== undefined && !isEst(o.fy2))) return false
  if (o.estimates !== undefined && !isEstimateList(o.estimates)) return false
  if (o.sectorMed !== undefined && !isLtSectorMed(o.sectorMed)) return false
  if (o.checklist !== undefined && !isLtChecklist(o.checklist)) return false
  if (o.sector !== undefined && (typeof o.sector !== 'string' || o.sector.length > 80)) return false
  const urls = o.urls as unknown
  return !!urls && typeof urls === 'object' && !Array.isArray(urls) && Object.keys(urls).length <= 20 &&
    Object.values(urls as Record<string, unknown>).every(u => typeof u === 'string' && u.length <= 500 && /^https:\/\/[^\s]+$/.test(u))
}
