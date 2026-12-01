// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** The course fair-value calculator (method eps5y_pe_wacc, version 1), the portfolio target and the options
 * break-even. Pure (synced to Deno): imports only ./ltTypes, ./ltCriteria and ./shareClass.
 * invest-summary@00:19–03:07 (frame 01-50 / sheet frame 00-25):
 *   FairValue = EPS × (1 + g)^5 × ExitPE ÷ (1 + WACC)^5;   Margin = FairValue ÷ Price − 1 (upside on price)
 *   NVDA: EPS 11.93, g 35.14%, WACC 10.17%, exit P/E 45, price 762 → 1490.92 and +95.66%.
 * The result is a rule check from the lessons, not a recommendation or a price target. */
import type { CheckAt, LtCriteria } from './ltCriteria.ts'
import { LT_CRITERIA_V1 } from './ltCriteria.ts'
import type { LtInputs, Num, Tri, ValueMissing, ValueResult, ValueWarning } from './ltTypes.ts'
import { companyKey } from './shareClass.ts'

export const VALUE_METHOD = 'eps5y_pe_wacc'
export const VALUE_METHOD_VERSION = 1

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
}

export function valueOpts(c: LtCriteria): ValueOpts {
  return {
    years: c.value.years, minMarginPct: c.value.minMarginPct, preferredMarginPct: c.value.preferredMarginPct, checkAt: c.value.checkAt,
    warnUnder: c.analysts.warnUnder, cautionUnder: c.analysts.cautionUnder, ignoreSingle: c.analysts.ignoreSingle,
    fallbackWaccPct: c.value.fallbackWaccPct, conservativeDeltas: [...c.value.conservativeDeltas], epsBasis: c.value.epsBasis,
  }
}
export const VALUE_DEFAULTS: ValueOpts = valueOpts(LT_CRITERIA_V1)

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
 * 100% or more (options-example@03:24–03:30). */
export function optionBreakEven(strike: number, premium: number, price: number): { breakEven: number; movePct: number } | null {
  if (![strike, premium, price].every(finite) || strike <= 0 || premium < 0 || price <= 0) return null
  const breakEven = strike + premium
  return { breakEven, movePct: (breakEven / price - 1) * 100 }
}
