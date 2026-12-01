// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Long-term rule set, version 1: the merged course rule set (invest2-merged §6 defaultCriteria) in the shape the
 * planner reads (final spec v1 §2.3). Pure (synced to Deno): imports only ./ltTypes and ./shareClass.
 * Levels: MUST → mode 'gate', SHOULD → 'score', INFO → 'info'; 'off' disables a rule.
 * Every leaf has a source in CRITERIA_SOURCES: lesson@mm:ss citations (video-tools/out/<lesson>.f136/transcript.txt),
 * or 'A' for an assumption (planner calibration, not stated in the lessons). Assumptions are re-checked after
 * invest-workshop-1/2; changes ship as LT_CRITERIA_V2 and old versions keep their meaning.
 * These are rule checks from the lessons, not recommendations. */
import type { Grade, RuleMode } from './ltTypes.ts'
import { GRADES } from './ltTypes.ts'
import { isSymbol } from './shareClass.ts'

export type ProfKey = 'gm' | 'om' | 'nm' | 'ocfm' | 'roe' | 'roa'
export type GrowthKey = 'revY' | 'revQ' | 'epsY' | 'fcfY'
export type ValKey = 'pe' | 'ps'
export type CheckAt = 'low' | 'mid' | 'high'
export const PROF_KEYS: readonly ProfKey[] = ['gm', 'om', 'nm', 'ocfm', 'roe', 'roa']
export const GROWTH_KEYS: readonly GrowthKey[] = ['revY', 'revQ', 'epsY', 'fcfY']
export const VAL_KEYS: readonly ValKey[] = ['pe', 'ps']

export interface LtCriteria {
  v: 1
  /** min is the MUST floor (~$300M); preferredMin the SHOULD line ($2B); smallUnder sizes a name smaller ($1B). */
  cap: { mode: RuleMode; min: number; preferredMin: number; preferredMode: RuleMode; smallUnder: number }
  /** Net income > 0; unprofitable names at most maxUnprofitableWeightPct of the stock slots. */
  profit: { mode: RuleMode; maxUnprofitableWeightPct: number }
  /** Emulated SA grades (sector-relative). The course uses them to filter, not as gates. */
  prof: { mode: RuleMode; minGrade: Grade; keys: ProfKey[] }
  growth: { mode: RuleMode; minGrade: Grade; keys: GrowthKey[] }
  val: { mode: RuleMode; minGrade: Grade; keys: ValKey[]; weights: number[] }
  quant: { mode: RuleMode; min: number }
  /** false = never read (momentum and EPS revisions are ignored in the lessons). */
  signals: { momentum: boolean; epsRevisions: boolean }
  /** Share of prof.keys ∪ growth.keys that beat the sector median. */
  sector: { mode: RuleMode; benchmark: 'sector_median'; minShareAboveMedian: number; maxPeerSizeRatio: number | null }
  /** Forward P/E falls year by year (FY1 EPS above TTM EPS, FY2 above FY1). */
  fwd: { mode: RuleMode; consensusOnly: boolean }
  peVsSector: { mode: RuleMode; preferNonGaap: boolean; allowPremiumIfGrowthAbove: boolean }
  /** Passes when cash + short-term investments ≥ debt, or debt ÷ market cap ≤ maxDebtToCap. Never a veto. */
  debt: { mode: RuleMode; maxDebtToCap: number; flagNetDebtAboveCap: boolean }
  ocfNi: { mode: RuleMode; min: number }
  current: { mode: RuleMode; min: number; flagAbove: number | null }
  quick: { mode: RuleMode; min: number }
  /** Income-statement and cash-flow trend checks over annual years + TTM. */
  trend: { mode: RuleMode; period: 'annual_plus_ttm'; minYears: number; maxRevenueDownYears: number; flagMarginDropPts: number; flagYoYJumpPct: number; positiveNetCashChange: boolean; buybacksArePlus: boolean }
  /** The course calculator (ltValue): FV = EPS·(1+g)^years·exitPE ÷ (1+WACC)^years; margin = FV ÷ price − 1. */
  value: {
    mode: RuleMode; years: number; minMarginPct: number; preferredMarginPct: number; checkAt: CheckAt
    exitPe: 'midpoint_trailing_forward'; conservativeDeltas: number[]; epsBasis: 'gaap_ttm' | 'adjusted_if_given'
    growthBasis: 'sa_eps_fwd_long_term_3_5y_cagr'; discountBasis: 'wacc'; marginDefinition: 'fair_over_price_minus_one'
    fallbackWaccPct: number | null
  }
  /** Analysts on the estimate year used: under warnUnder fails (MUST), under cautionUnder is a SHOULD. */
  analysts: { mode: RuleMode; warnUnder: number; cautionUnder: number; cautionMode: RuleMode; ignoreSingle: boolean }
  /** Manual checklist: analyses read, with both views. */
  articles: { mode: RuleMode; minTotal: number; minBullish: number; minBearish: number }
  thesis: { mode: RuleMode }
  guidance: { mode: RuleMode }
  ratingSites: { mode: RuleMode }
  dividend: { mode: RuleMode }
  /** Sector statistics for the emulated grades (spec §3.5). */
  stats: { minSectorN: number; peMax: number; maxPriceAgeSessions: number; scale: 'even13'; saMedianMaxDays: number }
  /** Lesson ranges for the allocation. The weights the plan uses live in prefs.allocModel (allocation.ts). */
  portfolio: {
    etfs: { symbol: string; pct: number }[]; slots: number; stockPct: number
    convictionPctMin: number; convictionPctMax: number; smallCapPctMin: number; smallCapPctMax: number
    maxSectorPct: number | null; requireSectorSpread: boolean; optionsPctMin: number; optionsPctMax: number
    stockSleevePctOfTotal: number | null; cashPct: number | null
  }
  options: { type: 'call' | 'put'; moneyness: 'slightly_otm' | 'atm' | 'itm'; preferFartherExpiry: boolean; minConvictionMovePct: number }
  review: {
    topTen: { enabled: boolean; monthDay: string; sourceEtf: string; count: number; weighting: 'equal' | 'cap'; mergeShareClasses: boolean }
    minHoldingYears: number; recheckEstimates: boolean; cadenceDays: number | null; stopLossPct: number | null; sellAtFairValue: boolean
  }
}

export const LT_CRITERIA_BASED_ON = 'course lessons through invest-summary and lesson3-strategies; invest-workshop-1 and -2 pending'
/** Order of the checks in invest-summary (calculator first, "to save time", @00:09–00:15). */
export const CHECKLIST_ORDER = ['universe', 'thesis', 'fairValue', 'estimates', 'statements', 'sectorRelative', 'valuationContext', 'ratingSites', 'articles', 'guidance'] as const

export const LT_CRITERIA_V1: LtCriteria = {
  v: 1,
  cap: { mode: 'gate', min: 3e8, preferredMin: 2e9, preferredMode: 'score', smallUnder: 1e9 },
  profit: { mode: 'score', maxUnprofitableWeightPct: 10 },
  prof: { mode: 'info', minGrade: 'B+', keys: ['gm', 'om', 'nm', 'roe', 'roa', 'ocfm'] },
  growth: { mode: 'info', minGrade: 'B+', keys: ['revY', 'epsY'] },
  val: { mode: 'info', minGrade: 'A-', keys: ['pe', 'ps'], weights: [2, 1] },
  quant: { mode: 'info', min: 4.5 },
  signals: { momentum: false, epsRevisions: false },
  sector: { mode: 'score', benchmark: 'sector_median', minShareAboveMedian: 0.5, maxPeerSizeRatio: null },
  fwd: { mode: 'score', consensusOnly: true },
  peVsSector: { mode: 'info', preferNonGaap: true, allowPremiumIfGrowthAbove: true },
  debt: { mode: 'score', maxDebtToCap: 0.04, flagNetDebtAboveCap: true },
  ocfNi: { mode: 'score', min: 0.9 },
  current: { mode: 'score', min: 1, flagAbove: null },
  quick: { mode: 'score', min: 1 },
  trend: { mode: 'score', period: 'annual_plus_ttm', minYears: 5, maxRevenueDownYears: 1, flagMarginDropPts: 1, flagYoYJumpPct: 50, positiveNetCashChange: true, buybacksArePlus: true },
  value: {
    mode: 'gate', years: 5, minMarginPct: 40, preferredMarginPct: 50, checkAt: 'mid',
    exitPe: 'midpoint_trailing_forward', conservativeDeltas: [5, 10], epsBasis: 'gaap_ttm',
    growthBasis: 'sa_eps_fwd_long_term_3_5y_cagr', discountBasis: 'wacc', marginDefinition: 'fair_over_price_minus_one',
    fallbackWaccPct: 10,
  },
  analysts: { mode: 'gate', warnUnder: 5, cautionUnder: 10, cautionMode: 'score', ignoreSingle: true },
  articles: { mode: 'gate', minTotal: 4, minBullish: 2, minBearish: 2 },
  thesis: { mode: 'score' },
  guidance: { mode: 'info' },
  ratingSites: { mode: 'info' },
  dividend: { mode: 'info' },
  stats: { minSectorN: 8, peMax: 500, maxPriceAgeSessions: 10, scale: 'even13', saMedianMaxDays: 120 },
  portfolio: {
    etfs: [{ symbol: 'QQQ', pct: 15 }, { symbol: 'SPY', pct: 15 }, { symbol: 'IWM', pct: 10 }, { symbol: 'SMH', pct: 10 }],
    slots: 10, stockPct: 5, convictionPctMin: 6, convictionPctMax: 7, smallCapPctMin: 2.5, smallCapPctMax: 3,
    maxSectorPct: null, requireSectorSpread: true, optionsPctMin: 15, optionsPctMax: 20,
    stockSleevePctOfTotal: null, cashPct: null,
  },
  options: { type: 'call', moneyness: 'slightly_otm', preferFartherExpiry: true, minConvictionMovePct: 100 },
  review: {
    topTen: { enabled: true, monthDay: '01-01', sourceEtf: 'QQQ', count: 10, weighting: 'equal', mergeShareClasses: true },
    minHoldingYears: 1, recheckEstimates: true, cadenceDays: null, stopLossPct: null, sellAtFairValue: false,
  },
}

/** Source of every leaf of LT_CRITERIA_V1: citations, or 'A' (assumption) optionally followed by '; ' and the
 * citations it leans on. */
export const CRITERIA_SOURCES: Readonly<Record<string, string>> = Object.freeze({
  v: 'A: config format version (spec §2.3)',
  'cap.mode': 'find-stocks-1@01:17; find-stocks-1@10:12; find-stocks-2@01:27–01:49; opra-2@02:49',
  'cap.min': 'find-stocks-1@01:17; find-stocks-1@10:12; opra-2@02:49',
  'cap.preferredMin': 'find-stocks-1@02:12–02:30; find-stocks-2@01:27–01:49',
  'cap.preferredMode': 'find-stocks-2@01:27–01:49',
  'cap.smallUnder': 'risk-diversification@02:54–03:11',
  'profit.mode': 'find-stocks-2@01:50–03:45',
  'profit.maxUnprofitableWeightPct': 'find-stocks-2@01:50–03:45',
  'prof.mode': 'find-stocks-1@02:40–04:04; invest-summary frames 08-30, 13-15 (NVDA analysed with Valuation F)',
  'prof.minGrade': 'find-stocks-1@02:40–04:04',
  'prof.keys': 'A: ocfm stands in for levered FCF margin; profitability@10:14–10:39; profitability@12:15; invest-edu@21:47; opra-1@05:58–06:24',
  'growth.mode': 'find-stocks-1@02:40–04:04; invest-summary frames 08-30, 13-15',
  'growth.minGrade': 'find-stocks-1@02:40–04:04',
  'growth.keys': 'A: forward revenue growth has no data source yet; growth@02:18–02:40; opra-1@05:41',
  'val.mode': 'find-stocks-1@02:40–04:04; invest-summary frames 08-30, 13-15',
  'val.minGrade': 'find-stocks-1@03:08–03:34',
  'val.keys': 'find-stocks-1@03:08–03:34; find-stocks-2@10:29–10:48',
  'val.weights': 'A',
  'quant.mode': 'find-stocks-1@02:40–04:04; opra-2@09:32',
  'quant.min': 'find-stocks-1@02:40–04:04',
  'signals.momentum': 'find-stocks-1@04:04–04:23; opra-1@06:37; growth@05:23–05:47',
  'signals.epsRevisions': 'find-stocks-1@04:04–04:23',
  'sector.mode': 'profitability@10:14–10:39; growth@02:18–02:40; opra-1@05:41',
  'sector.benchmark': 'profitability@10:14–10:39; growth@02:18–02:40',
  'sector.minShareAboveMedian': 'A',
  'sector.maxPeerSizeRatio': 'financial-reports@25:51–26:12',
  'fwd.mode': 'future-earnings@02:12–02:45; invest-edu@30:41–32:17; opra-1@03:08–03:20',
  'fwd.consensusOnly': 'A; future-earnings@01:24–01:55',
  'peVsSector.mode': 'invest-summary@08:35–09:57; opra-1@04:56–05:03',
  'peVsSector.preferNonGaap': 'invest-summary@08:35–09:31',
  'peVsSector.allowPremiumIfGrowthAbove': 'invest-summary@08:35–09:57',
  'debt.mode': 'invest-summary@10:04–10:29; opra-2@02:37–02:49',
  'debt.maxDebtToCap': 'growth@03:50–04:32',
  'debt.flagNetDebtAboveCap': 'invest-summary@15:30–16:31',
  'ocfNi.mode': 'opra-2@05:53–07:02; invest-summary@06:19–08:13; financial-reports@19:00–20:25',
  'ocfNi.min': 'A; invest-summary@06:55–07:10 (NVDA 0.94 accepted)',
  'current.mode': 'financial-reports@27:47–28:01',
  'current.min': 'financial-reports@27:47–28:01',
  'current.flagAbove': 'financial-reports@15:02–15:21 (too much cash is a flag, no number given)',
  'quick.mode': 'financial-reports@28:28–28:52',
  'quick.min': 'financial-reports@28:28–28:52',
  'trend.mode': 'invest-summary@03:42–04:55; profitability@11:34–12:06',
  'trend.period': 'invest-summary@03:42–04:55',
  'trend.minYears': 'A; invest-summary@03:42–04:55',
  'trend.maxRevenueDownYears': 'invest-summary@03:42–04:55',
  'trend.flagMarginDropPts': 'A; invest-edu@06:45–08:07; profitability@04:05–04:35',
  'trend.flagYoYJumpPct': 'A; invest-edu@08:12–09:37; financial-reports@20:42–20:59',
  'trend.positiveNetCashChange': 'invest-summary@06:19–08:13',
  'trend.buybacksArePlus': 'opra-2@07:45–08:14',
  'value.mode': 'invest-summary@02:27–02:31; invest-summary@03:01',
  'value.years': 'invest-summary@00:19–03:07',
  'value.minMarginPct': 'invest-summary@02:27–02:36',
  'value.preferredMarginPct': 'invest-summary@02:27–02:31',
  'value.checkAt': 'invest-summary@01:31–01:52',
  'value.exitPe': 'invest-summary@01:31–01:52; invest-summary@01:36–02:25',
  'value.conservativeDeltas': 'invest-summary@01:36–02:25',
  'value.epsBasis': 'A: inferred from EPS 11.93 (NVDA FY2024 GAAP diluted); invest-summary@08:35–09:31 prefers non-GAAP for P/E',
  'value.growthBasis': 'invest-summary@00:48–01:01',
  'value.discountBasis': 'invest-summary@01:09–01:26',
  'value.marginDefinition': 'invest-summary@02:27–02:36',
  'value.fallbackWaccPct': 'A; invest-summary@01:09–01:26 (10.17% on screen)',
  'analysts.mode': 'future-earnings@01:24–01:55; invest-summary@17:25–17:34',
  'analysts.warnUnder': 'future-earnings@01:24–01:55; invest-summary@17:25–17:34',
  'analysts.cautionUnder': 'future-earnings@01:24–01:55; invest-summary@17:25–17:34',
  'analysts.cautionMode': 'future-earnings@01:24–01:55',
  'analysts.ignoreSingle': 'future-earnings@01:24–01:55',
  'articles.mode': 'invest-summary@13:37–13:44',
  'articles.minTotal': 'invest-summary@13:37–13:44 (invest-edu@19:41 said 5)',
  'articles.minBullish': 'invest-summary@13:37–13:44',
  'articles.minBearish': 'invest-summary@13:37–13:44',
  'thesis.mode': 'invest-edu@00:00–01:57',
  'guidance.mode': 'financial-reports@01:45–02:37',
  'ratingSites.mode': 'invest-edu@26:57–27:17',
  'dividend.mode': 'opra-2@03:02; growth@03:28–05:10',
  'stats.minSectorN': 'A',
  'stats.peMax': 'A',
  'stats.maxPriceAgeSessions': 'A',
  'stats.scale': 'A',
  'stats.saMedianMaxDays': 'A',
  'portfolio.etfs': 'risk-diversification@01:03–02:29',
  'portfolio.slots': 'risk-diversification@01:03–02:29',
  'portfolio.stockPct': 'risk-diversification@01:03–02:29',
  'portfolio.convictionPctMin': 'risk-diversification@02:41–02:52',
  'portfolio.convictionPctMax': 'risk-diversification@02:41–02:52',
  'portfolio.smallCapPctMin': 'risk-diversification@02:54–03:11',
  'portfolio.smallCapPctMax': 'risk-diversification@02:54–03:11',
  'portfolio.maxSectorPct': 'risk-diversification@04:11–04:32 (spread required, no cap given)',
  'portfolio.requireSectorSpread': 'risk-diversification@04:11–04:32',
  'portfolio.optionsPctMin': 'risk-diversification@04:34–05:21',
  'portfolio.optionsPctMax': 'risk-diversification@04:34–05:21',
  'portfolio.stockSleevePctOfTotal': 'risk-diversification@00:07–00:55 (personal, no number)',
  'portfolio.cashPct': 'A: no cash rule in the lessons',
  'options.type': 'risk-diversification@04:34–05:21',
  'options.moneyness': 'risk-diversification@04:34–05:21',
  'options.preferFartherExpiry': 'opra-2@00:51–01:10',
  'options.minConvictionMovePct': 'options-example@03:24–03:30',
  'review.topTen.enabled': 'top10@04:06–04:37',
  'review.topTen.monthDay': 'top10@04:06–04:37; top10@06:01–06:11',
  'review.topTen.sourceEtf': 'top10@04:06–04:37',
  'review.topTen.count': 'top10@04:06–04:37',
  'review.topTen.weighting': 'lesson3-strategies@1:13:54–1:14:47',
  'review.topTen.mergeShareClasses': 'top10@09:13–09:17; lesson3-strategies@1:13:54–1:14:47',
  'review.minHoldingYears': 'invest-edu@34:46',
  'review.recheckEstimates': 'future-earnings@01:11',
  'review.cadenceDays': 'A: no review cadence in the lessons',
  'review.stopLossPct': 'A: no stop-loss rule in the lessons',
  'review.sellAtFairValue': 'A: never stated in the lessons',
})

/** A source string marks an assumption when it starts with 'A'. */
export const isAssumptionSource = (src: string | undefined) => !!src && /^A(:|;|$)/.test(src)
export const isAssumption = (path: string) => isAssumptionSource(CRITERIA_SOURCES[path])
/** A citation looks like lesson@m:ss or lesson@h:mm:ss. */
export const CITATION_RE = /[a-z][a-z0-9-]*@\d{1,2}:\d{2}(:\d{2})?/

// ---- Paths ----

const isPlainObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

/** Leaf paths of a config: arrays, primitives and null are leaves. */
export function leafPaths(o: unknown, prefix = ''): string[] {
  if (!isPlainObject(o)) return prefix ? [prefix] : []
  const out: string[] = []
  for (const k of Object.keys(o)) out.push(...leafPaths(o[k], prefix ? `${prefix}.${k}` : k))
  return out
}

export function getPath(o: unknown, path: string): unknown {
  let cur: unknown = o
  for (const k of path.split('.')) { if (!isPlainObject(cur)) return undefined; cur = cur[k] }
  return cur
}

// ---- Validation ----

type Check = (x: unknown) => boolean
const MODES = ['gate', 'score', 'info', 'off']
const mode: Check = x => typeof x === 'string' && MODES.includes(x)
const num = (lo: number, hi: number): Check => x => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi
const int = (lo: number, hi: number): Check => x => num(lo, hi)(x) && Number.isInteger(x)
const bool: Check = x => typeof x === 'boolean'
const nullOr = (c: Check): Check => x => x === null || c(x)
const oneOf = (...vals: unknown[]): Check => x => vals.includes(x)
const grade: Check = x => typeof x === 'string' && (GRADES as readonly string[]).includes(x)
const keyList = (allowed: readonly string[]): Check => x =>
  Array.isArray(x) && x.length > 0 && new Set(x).size === x.length && x.every(k => typeof k === 'string' && allowed.includes(k))
const pct = num(0, 100)
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const monthDay: Check = x => {
  if (typeof x !== 'string' || !/^\d{2}-\d{2}$/.test(x)) return false
  const m = Number(x.slice(0, 2)), d = Number(x.slice(3))
  return m >= 1 && m <= 12 && d >= 1 && d <= MONTH_DAYS[m - 1]
}
const etfList: Check = x => Array.isArray(x) && x.length <= 12 &&
  x.every(e => isPlainObject(e) && Object.keys(e).length === 2 && isSymbol(e.symbol) && pct(e.pct)) &&
  new Set(x.map(e => (e as { symbol: string }).symbol)).size === x.length

/** Range check for every leaf (keys equal LT_CRITERIA_V1's leaf paths). */
const CHECKS: Record<string, Check> = {
  v: oneOf(1),
  'cap.mode': mode, 'cap.min': num(0, 1e13), 'cap.preferredMin': num(0, 1e13), 'cap.preferredMode': mode, 'cap.smallUnder': num(0, 1e13),
  'profit.mode': mode, 'profit.maxUnprofitableWeightPct': pct,
  'prof.mode': mode, 'prof.minGrade': grade, 'prof.keys': keyList(PROF_KEYS),
  'growth.mode': mode, 'growth.minGrade': grade, 'growth.keys': keyList(GROWTH_KEYS),
  'val.mode': mode, 'val.minGrade': grade, 'val.keys': keyList(VAL_KEYS),
  'val.weights': x => Array.isArray(x) && x.length > 0 && x.every(w => num(0.01, 10)(w)),
  'quant.mode': mode, 'quant.min': num(1, 5),
  'signals.momentum': bool, 'signals.epsRevisions': bool,
  'sector.mode': mode, 'sector.benchmark': oneOf('sector_median'), 'sector.minShareAboveMedian': num(0, 1), 'sector.maxPeerSizeRatio': nullOr(num(1, 1000)),
  'fwd.mode': mode, 'fwd.consensusOnly': bool,
  'peVsSector.mode': mode, 'peVsSector.preferNonGaap': bool, 'peVsSector.allowPremiumIfGrowthAbove': bool,
  'debt.mode': mode, 'debt.maxDebtToCap': num(0, 10), 'debt.flagNetDebtAboveCap': bool,
  'ocfNi.mode': mode, 'ocfNi.min': num(0, 10),
  'current.mode': mode, 'current.min': num(0, 20), 'current.flagAbove': nullOr(num(0, 100)),
  'quick.mode': mode, 'quick.min': num(0, 20),
  'trend.mode': mode, 'trend.period': oneOf('annual_plus_ttm'), 'trend.minYears': int(1, 10), 'trend.maxRevenueDownYears': int(0, 10),
  'trend.flagMarginDropPts': num(0, 100), 'trend.flagYoYJumpPct': num(0, 1000), 'trend.positiveNetCashChange': bool, 'trend.buybacksArePlus': bool,
  'value.mode': mode, 'value.years': int(1, 30), 'value.minMarginPct': num(0, 1000), 'value.preferredMarginPct': num(0, 1000),
  'value.checkAt': oneOf('low', 'mid', 'high'), 'value.exitPe': oneOf('midpoint_trailing_forward'),
  'value.conservativeDeltas': x => Array.isArray(x) && x.length <= 5 && x.every(d => num(0, 100)(d)),
  'value.epsBasis': oneOf('gaap_ttm', 'adjusted_if_given'), 'value.growthBasis': oneOf('sa_eps_fwd_long_term_3_5y_cagr'),
  'value.discountBasis': oneOf('wacc'), 'value.marginDefinition': oneOf('fair_over_price_minus_one'), 'value.fallbackWaccPct': nullOr(num(1, 50)),
  'analysts.mode': mode, 'analysts.warnUnder': int(0, 100), 'analysts.cautionUnder': int(0, 100), 'analysts.cautionMode': mode, 'analysts.ignoreSingle': bool,
  'articles.mode': mode, 'articles.minTotal': int(0, 50), 'articles.minBullish': int(0, 50), 'articles.minBearish': int(0, 50),
  'thesis.mode': mode, 'guidance.mode': mode, 'ratingSites.mode': mode, 'dividend.mode': mode,
  'stats.minSectorN': int(1, 500), 'stats.peMax': num(1, 10000), 'stats.maxPriceAgeSessions': int(1, 250), 'stats.scale': oneOf('even13'),
  'stats.saMedianMaxDays': int(1, 3650),
  'portfolio.etfs': etfList, 'portfolio.slots': int(0, 50), 'portfolio.stockPct': pct,
  'portfolio.convictionPctMin': pct, 'portfolio.convictionPctMax': pct, 'portfolio.smallCapPctMin': pct, 'portfolio.smallCapPctMax': pct,
  'portfolio.maxSectorPct': nullOr(num(1, 100)), 'portfolio.requireSectorSpread': bool, 'portfolio.optionsPctMin': pct, 'portfolio.optionsPctMax': pct,
  'portfolio.stockSleevePctOfTotal': nullOr(pct), 'portfolio.cashPct': nullOr(pct),
  'options.type': oneOf('call', 'put'), 'options.moneyness': oneOf('slightly_otm', 'atm', 'itm'), 'options.preferFartherExpiry': bool,
  'options.minConvictionMovePct': num(0, 1000),
  'review.topTen.enabled': bool, 'review.topTen.monthDay': monthDay, 'review.topTen.sourceEtf': isSymbol, 'review.topTen.count': int(1, 100),
  'review.topTen.weighting': oneOf('equal', 'cap'), 'review.topTen.mergeShareClasses': bool,
  'review.minHoldingYears': num(0, 50), 'review.recheckEstimates': bool, 'review.cadenceDays': nullOr(int(1, 3650)),
  'review.stopLossPct': nullOr(num(0.1, 100)), 'review.sellAtFairValue': bool,
}

/** Rules that tie leaves together; each names the leaf it reports. */
const CROSS: [string, (c: LtCriteria) => boolean][] = [
  ['cap.preferredMin', c => c.cap.preferredMin >= c.cap.min],
  ['val.weights', c => c.val.weights.length === c.val.keys.length],
  ['value.preferredMarginPct', c => c.value.preferredMarginPct >= c.value.minMarginPct],
  ['analysts.cautionUnder', c => c.analysts.cautionUnder >= c.analysts.warnUnder],
  ['articles.minTotal', c => c.articles.minBullish + c.articles.minBearish <= c.articles.minTotal],
  ['current.flagAbove', c => c.current.flagAbove == null || c.current.flagAbove > c.current.min],
  ['portfolio.convictionPctMax', c => c.portfolio.convictionPctMin <= c.portfolio.convictionPctMax],
  ['portfolio.smallCapPctMax', c => c.portfolio.smallCapPctMin <= c.portfolio.smallCapPctMax],
  ['portfolio.optionsPctMax', c => c.portfolio.optionsPctMin <= c.portfolio.optionsPctMax],
  ['portfolio.stockPct', c => c.portfolio.etfs.reduce((s, e) => s + e.pct, 0) + c.portfolio.slots * c.portfolio.stockPct <= 100 + 1e-9],
]

/** Leaf paths that are missing, unknown or out of range; empty when the config is a valid version-1 rule set. */
export function criteriaErrors(v: unknown): string[] {
  if (!isPlainObject(v)) return ['config']
  const want = Object.keys(CHECKS), have = leafPaths(v)
  const errors = have.filter(p => !(p in CHECKS))
  for (const p of want) if (!CHECKS[p](getPath(v, p))) errors.push(p)
  if (errors.length) return errors
  for (const [p, ok] of CROSS) if (!ok(v as unknown as LtCriteria)) errors.push(p)
  return errors
}

export const isLtCriteria = (v: unknown): v is LtCriteria => criteriaErrors(v).length === 0

/** Leaves whose value differs between two rule sets (for "diff from V1"). */
export function criteriaDiff(from: LtCriteria, to: LtCriteria): { path: string; from: unknown; to: unknown }[] {
  const paths = [...new Set([...leafPaths(from), ...leafPaths(to)])]
  return paths.filter(p => JSON.stringify(getPath(from, p)) !== JSON.stringify(getPath(to, p))).map(p => ({ path: p, from: getPath(from, p), to: getPath(to, p) }))
}

/** lt_criteria rows → the active rule set: the highest valid version wins; none → LT_CRITERIA_V1 (version null).
 * Invalid stored versions are skipped and listed. */
export function activeCriteria(rows: { version: number; config: unknown }[]): { version: number | null; criteria: LtCriteria; skipped: number[] } {
  const skipped: number[] = []
  for (const r of [...rows].sort((a, b) => b.version - a.version)) {
    if (isLtCriteria(r.config)) return { version: r.version, criteria: r.config, skipped }
    skipped.push(r.version)
  }
  return { version: null, criteria: LT_CRITERIA_V1, skipped }
}
