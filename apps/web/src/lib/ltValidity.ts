/** How far each lesson rule fits a company's life-cycle stage, the stage label and the value-trap notes, for display
 * only (life-cycle-stage-spec §3–§5). Nothing here changes a rule's pass/fail, score or order: the rules never read it.
 * A description of the filings, not a recommendation. All texts are English i18n keys (Hebrew in lifecycle-he.ts). */
import type { TermId } from './glossary'
import { LC_INFL, LC_STARTUP_REV, LC_TAX, LC_VT5_DROP, LC_VT5_SLOPE, valueTrapWarning } from './ltLifeCycle'
import type { LtLifeCycle, LtStage } from './ltTypes'

export type Validity = 'ok' | 'partial' | 'no'

/** A fraction as a whole percent or points for the texts (0.03 → 3, never 3.0000000000000004). */
export const pctOf = (x: number) => Math.round(x * 1000) / 10
export interface RuleValidity { mark: Validity; note: string | null; stress?: boolean }

/** The six stages the §5 table covers, in its column order. */
type Staged = Exclude<LtStage, 'n/a' | 'unknown'>
const COLS: readonly Staged[] = ['start-up', 'young growth', 'high growth', 'mature growth', 'mature stable', 'decline']
const isStaged = (s: LtStage): s is Staged => (COLS as readonly string[]).includes(s)

const O = 'ok', P = 'partial', N = 'no'
/** §5, by the app's rule id (ltRules rule('<id>')): G2 value, S2 profit, S3 sector, S4 netMargin, S5 ltg, S6 peg,
 * S7 fwd, S8 gaapGap, S9 debt, S10 ocfNi, S11 current, S12 quick, S13 trend. Columns follow COLS. */
const TABLE: Readonly<Record<string, readonly Validity[]>> = {
  value: [N, N, P, O, O, P],
  profit: [N, N, P, O, O, O],
  sector: [P, P, O, O, O, O],
  netMargin: [N, N, P, O, O, P],
  ltg: [P, P, O, O, O, P],
  peg: [N, N, O, O, P, N],
  fwd: [N, P, O, O, O, P],
  gaapGap: [P, P, O, O, O, O],
  debt: [O, O, O, P, P, O],
  ocfNi: [N, P, P, O, O, P],
  current: [O, O, O, O, O, O],
  quick: [O, O, O, O, O, O],
  trend: [N, P, O, O, O, P],
}

const T = {
  calcNo: 'EPS is negative or small and the terminal value is 80–100% of the value: the calculator does not fit this stage.',
  calcHigh: 'Very sensitive to the growth input at this stage.',
  calcDecline: 'Check the value-trap notes below: the calculator assumes the analysts’ EPS growth.',
  loss: 'A loss is part of this stage, not necessarily a flaw.',
  roe: 'ROE and ROA are unreliable in a young company; equity can even be negative.',
  marginDecline: 'The margin is still positive but falling.',
  ltg: 'Analyst forecasts are less reliable for a very young or a declining company.',
  pegNo: 'Without positive earnings and positive growth, PEG is not defined.',
  pegStable: 'Low growth inflates PEG.',
  fwd: 'Forward earnings are not yet stable at this stage.',
  sbcGap: 'In young companies the gap comes mostly from stock-based pay.',
  debtMature: 'By Damodaran, debt capacity follows EBIT against enterprise value; for a mature company the course’s fixed debt cap is a strict bar.',
  debtDecline: 'Decline and debt together are a double risk.',
  ocfYoung: 'Stock-based pay inflates cash flow in a young company.',
  ocfDecline: 'Cash flow above profit is typical of decline (selling assets), not a sign of quality.',
  trendYoung: 'Losses and heavy investment are expected at this stage.',
  trendDecline: 'Damodaran checks 5–10 years, and macro cycles too.',
} as const

/** The note shown with a ~ or ✗ (and with S9's ✓ in decline). */
function noteOf(id: string, stage: Staged, mark: Validity): string | null {
  const young = stage === 'start-up' || stage === 'young growth'
  switch (id) {
    case 'value': return mark === 'no' ? T.calcNo : stage === 'high growth' ? T.calcHigh : stage === 'decline' ? T.calcDecline : null
    case 'profit': return mark === 'ok' ? null : T.loss
    case 'sector': return mark === 'ok' ? null : T.roe
    case 'netMargin': return mark === 'ok' ? null : stage === 'decline' ? T.marginDecline : T.loss
    case 'ltg': return mark === 'ok' ? null : T.ltg
    case 'peg': return mark === 'no' ? T.pegNo : mark === 'partial' ? T.pegStable : null
    case 'fwd': return mark === 'ok' ? null : T.fwd
    case 'gaapGap': return mark === 'ok' ? null : T.sbcGap
    case 'debt': return stage === 'decline' ? T.debtDecline : mark === 'partial' ? T.debtMature : null
    case 'ocfNi': return mark === 'ok' ? null : stage === 'decline' ? T.ocfDecline : T.ocfYoung
    case 'trend': return mark === 'ok' ? null : stage === 'decline' ? T.trendDecline : young || stage === 'high growth' ? T.trendYoung : null
    default: return null
  }
}

/** How far rule `id` fits the company's stage (§5), or null when there is no stage (no lc, financials, unknown) or the
 * rule is not in the table. Never changes the rule's result. */
export function validityOf(id: string, lc: LtLifeCycle | null | undefined): RuleValidity | null {
  if (!lc || !isStaged(lc.stage)) return null
  const row = TABLE[id]
  if (!row) return null
  const mark = row[COLS.indexOf(lc.stage)]
  const out: RuleValidity = { mark, note: noteOf(id, lc.stage, mark) }
  if (id === 'debt' && lc.stage === 'decline') out.stress = true
  return out
}

/** Validity notes that name a glossary term: the note gets the term's "?" (LifeCycle's ValidityNote). */
export const NOTE_TERMS: Readonly<Record<string, TermId>> = Object.freeze({ [T.roe]: 'roa', [T.sbcGap]: 'sbc', [T.ocfYoung]: 'sbc' })
export const VALIDITY_MARK: Readonly<Record<Validity, string>> = Object.freeze({ ok: '✓', partial: '~', no: '✗' })
export const VALIDITY_TEXT: Readonly<Record<Validity, string>> = Object.freeze({ ok: 'Fits this stage', partial: 'Fits this stage in part', no: 'Does not fit this stage' })

export const STAGE_TEXT: Readonly<Record<LtStage, string>> = Object.freeze({
  'n/a': 'Not classified (financials)', unknown: 'Stage unknown', 'start-up': 'Start-up', 'young growth': 'Young growth',
  'high growth': 'High growth', 'mature growth': 'Mature growth', 'mature stable': 'Mature stable', decline: 'Decline',
})
export const WHY_TEXT: Readonly<Record<string, string>> = Object.freeze({
  financial: 'Operating margin and revenue do not describe banks and insurers',
  missing_data: 'Not enough data in the filings',
  loss_no_growth: 'Operating loss without growth',
})

export interface StageLabel {
  /** English keys: the stage, and the neighbouring stage when gUse is within 2 points of a threshold. */
  stage: string
  near: string | null
  /** Qualifiers shown after the label, as i18n keys with their vars. */
  notes: { key: string; vars?: Record<string, string | number> }[]
}

/** The stage label (§3 display rules): provisional on one year, decline on 3 years, possibly cyclical, near a threshold,
 * the reason for unknown / n/a, and a start-up bar read in a currency other than dollars (qa: revM is in the filing's
 * currency, so a yen filer can look tiny against the LC_STARTUP_REV bar). */
export function stageLabel(lc: LtLifeCycle, o: { cyclical?: boolean; cur?: string | null } = {}): StageLabel {
  const notes: StageLabel['notes'] = []
  if (lc.why && WHY_TEXT[lc.why]) notes.push({ key: WHY_TEXT[lc.why] })
  if (lc.provisional) notes.push({ key: 'one year only, provisional' })
  if (lc.stage === 'decline' && lc.gBasis === '3y') notes.push({ key: '3 years; Damodaran checks 5–10' })
  if (lc.stage === 'decline' && o.cyclical) notes.push({ key: 'may be cyclical, not structural' })
  if (lc.stage === 'start-up' && o.cur && o.cur !== 'USD') notes.push({ key: 'revenue is in {cur}, but the {bar} start-up bar assumes dollars', vars: { cur: o.cur, bar: startupBar() } })
  return { stage: STAGE_TEXT[lc.stage], near: lc.near && lc.near !== lc.stage ? STAGE_TEXT[lc.near] : null, notes }
}

/** The start-up revenue bar as text, from LC_STARTUP_REV. */
export const startupBar = () => `$${LC_STARTUP_REV / 1e6}M`

/** The ROIC row's tax assumption in percent, from LC_TAX. */
export const roicTaxPct = () => pctOf(LC_TAX)

export interface TrapNote { key: string; level: 'warn' | 'check'; vars?: Record<string, number | string> }

/** The fiscal year a period ending on `end` (YYYY-MM-DD) is named for: its calendar year, except a 52/53-week year
 * that ends in the first week of January (2021-01-02), which is named for the year before (FY2020). */
export function fiscalYearOf(end: string | null | undefined): string | null {
  const m = end ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(end) : null
  if (!m) return null
  const y = Number(m[1])
  return String(m[2] === '01' && Number(m[3]) <= 7 ? y - 1 : y)
}

/** English singular at 1 point ("1 point", not "1 points"); lifecycle-he.ts carries both forms. */
const pointKey = (key: string, n: number) => (n === 1 ? key.replace('{n} points', '{n} point') : key)

/** VT5's note from the basis the backend used (lc.vt5Basis): the slope over six fiscal years or the drop from an
 * earlier year, named by its fiscal year (fiscalYearOf(vt5FromEnd)) and how many years back (vt5Years). An lc
 * stored before these fields existed, or with them null, gets a general note without a year. */
export function vt5Note(lc: LtLifeCycle): TrapNote {
  const k = lc.vt5Years ?? null
  const y = fiscalYearOf(lc.vt5FromEnd)
  if (lc.vt5Basis === 'slope') {
    const n = pctOf(LC_VT5_SLOPE)
    if (y && k) return { key: pointKey('The operating margin trends down by {n} points a year or more since FY{y} ({k} years back).', n), level: 'check', vars: { n, y, k } }
    if (k) return { key: pointKey('The operating margin trends down by {n} points a year or more over the last {k} fiscal years.', n), level: 'check', vars: { n, k } }
    return { key: pointKey('The operating margin trends down by {n} points a year or more.', n), level: 'check', vars: { n } }
  }
  if (lc.vt5Basis === 'drop') {
    const n = pctOf(LC_VT5_DROP)
    if (y && k) return { key: pointKey('The newest fiscal-year operating margin is {n} points or more below FY{y} ({k} years back).', n), level: 'check', vars: { n, y, k } }
    if (k) return { key: pointKey('The newest fiscal-year operating margin is {n} points or more below {k} years back.', n), level: 'check', vars: { n, k } }
    return { key: pointKey('The newest fiscal-year operating margin is {n} points or more below an earlier fiscal year.', n), level: 'check', vars: { n } }
  }
  return { key: 'The operating margin fell over the fiscal years kept.', level: 'check' }
}

/** Value-trap notes (§4), most important first: the combined warning (needs G2's pass from the rule screen), then
 * the cash-return signs (VT1, VT3), then VT2, VT6, VT4 and VT5 (vt5Note). A null sign (data missing) shows nothing.
 * Information only. */
export function trapNotes(lc: LtLifeCycle | null | undefined, g2Pass: boolean): TrapNote[] {
  if (!lc) return []
  const out: TrapNote[] = []
  if (valueTrapWarning(lc, g2Pass)) out.push({ key: 'A high margin of safety in a company whose revenue or margins are falling: possibly a value trap. The calculator assumes the analysts’ EPS growth; check whether that holds.', level: 'warn' })
  if (lc.vt.vt1 === 'warn') out.push({ key: 'Buybacks above profit or free cash flow, over the last 12 months and over 3 years.', level: 'warn' })
  else if (lc.vt.vt1 === 'check') out.push({ key: 'Buybacks above profit or free cash flow over the last 12 months (to check).', level: 'check' })
  if (lc.vt.vt3 === 'warn') out.push({ key: 'Dividends above profit, or dividends and buybacks above free cash flow, over the last 12 months and over 3 years.', level: 'warn' })
  else if (lc.vt.vt3 === 'check') out.push({ key: 'Dividends above profit, or dividends and buybacks above free cash flow, over the last 12 months (to check).', level: 'check' })
  if (lc.vt.vt2) out.push({ key: 'Buybacks while debt did not fall.', level: 'check' })
  if (lc.vt.vt6) out.push({ key: 'Buybacks while the diluted share count did not fall: they may only offset dilution.', level: 'check' })
  if (lc.vt.vt4) out.push({ key: 'Revenue grows slower than inflation ({p}%, an assumption).', level: 'check', vars: { p: pctOf(LC_INFL) } })
  if (lc.vt.vt5) out.push(vt5Note(lc))
  return out
}

/** The validity note for the calculator ("validity range" next to it): ✓ / ~ / ✗ for G2 with its reason. */
export const calculatorValidity = (lc: LtLifeCycle | null | undefined) => validityOf('value', lc)

/** Interest coverage (lc.intCov) next to S11 and S12, the liquidity ratios it complements (in-product.md gap 8;
 * Damodaran CF-s6). Display only: no rule reads it, as with "without stock-based pay" next to S10. */
export const INTCOV_RULE_IDS: readonly string[] = ['current', 'quick']
export const INTCOV_NOTE = 'Interest coverage (operating income ÷ interest expense)'

/** Every English key this module can show, for the Hebrew coverage test. */
const BASE_KEYS: readonly string[] = [
  ...Object.values(T), ...Object.values(VALIDITY_TEXT), ...Object.values(STAGE_TEXT), ...Object.values(WHY_TEXT),
  'one year only, provisional', '3 years; Damodaran checks 5–10', 'may be cyclical, not structural',
  'revenue is in {cur}, but the {bar} start-up bar assumes dollars',
  'A high margin of safety in a company whose revenue or margins are falling: possibly a value trap. The calculator assumes the analysts’ EPS growth; check whether that holds.',
  'Buybacks above profit or free cash flow, over the last 12 months and over 3 years.',
  'Buybacks above profit or free cash flow over the last 12 months (to check).',
  'Revenue grows slower than inflation ({p}%, an assumption).',
  'ROIC (approximate, {p}% tax assumed)', '5 fiscal years, per year',
  'Buybacks while debt did not fall.', 'Dividends above profit, or dividends and buybacks above free cash flow, over the last 12 months (to check).', 'Dividends above profit, or dividends and buybacks above free cash flow, over the last 12 months and over 3 years.', 'Buybacks while the diluted share count did not fall: they may only offset dilution.', 'The operating margin trends down by {n} points a year or more since FY{y} ({k} years back).', 'The operating margin trends down by {n} points a year or more over the last {k} fiscal years.', 'The operating margin trends down by {n} points a year or more.', 'The newest fiscal-year operating margin is {n} points or more below FY{y} ({k} years back).', 'The newest fiscal-year operating margin is {n} points or more below {k} years back.', 'The newest fiscal-year operating margin is {n} points or more below an earlier fiscal year.', 'The operating margin fell over the fiscal years kept.',
  '(Capex − depreciation) ÷ revenue (net reinvestment)', '(Operating cash flow − stock-based pay) ÷ net income',
  'Operating income ÷ interest expense', 'Without stock-based pay: {x}', INTCOV_NOTE,
]
/** Every English key this module can show, with the singular "{n} point" forms, for the Hebrew coverage test. */
export const LIFECYCLE_KEYS: readonly string[] = Object.freeze([
  ...BASE_KEYS,
  ...BASE_KEYS.filter(k => k.includes('{n} points')).map(k => k.replace('{n} points', '{n} point')),
])
