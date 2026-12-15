/** What the stock tab shows for the industry tags (damodaran-additions-spec §ב): bank / insurance with ROE, the
 * average ROE, P/BV and a justified P/BV (§ב.2), and the cyclical tag with a normalized EPS (§ב.3 v5). Information
 * only: no rule reads any of it, and the manual `cyclical` mark stays the only input of riskFlags. Site only. */
import { cyclicalShown, pbv } from './ltIndustry'
import type { LtIndustry, Num } from './ltTypes'

/** S9–S12 (debt, OCF/NI, current, quick): next to them a bank or an insurer gets a note, the result unchanged (§ב.2). */
export const FIN_RULE_IDS: readonly string[] = ['debt', 'ocfNi', 'current', 'quick']

export type NormView = { shown: true; eps: number; nmAvg: number; n: number } | { shown: false; why: 'few_years' | 'not_profitable' | 'no_data' }
export interface IndustryView {
  fin: LtIndustry['fin']
  bankLike: boolean
  /** The cyclical tag shown: the manual mark when set, else the automatic one. */
  cyc: { cyclical: boolean; src: 'manual' | 'auto' }
  /** Manual "not cyclical" over an automatic cyclical tag: shown as such (§ב.1 tests). */
  manualOff: boolean
  roe: Num
  roeAvg: Num
  roeAvgN: number
  pbv: Num
  /** null when the cyclical tag is off: EPSnorm is computed for every stock but shown only under the tag. */
  norm: NormView | null
}

const ok = (x: Num | undefined): x is number => typeof x === 'number' && Number.isFinite(x)

export function industryView(ind: LtIndustry, manual: boolean | null | undefined, cap: Num): IndustryView {
  const cyc = cyclicalShown(manual, ind.cycAuto)
  const bankLike = ind.fin === 'bank' || ind.fin === 'insurance'
  let norm: NormView | null = null
  if (cyc.cyclical) {
    norm = ok(ind.epsNorm) && ok(ind.nmAvg) && ind.nmAvg > 0
      ? { shown: true, eps: ind.epsNorm, nmAvg: ind.nmAvg, n: ind.epsNormN }
      : { shown: false, why: ind.epsNormWhy === 'few_years' || ind.epsNormWhy === 'not_profitable' ? ind.epsNormWhy : 'no_data' }
  }
  return {
    fin: ind.fin, bankLike, cyc, manualOff: manual === false && ind.cycAuto,
    roe: ind.roe, roeAvg: ind.roeAvg, roeAvgN: ind.roeAvgN,
    pbv: bankLike ? pbv({ cap, ind }) : null,
    norm,
  }
}

export const FIN_TEXT = { bank: 'Bank', insurance: 'Insurance', 'financial-other': 'Financial, not a bank or an insurer' } as const
export const NORM_WHY_TEXT = {
  not_profitable: 'Not defined: the company is not profitable on average across the cycle.',
  few_years: 'Fewer than 3 years with material revenue.',
  no_data: 'Not computed: no revenue or share count for it.',
} as const
export const INDUSTRY_TEXT = {
  title: 'Industry tags (information only)',
  cyclical: 'Cyclical',
  byIndustry: 'by industry',
  byHand: 'marked by hand',
  manualOff: 'Marked by hand: not cyclical',
  roe: 'ROE',
  roeAvg: 'Average ROE',
  roeYears: '{n} years; Damodaran: 5',
  pbv: 'P/BV',
  pbvJust: 'Justified P/BV',
  pbvJustF: '(ROE − g) ÷ (ke − g)',
  ke: 'Cost of equity, ke (%)',
  keHint: 'Type a ke to compute it: there is no default.',
  keLow: 'ke must be above g.',
  tier1: 'Tier 1',
  tier1Na: 'Not available in the SEC data we read',
  finNote: 'For banks and insurers, debt, OCF/NI and the liquidity ratios (S9–S12) do not apply: debt is their raw material. The results are unchanged (Damodaran, LB-10).',
  ruleNote: 'Not relevant for banks and insurers: debt is their raw material (Damodaran, LB-10).',
  epsNorm: 'Normalized EPS',
  epsNormHow: 'average net margin {m} over {n} fiscal years × TTM revenue ÷ shares',
  valueAtNorm: 'Value at the normalized EPS',
  valueAtNormHow: 'The course calculator with the normalized EPS instead of today’s EPS (same g, r, exit P/E and years).',
  noRule: 'No rule reads it, and it is not part of G2.',
} as const

/** The English keys the card and the S9–S12 note show, for the Hebrew test. */
export const INDUSTRY_KEYS: readonly string[] = [...Object.values(FIN_TEXT), ...Object.values(NORM_WHY_TEXT), ...Object.values(INDUSTRY_TEXT).filter(k => k !== INDUSTRY_TEXT.roe && k !== INDUSTRY_TEXT.pbv && k !== INDUSTRY_TEXT.tier1 && k !== INDUSTRY_TEXT.pbvJustF)]
