// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Industry tags and the measures shown for them (damodaran-additions-spec §ב): bank / insurance (LB-10) and an
 * automatic cyclical tag with a normalized EPS (LB-11, spec §ב.3 v2). Information only: no rule reads them, and the user's manual
 * `cyclical` mark stays the only input of riskFlags. Pure (synced to Deno). Every list below is an assumption (A). */
import type { LtIndustry, LtMetrics, Num, Series } from './ltTypes.ts'
import { isFinancial } from './ltSector.ts'
import { LC_OM_CLAMP, LC_TREND_BASE } from './ltLifeCycle.ts'

/** GICS sub-industries for bank / insurance: exact names, a closed list (A). Everything else in Financials is
 * 'financial-other' (Asset Management & Custody Banks, Insurance Brokers, Transaction & Payment Processing ...). */
export const BANK_SUBS = ['Diversified Banks', 'Regional Banks', 'Commercial & Residential Mortgage Finance', 'Thrifts & Mortgage Finance', 'Consumer Finance'] as const
export const INSURANCE_SUBS = ['Life & Health Insurance', 'Multi-line Insurance', 'Property & Casualty Insurance', 'Reinsurance'] as const
/** Cyclical: GICS sectors, and sub-industries by substring match (A). */
export const CYCLICAL_SECTORS = ['Energy', 'Materials'] as const
export const CYCLICAL_SUBS = ['Semiconductors', 'Automobile Manufacturers', 'Airlines', 'Homebuilding', 'Steel', 'Construction Machinery', 'Marine Transportation'] as const
const BANK_SIC: [number, number][] = [[6000, 6199]]
// 6300–6399 carry insurance risk; 6411 (agents and brokers) does not, so it is 'financial-other'.
const INSURANCE_SIC: [number, number][] = [[6300, 6399]]
const CYCLICAL_SIC: [number, number][] = [[1000, 1499], [2900, 2999], [3310, 3399], [3674, 3674], [3711, 3716], [4400, 4499], [4512, 4512], [1500, 1799]]

const ok = (x: Num | undefined): x is number => typeof x === 'number' && Number.isFinite(x)
const inRanges = (sic: number | null | undefined, rs: [number, number][]) => typeof sic === 'number' && rs.some(([a, b]) => sic >= a && sic <= b)
const has = (sub: string, names: readonly string[]) => names.some(n => sub.includes(n))
const isOneOf = (sub: string, names: readonly string[]) => names.includes(sub.trim())

/** 'bank' | 'insurance' by exact sub_industry, else (no sub_industry) by SIC; 'financial-other' for the rest of isFinancial; null otherwise. */
export function finTag(sector: string | null, subIndustry: string | null | undefined, sic: number | null | undefined): LtIndustry['fin'] {
  if (subIndustry) {
    if (isOneOf(subIndustry, BANK_SUBS)) return 'bank'
    if (isOneOf(subIndustry, INSURANCE_SUBS)) return 'insurance'
  } else {
    if (inRanges(sic, BANK_SIC)) return 'bank'
    if (inRanges(sic, INSURANCE_SIC)) return 'insurance'
  }
  return isFinancial(sector, sic) ? 'financial-other' : null
}

/** GICS sector Energy / Materials, or a listed sub_industry; SIC ranges only when there is no sub_industry. */
export function cyclicalAuto(sector: string | null, subIndustry: string | null | undefined, sic: number | null | undefined): boolean {
  if (sector && (CYCLICAL_SECTORS as readonly string[]).includes(sector)) return true
  if (subIndustry) return has(subIndustry, CYCLICAL_SUBS)
  return inRanges(sic, CYCLICAL_SIC)
}

/** What to show: the user's manual mark when set ("סומן ידנית"), else the automatic tag ("לפי ענף"). */
export function cyclicalShown(manual: boolean | null | undefined, auto: boolean): { cyclical: boolean; src: 'manual' | 'auto' } {
  return typeof manual === 'boolean' ? { cyclical: manual, src: 'manual' } : { cyclical: auto, src: 'auto' }
}

/** Years needed for a normalized EPS (spec §ב.3). */
export const EPS_NORM_MIN_YEARS = 3

/** Normalized EPS (spec §ב.3 v2): the average FY net margin, each clamped to ±LC_OM_CLAMP, over the fiscal years (up
 * to 6) with revenue > 0 and ≥ LC_TREND_BASE × FY0 revenue, × TTM revenue ÷ shares. Net margin only (v1's
 * om × NI/OP is gone: it bent when NI and OP had opposite signs, and divided by OP). Needs EPS_NORM_MIN_YEARS years
 * ('few_years'); the EPS is null unless nmAvg > 0 ('not_profitable'). Null without TTM revenue or shares. */
export function epsNormalized(s: Series | null | undefined): { eps: Num; nmAvg: Num; n: number; why: 'few_years' | 'not_profitable' | null } | null {
  const t = s?.ttm
  const shares = s?.shares?.val
  if (!s || !t || !ok(t.rev) || t.rev <= 0 || !ok(shares) || shares <= 0) return null
  const rev0 = s.fy[0]?.rev
  const nm = s.fy.slice(0, 6)
    .filter(y => ok(y.rev) && y.rev > 0 && ok(rev0) && y.rev >= LC_TREND_BASE * rev0 && ok(y.ni))
    .map(y => Math.max(-LC_OM_CLAMP, Math.min(LC_OM_CLAMP, y.ni! / y.rev!)))
  if (nm.length < EPS_NORM_MIN_YEARS) return { eps: null, nmAvg: null, n: nm.length, why: 'few_years' }
  const nmAvg = nm.reduce((a, x) => a + x, 0) / nm.length
  return nmAvg > 0 ? { eps: (nmAvg * t.rev) / shares, nmAvg, n: nm.length, why: null } : { eps: null, nmAvg, n: nm.length, why: 'not_profitable' }
}

/** The normalized EPS to show: only when the cyclical tag is on (the manual mark wins, else the automatic one) and
 * nmAvg > 0. ind stores it for every stock because the manual mark lives in the user's checklist, not on the server. */
export function epsNormShown(ind: LtIndustry | null | undefined, manual: boolean | null | undefined): Num {
  if (!ind || !cyclicalShown(manual, ind.cycAuto).cyclical) return null
  return ok(ind.epsNorm) ? ind.epsNorm : null
}

/** Tags and measures for lt_metrics.m.ind. ROE: TTM NI ÷ equity a year earlier (else now). roeAvg: the mean of
 * TTM NI ÷ equity now and the year-earlier TTM NI ÷ equity then, over those with positive equity (2 years at most;
 * Damodaran uses 5). */
export function industry(s: Series | null | undefined, c: { sector: string | null; subIndustry?: string | null; sic?: number | null }): LtIndustry {
  const b = s?.bal, bp = s?.balPrev, t = s?.ttm, tp = s?.ttmPrev
  const roeOf = (ni: Num | undefined, eq: Num | undefined): Num => (ok(ni) && ok(eq) && eq > 0 ? ni / eq : null)
  const eqStart = ok(bp?.equity) ? bp!.equity! : b?.equity
  const roes = [roeOf(t?.ni, b?.equity), roeOf(tp?.ni, bp?.equity)].filter(ok)
  const e = epsNormalized(s)
  return {
    v: 1,
    fin: finTag(c.sector, c.subIndustry, c.sic),
    cycAuto: cyclicalAuto(c.sector, c.subIndustry, c.sic),
    roe: roeOf(t?.ni, eqStart),
    roeAvg: roes.length ? roes.reduce((a, x) => a + x, 0) / roes.length : null,
    roeAvgN: roes.length,
    equity: ok(b?.equity) ? b!.equity! : null,
    epsNorm: e?.eps ?? null, nmAvg: e?.nmAvg ?? null, epsNormN: e?.n ?? 0, epsNormWhy: e ? e.why : 'no_data',
  }
}

/** P/BV from the metrics cap (USD price only) and the stored book equity; null when either is unknown or ≤ 0. */
export function pbv(m: Pick<LtMetrics, 'cap' | 'ind'>): Num {
  const eq = m.ind?.equity
  return ok(m.cap) && m.cap > 0 && ok(eq) && eq > 0 ? m.cap / eq : null
}

/** Justified P/BV = (ROE − g) ÷ (ke − g), only with a user-typed ke above g (no default ke). */
export function pbvJustified(roe: Num, g: Num, ke: Num): Num {
  return ok(roe) && ok(g) && ok(ke) && ke > g ? (roe - g) / (ke - g) : null
}

/** A stored ind (lt_metrics.m) → LtIndustry, or undefined when it is not one. */
export function toIndustry(x: unknown): LtIndustry | undefined {
  if (!x || typeof x !== 'object') return undefined
  const o = x as Record<string, unknown>
  if (o.v !== 1) return undefined
  const n = (k: string): Num => (ok(o[k] as Num) ? (o[k] as number) : null)
  const int = (k: string) => (Number.isInteger(o[k]) && (o[k] as number) >= 0 ? (o[k] as number) : 0)
  return {
    v: 1,
    fin: o.fin === 'bank' || o.fin === 'insurance' || o.fin === 'financial-other' ? o.fin : null,
    cycAuto: o.cycAuto === true,
    roe: n('roe'), roeAvg: n('roeAvg'), roeAvgN: int('roeAvgN'), equity: n('equity'),
    epsNorm: n('epsNorm'), nmAvg: n('nmAvg'), epsNormN: int('epsNormN'),
    epsNormWhy: o.epsNormWhy === 'few_years' || o.epsNormWhy === 'not_profitable' || o.epsNormWhy === 'no_data' ? o.epsNormWhy : null,
  }
}
