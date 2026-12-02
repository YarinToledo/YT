// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Value module v2 (invest3-merged §3): the course fair-value calculator (method eps5y_pe_wacc, version 1, unchanged),
 * lesson 5's second calculator (method fy_eps_pe_disc, version 1), the relative-value helpers (PEG, forward path, GAAP
 * gap, sector outlook), the portfolio target and the options break-even. Pure (synced to Deno): imports only ./ltTypes,
 * ./ltCriteria, ./ltOptions and ./shareClass.
 * invest-summary@00:19–03:07 (frame 01-50 / sheet frame 00-25):
 *   FairValue = EPS × (1 + g)^5 × ExitPE ÷ (1 + WACC)^5;   Margin = FairValue ÷ Price − 1 (upside on price)
 *   NVDA: EPS 11.93, g 35.14%, WACC 10.17%, exit P/E 45, price 762 → 1490.92 and +95.66%.
 * The result is a rule check from the lessons, not a recommendation or a price target. */
import type { CheckAt, EstimateYearPick, LtCriteria, ValueMethod } from './ltCriteria.ts'
import { LT_CRITERIA_V2 } from './ltCriteria.ts'
import { breakEven, requiredMovePct } from './ltOptions.ts'
import type {
  Est, ForwardPath, ForwardPoint, LtInputs, Num, RuleMode, SecondWayMissing, SecondWayResult, SectorOutlook, Tri, ValueMissing,
  ValueResult, ValueWarning,
} from './ltTypes.ts'
import { inputEstimates } from './ltTypes.ts'
import { companyKey } from './shareClass.ts'

export const VALUE_METHOD = 'eps5y_pe_wacc'
export const VALUE_METHOD_VERSION = 1
export const VALUE_METHOD_2 = 'fy_eps_pe_disc'
export const VALUE_METHOD_2_VERSION = 1
/** Version of this module: both methods plus the §3.3 helpers. */
export const VALUE_MODULE_VERSION = 2

export interface ValueOpts {
  years: number
  minMarginPct: number
  preferredMarginPct: number
  checkAt: CheckAt
  /** Analyst counts below these give 'few_analysts' / 'low_coverage'. */
  warnUnder: number
  cautionUnder: number
  /** Ignore an estimate year with exactly one analyst (future-earnings@01:24–01:55). */
  ignoreSingle: boolean
  /** WACC used when none is entered (A: 10, the value on screen); null requires a WACC. */
  fallbackWaccPct: number | null
  conservativeDeltas: number[]
  epsBasis: 'gaap_ttm' | 'adjusted_if_given'
  /** The calculator the value rule gates on, and lesson 5's second way shown beside it. */
  method: ValueMethod
  secondWay: { mode: RuleMode; epsYear: EstimateYearPick; roundYears: number | null }
}

export function valueOpts(c: LtCriteria): ValueOpts {
  return {
    years: c.value.years, minMarginPct: c.value.minMarginPct, preferredMarginPct: c.value.preferredMarginPct, checkAt: c.value.checkAt,
    warnUnder: c.analysts.warnUnder, cautionUnder: c.analysts.cautionUnder, ignoreSingle: c.analysts.ignoreSingle,
    fallbackWaccPct: c.value.fallbackWaccPct, conservativeDeltas: [...c.value.conservativeDeltas], epsBasis: c.value.epsBasis,
    method: c.value.method, secondWay: { ...c.value.secondWay },
  }
}
export const VALUE_DEFAULTS: ValueOpts = valueOpts(LT_CRITERIA_V2)

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

/** EPS × (1+g)^years × multiple ÷ (1+wacc)^years; g and wacc are fractions. */
export function fairValue(eps: number, g: number, wacc: number, multiple: number, years = 5): number {
  return eps * Math.pow(1 + g, years) * multiple / Math.pow(1 + wacc, years)
}
/** FairValue ÷ Price − 1, in percent units (invest-summary@02:27–02:36). */
export const marginPctOf = (fair: number, price: number) => (fair / price - 1) * 100
/** Implied yearly price return if EPS reaches its estimate and trades at the multiple:
 * (EPS·(1+g)^years·multiple ÷ price)^(1/years) − 1, percent units. Derived, not taught (A). */
export function annualPctOf(eps: number, g: number, multiple: number, price: number, years = 5): number {
  const end = eps * Math.pow(1 + g, years) * multiple
  return end > 0 && price > 0 ? (Math.pow(end / price, 1 / years) - 1) * 100 : -100
}

export type ValueOutcome = { ok: true; value: ValueResult } | { ok: false; missing: ValueMissing[] }

/** Run the calculator on a price, the GAAP TTM diluted EPS from the metrics, and the user's inputs.
 * EPS ≤ 0, no growth, no multiple (no forward estimate and none typed) or no price → `missing`, never a fail. */
export function courseValue(a: { price: Num; eps: Num; inputs: LtInputs | null | undefined }, opts: Partial<ValueOpts> = {}): ValueOutcome {
  const o: ValueOpts = { ...VALUE_DEFAULTS, ...opts }
  const inp = a.inputs ?? null
  const missing: ValueMissing[] = []
  const warnings: ValueWarning[] = []
  const price = finite(a.price) && a.price > 0 ? a.price : null
  if (price == null) missing.push('price')

  // EPS: GAAP TTM diluted by default (A, inferred from 11.93); non-GAAP is preferred for P/E (invest-summary@08:35–09:31).
  const adj = finite(inp?.ttmEpsAdj) ? inp!.ttmEpsAdj! : null
  const gaap = finite(a.eps) ? a.eps : null
  let eps0: number | null = null, epsBasis: ValueResult['epsBasis'] = 'gaap_ttm'
  if (o.epsBasis === 'adjusted_if_given' && adj != null) { eps0 = adj; epsBasis = 'adjusted' }
  else if (gaap != null) { eps0 = gaap; if (adj != null) warnings.push('adjusted_ignored') }
  else if (adj != null) { eps0 = adj; epsBasis = 'adjusted'; warnings.push('eps_adjusted') }
  if (eps0 == null || eps0 <= 0) { missing.push('eps'); eps0 = null }

  // g: SA "EPS FWD Long Term Growth (3-5Y CAGR)" (invest-summary@00:48–01:01).
  const g = finite(inp?.ltgPct) && inp!.ltgPct! > -100 ? inp!.ltgPct! / 100 : null
  if (g == null) missing.push('growth')

  // r: the company's WACC (invest-summary@01:09–01:26); fallback 10% (A).
  let wacc: number | null = finite(inp?.waccPct) && inp!.waccPct! > 0 ? inp!.waccPct! / 100 : null
  if (wacc == null && o.fallbackWaccPct != null) { wacc = o.fallbackWaccPct / 100; warnings.push('wacc_fallback') }
  if (wacc == null) missing.push('wacc')

  // Exit multiple: "in the middle" of today's P/E and next year's forward P/E (invest-summary@01:31–01:52).
  let fy1 = inp?.fy1 && finite(inp.fy1.avg) && inp.fy1.avg > 0 ? inp.fy1 : null
  if (fy1 && o.ignoreSingle && fy1.analysts === 1) { fy1 = null; warnings.push('single_analyst') }
  const trailing = price != null && eps0 != null ? price / eps0 : null
  const forward = price != null && fy1 ? price / fy1.avg : null
  const typed = finite(inp?.multiple) && inp!.multiple! > 0 ? inp!.multiple! : null
  const mid = typed ?? (trailing != null && forward != null ? (trailing + forward) / 2 : null)
  if (mid == null && !missing.includes('eps') && !missing.includes('price')) missing.push('multiple')
  if (missing.length || price == null || eps0 == null || g == null || wacc == null || mid == null || trailing == null) return { ok: false, missing }
  const E = eps0, G = g, R = wacc, P = price, M = mid

  let low = M, high = M
  if (forward != null) {
    const lo = Math.min(trailing, forward), hi = Math.max(trailing, forward)
    if (typed != null && (typed < lo || typed > hi)) warnings.push('multiple_outside')
    low = Math.min(lo, M); high = Math.max(hi, M)
  } else if (typed != null) warnings.push('no_forward')

  // Coverage of the estimate year used: < 5 fails the MUST, < 10 the SHOULD (future-earnings@01:24–01:55; invest-summary@17:29–17:34).
  if (fy1) {
    if (fy1.analysts < o.warnUnder) warnings.push('few_analysts')
    else if (fy1.analysts < o.cautionUnder) warnings.push('low_coverage')
    if ((epsBasis === 'gaap_ttm' && fy1.basis === 'adjusted') || (epsBasis === 'adjusted' && fy1.basis === 'gaap')) warnings.push('basis_mix')
    const fy2 = inp?.fy2 && finite(inp.fy2.avg) && inp.fy2.avg > 0 ? inp.fy2 : null
    if (fy1.avg < E || (fy2 && fy2.avg < fy1.avg)) warnings.push('earnings_down')
  }

  const Y = o.years
  const tri = (f: (x: number) => number): Tri => ({ low: f(low), mid: f(M), high: f(high) })
  const fair = tri(x => fairValue(E, G, R, x, Y))
  const marginPct: Tri = { low: marginPctOf(fair.low, P), mid: marginPctOf(fair.mid, P), high: marginPctOf(fair.high, P) }
  const annualPct = tri(x => annualPctOf(E, G, x, P, Y))
  const at = marginPct[o.checkAt]
  const conservative = o.conservativeDeltas.filter(d => M - d > 0).map(d => {
    const fv = fairValue(E, G, R, M - d, Y), m = marginPctOf(fv, P)
    return { multiple: M - d, fair: fv, marginPct: m, pass: m >= o.minMarginPct - 1e-9 }
  })
  return {
    ok: true,
    value: {
      eps: E, epsBasis, g: G, wacc: R, years: Y,
      multiple: { low, mid: M, high, trailing, forward },
      fair, marginPct, annualPct,
      pass: at >= o.minMarginPct - 1e-9,
      warnings,
      preferred: at >= o.preferredMarginPct - 1e-9,
      priceAtMinMargin: fair[o.checkAt] / (1 + o.minMarginPct / 100),
      conservative,
    },
  }
}

// ---- Method fy_eps_pe_disc: lesson 5's second calculator (invest3-merged §3.2) ----

/** epsFY × exitPe discounted over the years to that fiscal year's end, against the price (sheet "חישוב שווי מנייה דרך
 * שנייה", lesson5-options@1:18:18–1:25:04, fr 1-19-30, 1-23-30): futureValue = C5 × C6; valueToday = C8; margin = C9
 * (same definition as v1); buyBelow = E10, the price at which the margin is exactly minMarginPct. r is a fraction. */
export function secondWayCalc(epsFY: number, exitPe: number, r: number, years: number, price: number, minMarginPct = 40) {
  const futureValue = epsFY * exitPe
  const valueToday = futureValue / Math.pow(1 + r, years)
  const marginPct = marginPctOf(valueToday, price)
  return { futureValue, valueToday, marginPct, buyBelow: valueToday / (1 + minMarginPct / 100), pass: marginPct >= minMarginPct - 1e-9 }
}

const YM = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/
const dayNumber = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86400000
/** Years from asOf (YYYY-MM-DD) to the last day of periodEnd's month (YYYY-MM or YYYY-MM-DD), days ÷ 365.25, rounded to
 * `round` (A: reproduces the typed 2.2 and 2.3 of fr 1-19-30, 1-23-30). null for a bad date; may be ≤ 0. */
export function yearsToPeriodEnd(asOf: string, periodEnd: string, round: number | null = 0.1): number | null {
  const a = YM.exec(asOf), p = YM.exec(periodEnd)
  if (!a || a[3] == null || !p || +p[2] < 1 || +p[2] > 12) return null
  const from = dayNumber(+a[1], +a[2], +a[3])
  const to = dayNumber(+p[1], +p[2] + 1, 0) // day 0 of the next month = the month's last day
  if (!Number.isFinite(from)) return null
  const y = (to - from) / 365.25
  return round != null && round > 0 ? Number((Math.round(y / round) * round).toFixed(10)) : y
}

/** The latest estimate year with at least minAnalysts analysts (fiscal order), else null. */
export function pickEstimateYear(estimates: Est[], minAnalysts: number): Est | null {
  for (let i = estimates.length - 1; i >= 0; i--) if (estimates[i].analysts >= minAnalysts && estimates[i].avg > 0) return estimates[i]
  return null
}

/** The year secondWay.epsYear names. 'latest_covered' falls back to the first year with more than one analyst
 * (with few_analysts) when no year reaches warnUnder. */
function chooseYear(ests: Est[], pick: EstimateYearPick, o: ValueOpts): Est | null {
  const usable = ests.filter(e => finite(e.avg) && e.avg > 0)
  if (pick !== 'latest_covered') {
    const e = ests[{ fy1: 0, fy2: 1, fy3: 2 }[pick]]
    return e && finite(e.avg) && e.avg > 0 ? e : null
  }
  return pickEstimateYear(usable, o.warnUnder) ?? usable.find(e => !(o.ignoreSingle && e.analysts <= 1)) ?? null
}

export type SecondWayOutcome = { ok: true; value: SecondWayResult } | { ok: false; missing: SecondWayMissing[] }

/** Run method fy_eps_pe_disc on a price, the GAAP TTM EPS (only for the default exit P/E) and the user's inputs.
 * years defaults to yearsToPeriodEnd(asOf, the year's periodEnd); exitPe to inputs.multiple, else the v1 midpoint of
 * trailing and forward P/E (multiple_default, A); r to inputs.waccPct, else fallbackWaccPct (wacc_fallback, A).
 * Missing inputs give `missing`, never a fail. */
export function secondWayValue(
  a: { price: Num; eps?: Num; inputs: LtInputs | null | undefined; asOf?: string; years?: number },
  opts: Partial<ValueOpts> = {},
): SecondWayOutcome {
  const o: ValueOpts = { ...VALUE_DEFAULTS, ...opts }
  const inp = a.inputs ?? null
  const missing: SecondWayMissing[] = []
  const warnings: ValueWarning[] = []
  const price = finite(a.price) && a.price > 0 ? a.price : null
  if (price == null) missing.push('price')

  const ests = inp ? inputEstimates(inp) : []
  const year = chooseYear(ests, o.secondWay.epsYear, o)
  if (year == null) missing.push('eps')
  else if (year.analysts < o.warnUnder) warnings.push('few_analysts')

  let years: number | null = finite(a.years) ? a.years : null
  const asOf = a.asOf ?? inp?.asOf
  if (years == null && year && asOf) years = yearsToPeriodEnd(asOf, year.periodEnd, o.secondWay.roundYears)
  if (years == null || years <= 0 || years > 10) { missing.push('years'); years = null }
  else if (years < 0.5) warnings.push('year_too_near')

  let exitPe: number | null = finite(inp?.multiple) && inp!.multiple! > 0 && inp!.multiple! <= 1000 ? inp!.multiple! : null
  if (exitPe == null && price != null) {
    const adj = finite(inp?.ttmEpsAdj) && inp!.ttmEpsAdj! > 0 ? inp!.ttmEpsAdj! : null
    const gaap = finite(a.eps) && a.eps > 0 ? a.eps : null
    const eps0 = o.epsBasis === 'adjusted_if_given' ? adj ?? gaap : gaap ?? adj
    const fy1 = ests.find(e => finite(e.avg) && e.avg > 0 && !(o.ignoreSingle && e.analysts === 1)) ?? null
    if (eps0 != null && fy1) { exitPe = (price / eps0 + price / fy1.avg) / 2; warnings.push('multiple_default') }
  }
  if (exitPe == null) missing.push('multiple')

  let r: number | null = finite(inp?.waccPct) && inp!.waccPct! > 0 && inp!.waccPct! <= 50 ? inp!.waccPct! / 100 : null
  if (r == null && o.fallbackWaccPct != null) { r = o.fallbackWaccPct / 100; warnings.push('wacc_fallback') }
  if (r == null) missing.push('wacc')

  if (missing.length || price == null || year == null || years == null || exitPe == null || r == null) return { ok: false, missing }
  const c = secondWayCalc(year.avg, exitPe, r, years, price, o.minMarginPct)
  return {
    ok: true,
    value: {
      method: VALUE_METHOD_2, label: year.label, epsFY: year.avg, periodEnd: year.periodEnd, analysts: year.analysts,
      years, exitPe, r, ...c, warnings,
    },
  }
}

/** What the value rule gates on: the course calculator or the second way, by criteria.value.method. The second way is
 * also computed when its INFO mode is on. gate.ok false means missing data (na), never a fail. */
export interface ValueByMethod {
  method: ValueMethod
  course: ValueOutcome
  secondWay: SecondWayOutcome | null
  gate: { ok: true; pass: boolean; marginPct: number } | { ok: false; missing: string[] }
}
export function valueByMethod(
  c: LtCriteria,
  a: { price: Num; eps: Num; inputs: LtInputs | null | undefined; asOf?: string },
): ValueByMethod {
  const o = valueOpts(c)
  const course = courseValue(a, o)
  const second = o.method === VALUE_METHOD_2 || o.secondWay.mode !== 'off' ? secondWayValue(a, o) : null
  let gate: ValueByMethod['gate']
  if (o.method === VALUE_METHOD_2) gate = second!.ok ? { ok: true, pass: second!.value.pass, marginPct: second!.value.marginPct } : { ok: false, missing: second!.missing }
  else gate = course.ok ? { ok: true, pass: course.value.pass, marginPct: course.value.marginPct[o.checkAt] } : { ok: false, missing: course.missing }
  return { method: o.method, course, secondWay: second, gate }
}

// ---- Relative-value helpers (invest3-merged §3.3; percent units) ----

/** Forward P/E ÷ LTG, as SA's "PEG Non-GAAP (FWD)"; null when either is ≤ 0. */
export const pegFwd = (fwdPe: Num, ltgPct: Num): number | null =>
  finite(fwdPe) && finite(ltgPct) && fwdPe > 0 && ltgPct > 0 ? fwdPe / ltgPct : null

/** |adjusted ÷ GAAP EPS − 1| × 100; null when GAAP EPS ≤ 0. */
export const gaapGapPct = (gaapEps: Num, adjEps: Num): number | null =>
  finite(gaapEps) && finite(adjEps) && gaapEps > 0 ? Math.abs(adjEps / gaapEps - 1) * 100 : null

/** Forward P/E per estimate year: price ÷ that year's EPS (years with EPS ≤ 0 are left out). */
export const forwardPoints = (price: number, estimates: Est[]): ForwardPoint[] =>
  finite(price) && price > 0 ? estimates.filter(e => finite(e.avg) && e.avg > 0).map(e => ({ label: e.label, pe: price / e.avg, analysts: e.analysts })) : []

/** The forward P/E path against the sector forward P/E (invest-workshop-1@1:00:28–1:01:47); years with fewer than
 * ignoreUnder analysts are dropped (invest-workshop-2@1:37:38–1:38:45). */
export function forwardPath(points: ForwardPoint[], sectorFwdPe: number, { focusYears = 2, ignoreUnder = 5 }: { focusYears?: number; ignoreUnder?: number } = {}): ForwardPath {
  const kept = points.filter(p => p.analysts >= ignoreUnder)
  const dropped = points.filter(p => p.analysts < ignoreUnder)
  const i = kept.findIndex(p => p.pe <= sectorFwdPe)
  return {
    kept, dropped, sectorFwdPe,
    withinFocus: kept.slice(0, focusYears).some(p => p.pe <= sectorFwdPe),
    firstAtOrBelow: i < 0 ? null : kept[i].label,
    yearsToSector: i < 0 ? null : i + 1,
    falling: kept.every((p, k) => k === 0 || p.pe < kept[k - 1].pe),
  }
}

/** Sector forward P/E above its TTM P/E: the sector's earnings are expected to worsen (invest-workshop-1@1:13:43–1:13:56). */
export const sectorOutlook = (sectorTtmPe: number, sectorFwdPe: number): SectorOutlook => (sectorFwdPe > sectorTtmPe ? 'worse' : 'not_worse')

// ---- Portfolio target (spec §3.11) ----

export interface TargetSlot { s: string; pct: number; etf: boolean }
export interface PortfolioTarget {
  /** Σw·annualPct.mid ÷ Σw over covered slots (ETFs only when the user set a return for them); percent units. */
  annualPct: Num
  /** Σw·marginPct.mid ÷ Σw over stocks with a calculator result; percent units. */
  marginPct: Num
  /** Covered weight ÷ total weight, percent units. */
  coveragePct: number
  totalPct: number
  coveredPct: number
  covered: string[]
  uncovered: string[]
}

/** Weighted implied return and margin of the planned slots. ETFs without a user-set return are left out of the
 * covered weight; nothing is assumed for them. */
export function portfolioTarget(
  slots: TargetSlot[],
  values: Record<string, ValueResult | null | undefined>,
  etfReturnPct: Record<string, number | null | undefined> = {},
): PortfolioTarget {
  // By company as well, so GOOG and GOOGL find each other whichever spelling the slot and the map use.
  const byCompany = <T>(m: Record<string, T | null | undefined>) => {
    const out: Record<string, T> = {}
    for (const [k, v] of Object.entries(m)) if (v != null && !(companyKey(k) in out)) out[companyKey(k)] = v
    return out
  }
  const valueBy = byCompany(values), etfBy = byCompany(etfReturnPct)
  const look = <T>(m: Record<string, T | null | undefined>, by: Record<string, T>, s: string): T | undefined => m[s] ?? by[companyKey(s)]
  let total = 0, covW = 0, covSum = 0, stockW = 0, marginSum = 0
  const covered: string[] = [], uncovered: string[] = []
  for (const sl of slots) {
    if (!finite(sl.pct) || sl.pct <= 0) continue
    total += sl.pct
    let annual: number | null = null
    if (sl.etf) { const r = look(etfReturnPct, etfBy, sl.s); annual = finite(r) ? r : null }
    else {
      const v = look(values, valueBy, sl.s)
      if (v) { annual = v.annualPct.mid; stockW += sl.pct; marginSum += sl.pct * v.marginPct.mid }
    }
    if (annual == null) { uncovered.push(sl.s); continue }
    covered.push(sl.s); covW += sl.pct; covSum += sl.pct * annual
  }
  return {
    annualPct: covW > 0 ? covSum / covW : null,
    marginPct: stockW > 0 ? marginSum / stockW : null,
    coveragePct: total > 0 ? covW / total * 100 : 0,
    totalPct: total, coveredPct: covW, covered, uncovered,
  }
}

// ---- Options ----

/** Move the stock needs by expiry for a call to break even: (strike + premium) ÷ price − 1
 * (options-example@01:40–02:04: OPRA 12.5 + 3.5 on 10.88 → +47%). The lesson keeps calls for conviction in a move of
 * 100% or more (options-example@03:24–03:30). A wrapper over ltOptions.breakEven and requiredMovePct. */
export function optionBreakEven(strike: number, premium: number, price: number): { breakEven: number; movePct: number } | null {
  if (!finite(price) || price <= 0) return null
  const be = breakEven('call', strike, premium)
  const movePct = be == null ? null : requiredMovePct(be, price)
  return be == null || movePct == null ? null : { breakEven: be, movePct }
}
