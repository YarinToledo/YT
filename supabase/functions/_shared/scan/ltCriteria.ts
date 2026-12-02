// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Long-term rule sets. Version 1: the merged course rule set (invest2-merged §6 defaultCriteria) in the shape the
 * planner reads (final spec v1 §2.3). Version 2 (invest3-merged §2): adds invest-workshop-1/2 and lesson5-options.
 * Every stored config is normalized to the V2 shape (LtCriteria); a v1 config is lifted by upgradeV1 and keeps its
 * meaning. Pure (synced to Deno): imports only ./ltTypes and ./shareClass.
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

/** The version-1 shape. Stored v1 rows keep validating against it; readers get upgradeV1(c). */
export interface LtCriteriaV1 {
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
/** Order of the checks in invest-summary (calculator first, "to save time", @00:09–00:15); the chart follows the
 * articles as in invest-workshop-1@1:27:47–1:28:33. */
export const CHECKLIST_ORDER = ['universe', 'thesis', 'fairValue', 'estimates', 'statements', 'sectorRelative', 'valuationContext', 'ratingSites', 'articles', 'chart', 'guidance'] as const

export const LT_CRITERIA_V1: LtCriteriaV1 = {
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

// ---- Version 2 (invest3-merged §2) ----

export type ValueMethod = 'eps5y_pe_wacc' | 'fy_eps_pe_disc'
export type EstimateYearPick = 'latest_covered' | 'fy1' | 'fy2' | 'fy3'
export type EvaluationPeriod = 'year' | 'month' | 'day'

/** The version-2 shape (invest3-merged §2.2); every stored config is normalized to it. */
export interface LtCriteria extends Omit<LtCriteriaV1, 'v' | 'signals' | 'peVsSector' | 'debt' | 'value' | 'thesis' | 'portfolio' | 'options' | 'review'> {
  v: 2
  /** chart: show or link the price chart (INFO); epsRevisions is shown, with little weight. */
  signals: { momentum: boolean; epsRevisions: boolean; chart: boolean }
  /** TTM net margin ≥ the sector median (an SA median from inputs.sectorMed when fresh, else the computed one). */
  netMargin: { mode: RuleMode }
  /** SA "EPS FWD Long Term Growth (3-5Y CAGR)" ≥ the sector's. */
  ltg: { mode: RuleMode }
  /** PEG (forward P/E ÷ LTG) ≤ the sector's SA "PEG Non-GAAP (FWD)". */
  peg: { mode: RuleMode; basis: 'non_gaap_fwd' }
  /** Forward P/E per estimate year against the sector median; years with fewer analysts than ignoreYearUnder are dropped. */
  fwdPath: { mode: RuleMode; focusYears: number; ignoreYearUnder: number }
  peVsSector: LtCriteriaV1['peVsSector'] & { goodAbsolutePe: number | null }
  /** |adjusted ÷ GAAP EPS − 1| × 100 below flagPct. */
  gaapGap: { mode: RuleMode; flagPct: number }
  /** basis 'net': passes when cash + short-term investments ≥ debt, or (debt − cash − sti) ÷ cap ≤ maxDebtToCap. */
  debt: { mode: RuleMode; basis: 'gross' | 'net'; maxDebtToCap: number; flagNetDebtAboveCap: boolean; flagDebtAboveCash: boolean }
  /** method: the calculator the value rule gates on; secondWay: lesson 5's FY-EPS calculator shown beside it. */
  value: LtCriteriaV1['value'] & { method: ValueMethod; secondWay: { mode: RuleMode; epsYear: EstimateYearPick; roundYears: number | null } }
  thesis: { mode: RuleMode; requireRisks: boolean }
  /** Manual flags (checklist.countryRisk, checklist.cyclical), shown only. */
  riskFlags: { mode: RuleMode; country: boolean; cyclical: boolean }
  /** riskBands: stock share of total assets ≤ [0] conservative, ≤ [1] medium, above high. */
  portfolio: LtCriteriaV1['portfolio'] & { requireNonTech: boolean; riskBands: [number, number] | null; maxDrawdownPct: number | null }
  options: LtCriteriaV1['options'] & {
    longDated: {
      mode: RuleMode; buyOnly: boolean; requireLongTermPass: boolean; minDaysToExpiry: number; expiry: 'farthest_available' | 'any'
      minStrikeAbovePct: number; maxStrikeAbovePct: number | null; minPotentialPct: number
    }
    exit: { mode: RuleMode; lossAlertPct: number; sellOnlyOnFundamentalChange: boolean; expiryReminderDays: number | null; profitTargetPct: number | null }
    sizing: { contractsDefault: number; maxPremiumPctOfPortfolio: number | null }
  }
  review: Omit<LtCriteriaV1['review'], 'topTen'> & {
    topTen: LtCriteriaV1['review']['topTen'] & { maxPe: number | null; reequalize: 'optional' | 'yearly' | 'never' }
    trim: { mode: RuleMode; peAbove: number | null; minGainPct: number | null }
    addOnDrop: { mode: RuleMode; index: string; stepPctMin: number; stepPctMax: number }
    evaluationPeriod: EvaluationPeriod
  }
}

export const LT_CRITERIA_V2: LtCriteria = {
  v: 2,
  cap: { mode: 'gate', min: 3e8, preferredMin: 2e9, preferredMode: 'score', smallUnder: 1e9 },
  profit: { mode: 'score', maxUnprofitableWeightPct: 10 },
  prof: { mode: 'info', minGrade: 'B+', keys: ['gm', 'om', 'nm', 'roe', 'roa', 'ocfm'] },
  growth: { mode: 'info', minGrade: 'B+', keys: ['revY', 'epsY'] },
  val: { mode: 'info', minGrade: 'A-', keys: ['pe', 'ps'], weights: [2, 1] },
  quant: { mode: 'info', min: 4.5 },
  signals: { momentum: false, epsRevisions: true, chart: true },
  sector: { mode: 'score', benchmark: 'sector_median', minShareAboveMedian: 0.5, maxPeerSizeRatio: null },
  netMargin: { mode: 'score' },
  ltg: { mode: 'score' },
  peg: { mode: 'score', basis: 'non_gaap_fwd' },
  fwd: { mode: 'score', consensusOnly: true },
  fwdPath: { mode: 'info', focusYears: 2, ignoreYearUnder: 5 },
  peVsSector: { mode: 'info', preferNonGaap: true, allowPremiumIfGrowthAbove: true, goodAbsolutePe: 10 },
  gaapGap: { mode: 'score', flagPct: 20 },
  debt: { mode: 'score', basis: 'net', maxDebtToCap: 0.10, flagNetDebtAboveCap: true, flagDebtAboveCash: true },
  ocfNi: { mode: 'score', min: 0.9 },
  current: { mode: 'score', min: 1, flagAbove: null },
  quick: { mode: 'score', min: 1 },
  trend: { mode: 'score', period: 'annual_plus_ttm', minYears: 5, maxRevenueDownYears: 1, flagMarginDropPts: 1, flagYoYJumpPct: 50, positiveNetCashChange: true, buybacksArePlus: true },
  value: {
    mode: 'gate', method: 'eps5y_pe_wacc', years: 5, minMarginPct: 40, preferredMarginPct: 50, checkAt: 'mid',
    exitPe: 'midpoint_trailing_forward', conservativeDeltas: [5, 10], epsBasis: 'gaap_ttm',
    growthBasis: 'sa_eps_fwd_long_term_3_5y_cagr', discountBasis: 'wacc', marginDefinition: 'fair_over_price_minus_one',
    fallbackWaccPct: 10,
    secondWay: { mode: 'info', epsYear: 'latest_covered', roundYears: 0.1 },
  },
  analysts: { mode: 'gate', warnUnder: 5, cautionUnder: 10, cautionMode: 'score', ignoreSingle: true },
  articles: { mode: 'gate', minTotal: 4, minBullish: 2, minBearish: 2 },
  thesis: { mode: 'score', requireRisks: true },
  riskFlags: { mode: 'info', country: true, cyclical: true },
  guidance: { mode: 'info' },
  ratingSites: { mode: 'info' },
  dividend: { mode: 'info' },
  stats: { minSectorN: 8, peMax: 500, maxPriceAgeSessions: 10, scale: 'even13', saMedianMaxDays: 120 },
  portfolio: {
    etfs: [{ symbol: 'QQQ', pct: 15 }, { symbol: 'SPY', pct: 15 }, { symbol: 'IWM', pct: 10 }, { symbol: 'SMH', pct: 10 }],
    slots: 10, stockPct: 5, convictionPctMin: 6, convictionPctMax: 7, smallCapPctMin: 2.5, smallCapPctMax: 3,
    maxSectorPct: null, requireSectorSpread: true, requireNonTech: true, optionsPctMin: 15, optionsPctMax: 20,
    stockSleevePctOfTotal: null, riskBands: [30, 50], maxDrawdownPct: null, cashPct: null,
  },
  options: {
    type: 'call', moneyness: 'slightly_otm', preferFartherExpiry: true, minConvictionMovePct: 100,
    longDated: {
      mode: 'score', buyOnly: true, requireLongTermPass: true, minDaysToExpiry: 365, expiry: 'farthest_available',
      minStrikeAbovePct: 0, maxStrikeAbovePct: 15, minPotentialPct: 100,
    },
    exit: { mode: 'info', lossAlertPct: 50, sellOnlyOnFundamentalChange: true, expiryReminderDays: 30, profitTargetPct: null },
    sizing: { contractsDefault: 1, maxPremiumPctOfPortfolio: null },
  },
  review: {
    topTen: { enabled: true, monthDay: '01-01', sourceEtf: 'QQQ', count: 10, weighting: 'equal', mergeShareClasses: true, maxPe: 30, reequalize: 'optional' },
    minHoldingYears: 1, recheckEstimates: true, cadenceDays: null, stopLossPct: null, sellAtFairValue: false,
    trim: { mode: 'info', peAbove: 30, minGainPct: null },
    addOnDrop: { mode: 'info', index: 'QQQ', stepPctMin: 10, stepPctMax: 15 },
    evaluationPeriod: 'year',
  },
}
export const LT_CRITERIA_V2_BASED_ON = 'course lessons through lesson5-options (30 Jun 2024), incl. invest-workshop-1 and -2'

/** Sources of the leaves version 2 changes or adds (invest3-merged §2.4). */
const SOURCES_V2_NEW: Record<string, string> = {
  v: 'A: config format version (invest3-merged §2.1)',
  'signals.epsRevisions': 'invest-workshop-1@1:18:54–1:19:27 (INFO display only: "give it weight, not too big")',
  'signals.chart': 'invest-workshop-1@1:27:58–1:28:07 (no direction rule; momentum "is the past", invest-workshop-1@1:00:21–1:00:24)',
  'netMargin.mode': 'invest-workshop-1@0:58:45–0:59:16; invest-workshop-1@1:25:03–1:25:17; invest-workshop-1@1:34:02–1:34:12; invest-workshop-2@0:10:54–0:11:17; invest-workshop-2@1:32:38–1:33:01',
  'ltg.mode': 'invest-workshop-1@0:56:50–0:57:33; invest-workshop-1@1:14:53–1:15:11; invest-workshop-1@1:33:42–1:33:53; invest-workshop-2@0:09:16–0:10:18',
  'peg.mode': 'invest-workshop-1@0:52:44–0:55:05; invest-workshop-1@1:14:00–1:14:27; invest-workshop-1@1:33:21–1:33:31; invest-workshop-2@1:33:59–1:34:17 (score, not gate: MHO had no PEG, invest-workshop-2@0:08:55–0:09:15)',
  'peg.basis': 'invest-workshop-2@1:33:59–1:34:17 (fr 1-34-00 "PEG Non-GAAP (FWD)"); invest-workshop-1@0:52:44–0:55:05',
  'fwdPath.mode': 'invest-workshop-1@1:00:28–1:01:47; invest-workshop-1@1:09:55–1:10:43; invest-workshop-1@1:32:30–1:32:52 (info: applied inconsistently)',
  'fwdPath.focusYears': 'invest-workshop-1@1:00:28–1:01:47; invest-workshop-1@1:07:59–1:08:30',
  'fwdPath.ignoreYearUnder': 'invest-workshop-2@1:37:38–1:38:45; invest-workshop-1@1:26:13–1:26:21; lesson5-options@1:25:04–1:25:17',
  'peVsSector.goodAbsolutePe': 'invest-workshop-2@0:04:35–0:04:47 (INFO anchor)',
  'gaapGap.mode': 'invest-workshop-2@0:07:58–0:08:18; invest-workshop-2@0:25:41–0:26:31; invest-workshop-1@1:33:00–1:33:19',
  'gaapGap.flagPct': 'A; invest-workshop-2@0:25:41–0:26:31 (AAL 51.9% flagged, MHO 3.0% not); invest-workshop-1@1:33:00–1:33:19 (BABA 26.9%)',
  'debt.basis': 'invest-workshop-2@0:04:52–0:05:23 (MHO judged net of cash)',
  'debt.maxDebtToCap': 'A; growth@04:17–04:32 (4% "good"); invest-workshop-1@0:42:06–0:43:25 (AAPL 4.08%, AMZN net 6.7% acceptable); invest-workshop-2@0:21:38–0:22:19 (AAL net 323%)',
  'debt.flagDebtAboveCash': 'invest-workshop-1@0:42:21–0:42:50',
  'value.method': 'invest-summary@00:19–03:07 (unchanged primary method)',
  'value.secondWay.mode': 'lesson5-options@1:18:18–1:21:31; lesson5-options@1:22:28–1:25:04 (sheet fr 1-19-30, 1-23-30)',
  'value.secondWay.epsYear': 'A: the latest estimate year with ≥ analysts.warnUnder analysts; lesson5-options@1:24:34–1:25:17',
  'value.secondWay.roundYears': 'A: reproduces the typed 2.2 and 2.3 (fr 1-19-30, 1-23-30); lesson5-options@1:18:18–1:21:31',
  'thesis.requireRisks': 'invest-workshop-1@1:27:47–1:27:57; invest-workshop-1@1:43:33–1:43:48; invest-workshop-2@0:14:52–0:15:12',
  'riskFlags.mode': 'invest-workshop-2@1:34:46–1:36:17 (manual flags, "a personal decision")',
  'riskFlags.country': 'invest-workshop-1@1:26:43–1:27:08; invest-workshop-2@1:34:46–1:36:17',
  'riskFlags.cyclical': 'lesson5-options@1:46:56–1:49:30',
  'portfolio.requireNonTech': 'invest-workshop-2@1:46:32–1:47:07; invest-workshop-2@1:48:39–1:48:43',
  'portfolio.riskBands': 'invest-workshop-2@0:57:52–0:58:09',
  'portfolio.maxDrawdownPct': 'invest-workshop-2@1:53:10–1:53:41; invest-workshop-2@0:58:39–0:59:09 (user input)',
  'options.longDated.mode': 'lesson5-options@1:16:42–1:26:06',
  'options.longDated.buyOnly': 'lesson5-options@0:11:42–0:11:49; lesson5-options@0:57:19–0:57:46; lesson5-options@0:40:18–0:40:24',
  'options.longDated.requireLongTermPass': 'lesson5-options@1:37:08–1:37:26 (slide fr 1-16-45)',
  'options.longDated.minDaysToExpiry': 'lesson5-options@1:16:42–1:16:47 (the slide\'s "half a year", fr 1-16-45, is the looser variant)',
  'options.longDated.expiry': 'lesson5-options@1:19:45; lesson5-options@1:22:49–1:22:55; lesson5-options@1:35:33–1:35:37',
  'options.longDated.minStrikeAbovePct': 'lesson5-options@1:19:57–1:20:04; lesson5-options@1:34:19',
  'options.longDated.maxStrikeAbovePct': 'A: the observed 0–14% (MU +14.04%, AAPL +9.20%); lesson5-options@1:19:45–1:20:12; lesson5-options@1:22:49–1:23:13',
  'options.longDated.minPotentialPct': 'options-example@03:24–03:30; lesson5-options@1:24:11–1:24:16',
  'options.exit.mode': 'lesson5-options@1:51:54–1:52:37',
  'options.exit.lossAlertPct': 'lesson5-options@1:51:54–1:52:30',
  'options.exit.sellOnlyOnFundamentalChange': 'lesson5-options@1:52:16–1:52:18',
  'options.exit.expiryReminderDays': 'A; lesson5-options@0:21:38–0:21:49; lesson5-options@1:36:39–1:36:46',
  'options.exit.profitTargetPct': 'A: not taught, he holds winners; lesson5-options@1:38:57–1:39:14',
  'options.sizing.contractsDefault': 'A: observed one contract per name; lesson5-options@1:49:30–1:50:03',
  'options.sizing.maxPremiumPctOfPortfolio': 'A: not taught; lesson5-options@1:49:30–1:50:03',
  'review.topTen.maxPe': 'invest-workshop-2@0:50:41–0:51:05; invest-workshop-2@0:51:59–0:52:15',
  'review.topTen.reequalize': 'invest-workshop-2@0:54:20–0:54:33; invest-workshop-2@0:54:48–0:54:54',
  'review.trim.mode': 'invest-workshop-2@1:48:52–1:50:12',
  'review.trim.peAbove': 'A: the only P/E ceiling taught (invest-workshop-2@0:50:41–0:51:05); his "astronomical" examples were 56 and 70+ (invest-workshop-2@0:48:25–0:49:22)',
  'review.trim.minGainPct': 'invest-workshop-2@1:48:52–1:50:12 ("large gains", no number)',
  'review.addOnDrop.mode': 'invest-workshop-2@1:54:15–1:54:34',
  'review.addOnDrop.index': 'A: the Top-10 source ETF; invest-workshop-2@1:54:15–1:54:34 says only "the market"',
  'review.addOnDrop.stepPctMin': 'invest-workshop-2@1:54:15–1:54:34',
  'review.addOnDrop.stepPctMax': 'invest-workshop-2@1:54:15–1:54:34',
  'review.evaluationPeriod': 'invest-workshop-2@1:23:16–1:23:24',
}

/** Citations version 2 appends to unchanged leaves (invest3-merged §2.5). */
const SOURCES_V2_ADDED: Record<string, string> = {
  'cap.preferredMin': 'invest-workshop-1@1:36:24–1:36:29 ($2B in both screeners; W2\'s $2.5B is a screen example, invest-workshop-2@1:30:17–1:30:26)',
  'prof.mode': 'invest-workshop-1@1:36:45–1:36:57; invest-workshop-2@0:05:35–0:05:46 (not gates)',
  'growth.mode': 'invest-workshop-1@1:36:45–1:36:57; invest-workshop-2@0:05:35–0:05:46 (not gates)',
  'val.mode': 'invest-workshop-1@1:36:45–1:36:57; invest-workshop-2@0:05:35–0:05:46 (not gates)',
  'quant.mode': 'invest-workshop-1@1:36:45–1:36:57; invest-workshop-2@0:05:35–0:05:46 (not gates)',
  'signals.momentum': 'invest-workshop-1@0:59:57–1:00:24 ("this is the past")',
  'profit.maxUnprofitableWeightPct': 'invest-workshop-2@1:46:14–1:46:32 (no number; 10 stays)',
  'debt.mode': 'invest-workshop-1@0:42:06–0:43:25; invest-workshop-2@0:21:38–0:22:19 (flag, never a veto)',
  'current.mode': 'invest-workshop-1@0:34:06–0:34:48 (0.985 accepted, so a warning only)',
  'current.min': 'invest-workshop-1@0:34:06–0:34:48',
  'value.minMarginPct': 'lesson5-options@1:18:18–1:21:31 (sheet E9 40%, fr 1-19-30)',
  'value.marginDefinition': 'lesson5-options@1:18:18–1:21:31 (fr 1-19-30)',
  'value.growthBasis': 'invest-workshop-1@0:56:50–0:57:33; invest-workshop-1@1:14:53–1:15:11 (annual rate)',
  'analysts.warnUnder': 'invest-workshop-2@1:38:01–1:38:24; lesson5-options@1:25:04–1:25:17',
  'analysts.ignoreSingle': 'invest-workshop-1@1:26:13–1:26:21',
  'articles.minTotal': 'invest-workshop-1@1:28:15–1:28:33; invest-workshop-2@1:29:04–1:29:06',
  'articles.minBullish': 'invest-workshop-1@1:28:15–1:28:33; invest-workshop-2@1:29:04–1:29:06',
  'articles.minBearish': 'invest-workshop-1@1:28:15–1:28:33; invest-workshop-2@1:29:04–1:29:06',
  'thesis.mode': 'invest-workshop-1@1:27:47–1:27:57; invest-workshop-2@0:01:57–0:03:12',
  'guidance.mode': 'invest-workshop-1@0:08:50–0:10:37 (enters through forward estimates); invest-workshop-2@1:32:41–1:32:51',
  'portfolio.requireSectorSpread': 'invest-workshop-2@1:46:32–1:47:07',
  'options.moneyness': 'lesson5-options@1:19:57–1:20:04; lesson5-options@1:34:19',
  'options.preferFartherExpiry': 'lesson5-options@1:35:33–1:35:37',
  'options.minConvictionMovePct': 'lesson5-options@1:24:11–1:24:16',
  'review.minHoldingYears': 'invest-workshop-1@1:19:31–1:19:37',
  'review.topTen.weighting': 'invest-workshop-2@0:33:28–0:33:50 (10% each)',
  'review.topTen.mergeShareClasses': 'the Dec 2023 sheet counted GOOG and GOOGL separately (fr 45-30, 38-15); lesson3 (later) merges them, so it stays true',
  'review.stopLossPct': 'invest-workshop-2@1:51:57–1:52:34 (no stop for investments; "just don\'t touch")',
}

/** Source of every leaf of LT_CRITERIA_V2: the V1 sources, §2.4 for changed and new leaves, §2.5 appended. */
export const CRITERIA_SOURCES_V2: Readonly<Record<string, string>> = Object.freeze((() => {
  const out: Record<string, string> = { ...CRITERIA_SOURCES, ...SOURCES_V2_NEW }
  for (const [p, add] of Object.entries(SOURCES_V2_ADDED)) out[p] = out[p] ? `${out[p]}; ${add}` : add
  return out
})())

/** A source string marks an assumption when it starts with 'A'. */
export const isAssumptionSource = (src: string | undefined) => !!src && /^A(:|;|$)/.test(src)
/** Whether a leaf's value is an assumption; defaults to the version-2 sources (the built-in rule set). */
export const isAssumption = (path: string, sources: Readonly<Record<string, string>> = CRITERIA_SOURCES_V2) => isAssumptionSource(sources[path])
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


/** Range check for every leaf of a version-1 config (keys equal LT_CRITERIA_V1's leaf paths). */
const CHECKS_V1: Record<string, Check> = {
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

const twoPcts: Check = x => Array.isArray(x) && x.length === 2 && x.every(p => pct(p))

/** Range check for every leaf of a version-2 config: the V1 checks with v = 2, plus invest3-merged §2.2. */
const CHECKS_V2: Record<string, Check> = {
  ...CHECKS_V1,
  v: oneOf(2),
  'signals.chart': bool,
  'netMargin.mode': mode, 'ltg.mode': mode,
  'peg.mode': mode, 'peg.basis': oneOf('non_gaap_fwd'),
  'fwdPath.mode': mode, 'fwdPath.focusYears': int(1, 5), 'fwdPath.ignoreYearUnder': int(0, 100),
  'peVsSector.goodAbsolutePe': nullOr(num(1, 100)),
  'gaapGap.mode': mode, 'gaapGap.flagPct': num(1, 1000),
  'debt.basis': oneOf('gross', 'net'), 'debt.flagDebtAboveCash': bool,
  'value.method': oneOf('eps5y_pe_wacc', 'fy_eps_pe_disc'),
  'value.secondWay.mode': mode, 'value.secondWay.epsYear': oneOf('latest_covered', 'fy1', 'fy2', 'fy3'), 'value.secondWay.roundYears': nullOr(num(0.01, 1)),
  'thesis.requireRisks': bool,
  'riskFlags.mode': mode, 'riskFlags.country': bool, 'riskFlags.cyclical': bool,
  'portfolio.requireNonTech': bool, 'portfolio.riskBands': nullOr(twoPcts), 'portfolio.maxDrawdownPct': nullOr(num(1, 100)),
  'options.longDated.mode': mode, 'options.longDated.buyOnly': bool, 'options.longDated.requireLongTermPass': bool,
  'options.longDated.minDaysToExpiry': int(0, 1500), 'options.longDated.expiry': oneOf('farthest_available', 'any'),
  'options.longDated.minStrikeAbovePct': num(-50, 50), 'options.longDated.maxStrikeAbovePct': nullOr(num(0, 100)), 'options.longDated.minPotentialPct': num(0, 1000),
  'options.exit.mode': mode, 'options.exit.lossAlertPct': num(1, 100), 'options.exit.sellOnlyOnFundamentalChange': bool,
  'options.exit.expiryReminderDays': nullOr(int(1, 365)), 'options.exit.profitTargetPct': nullOr(num(1, 10000)),
  'options.sizing.contractsDefault': int(1, 100), 'options.sizing.maxPremiumPctOfPortfolio': nullOr(pct),
  'review.topTen.maxPe': nullOr(num(1, 1000)), 'review.topTen.reequalize': oneOf('optional', 'yearly', 'never'),
  'review.trim.mode': mode, 'review.trim.peAbove': nullOr(num(1, 1000)), 'review.trim.minGainPct': nullOr(num(0, 10000)),
  'review.addOnDrop.mode': mode, 'review.addOnDrop.index': isSymbol, 'review.addOnDrop.stepPctMin': num(1, 50), 'review.addOnDrop.stepPctMax': num(1, 50),
  'review.evaluationPeriod': oneOf('year', 'month', 'day'),
}

/** Rules that tie leaves together; each names the leaf it reports. The V1 rules hold for both versions. */
type Cross<C> = [string, (c: C) => boolean][]
const CROSS_V1: Cross<Omit<LtCriteriaV1, 'v'>> = [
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
const CROSS_V2: Cross<LtCriteria> = [
  ...CROSS_V1,
  ['options.longDated.maxStrikeAbovePct', c => c.options.longDated.maxStrikeAbovePct == null || c.options.longDated.maxStrikeAbovePct >= c.options.longDated.minStrikeAbovePct],
  ['review.addOnDrop.stepPctMin', c => c.review.addOnDrop.stepPctMin <= c.review.addOnDrop.stepPctMax],
  ['portfolio.riskBands', c => c.portfolio.riskBands == null || c.portfolio.riskBands[0] < c.portfolio.riskBands[1]],
]

function errorsAgainst<C>(v: Record<string, unknown>, checks: Record<string, Check>, cross: Cross<C>): string[] {
  const errors = leafPaths(v).filter(p => !(p in checks))
  for (const p of Object.keys(checks)) if (!checks[p](getPath(v, p))) errors.push(p)
  if (errors.length) return errors
  for (const [p, ok] of cross) if (!ok(v as unknown as C)) errors.push(p)
  return errors
}

/** Leaf paths that are missing, unknown or out of range; empty when the config is a valid rule set of its version
 * (v 1 → the V1 checks, v 2 → the V2 checks; any other v reports 'v'). */
export function criteriaErrors(v: unknown): string[] {
  if (!isPlainObject(v)) return ['config']
  if (v.v === 1) return errorsAgainst(v, CHECKS_V1, CROSS_V1)
  if (v.v === 2) return errorsAgainst(v, CHECKS_V2, CROSS_V2)
  return ['v']
}

export const isLtCriteriaV1 = (v: unknown): v is LtCriteriaV1 => isPlainObject(v) && v.v === 1 && criteriaErrors(v).length === 0
/** A valid version-2 config (the shape every reader uses). */
export const isLtCriteria = (v: unknown): v is LtCriteria => isPlainObject(v) && v.v === 2 && criteriaErrors(v).length === 0

/** Lifts a version-1 config to the V2 shape without changing any V1 outcome (invest3-merged §2.3): every V1 leaf is
 * copied; every new rule is off; debt stays gross; the value method stays eps5y_pe_wacc. */
export function upgradeV1(c: LtCriteriaV1): LtCriteria {
  const v2 = LT_CRITERIA_V2, o = JSON.parse(JSON.stringify(c)) as LtCriteriaV1
  return {
    ...o,
    v: 2,
    signals: { ...o.signals, chart: false },
    netMargin: { mode: 'off' },
    ltg: { mode: 'off' },
    peg: { ...v2.peg, mode: 'off' },
    fwdPath: { ...v2.fwdPath, mode: 'off' },
    peVsSector: { ...o.peVsSector, goodAbsolutePe: null },
    gaapGap: { ...v2.gaapGap, mode: 'off' },
    debt: { ...o.debt, basis: 'gross', flagDebtAboveCash: false },
    value: { ...o.value, method: 'eps5y_pe_wacc', secondWay: { ...v2.value.secondWay, mode: 'off' } },
    thesis: { ...o.thesis, requireRisks: false },
    riskFlags: { ...v2.riskFlags, mode: 'off' },
    portfolio: { ...o.portfolio, requireNonTech: false, riskBands: null, maxDrawdownPct: null },
    options: {
      ...o.options,
      longDated: { ...v2.options.longDated, mode: 'off' },
      exit: { ...v2.options.exit, mode: 'off' },
      sizing: { ...v2.options.sizing },
    },
    review: {
      ...o.review,
      topTen: { ...o.review.topTen, maxPe: null, reequalize: 'optional' },
      trim: { ...v2.review.trim, mode: 'off' },
      addOnDrop: { ...v2.review.addOnDrop, mode: 'off' },
      evaluationPeriod: 'day',
    },
  }
}

/** A stored config in the V2 shape (v1 lifted by upgradeV1), or null when it is not a valid v1 or v2 rule set. */
export function normalizeCriteria(v: unknown): LtCriteria | null {
  if (isLtCriteria(v)) return v
  if (isLtCriteriaV1(v)) return upgradeV1(v)
  return null
}

/** Leaves whose value differs between two rule sets of any version (for "diff from V1"). */
export function criteriaDiff(from: object, to: object): { path: string; from: unknown; to: unknown }[] {
  const paths = [...new Set([...leafPaths(from), ...leafPaths(to)])]
  return paths.filter(p => JSON.stringify(getPath(from, p)) !== JSON.stringify(getPath(to, p))).map(p => ({ path: p, from: getPath(from, p), to: getPath(to, p) }))
}

export interface ActiveCriteria {
  /** The lt_criteria row version in use; null = the built-in rule set. */
  version: number | null
  /** The built-in rule-set format the app ships (and uses when version is null). */
  builtIn: 1 | 2
  /** The format (config v) of the rule set in use: a stored v1 row is 1, though criteria is its upgradeV1 lift. */
  sourceFormat: 1 | 2
  criteria: LtCriteria
  /** Stored versions that failed the range checks of their format. */
  skipped: number[]
}

/** lt_criteria rows → the active rule set: the highest valid stored version wins, normalized to the V2 shape;
 * none → LT_CRITERIA_V2 (version null). Invalid stored versions are skipped and listed. */
export function activeCriteria(rows: { version: number; config: unknown }[]): ActiveCriteria {
  const skipped: number[] = []
  for (const r of [...rows].sort((a, b) => b.version - a.version)) {
    const criteria = normalizeCriteria(r.config)
    if (criteria) return { version: r.version, builtIn: 2, sourceFormat: (r.config as { v: 1 | 2 }).v, criteria, skipped }
    skipped.push(r.version)
  }
  return { version: null, builtIn: 2, sourceFormat: 2, criteria: LT_CRITERIA_V2, skipped }
}
