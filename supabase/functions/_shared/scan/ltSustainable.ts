// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Growth the company can fund from its earnings: g = (1 − payout) × ROE (Damodaran V-s8, LB-3; damodaran-additions-spec
 * §א). Information only: no rule reads it. Pure (synced to Deno). Fractions throughout. */
import type { LtSustain, Num, Series, Vals } from './ltTypes.ts'

/** The typed g counts as above the sustainable growth when it exceeds gSust by more than this (A). */
export const LT_SUST_TOL = 0.02

const ok = (x: Num | undefined): x is number => typeof x === 'number' && Number.isFinite(x)

const pos = (x: Num | undefined): boolean => ok(x) && x > 0

/** Where the payout comes from (spec §א, research): TTM when it reports a dividend. When the TTM line is null (e.g.
 * GOOGL stopped tagging it after its Q1 2026 10-Q): FY0 when FY0 reports one (payout, ROE and buyback all from FY0;
 * a reported 0 after a paying year is 'stopped'); 'missing' when FY0 has no line but FY−1 paid; 0 marked 'stopped'
 * when FY0 and FY−1 paid nothing but an older year did; 'assumed_zero' when no year paid. */
function divSource(s: Series): { div: LtSustain['div']; basis: LtSustain['divBasis']; y: Vals } {
  const t = s.ttm!
  if (t.div === undefined) return { div: 'missing', basis: null, y: t }
  if (ok(t.div)) return { div: 'reported', basis: 'ttm', y: t }
  const [f0, f1] = s.fy
  const paidOlder = s.fy.slice(1).some(y => pos(y.div))
  if (f0 && ok(f0.div)) return { div: f0.div > 0 ? 'reported' : paidOlder ? 'stopped' : 'assumed_zero', basis: 'fy0', y: f0 }
  if (f1 && pos(f1.div)) return { div: 'missing', basis: null, y: t }
  return { div: paidOlder ? 'stopped' : 'assumed_zero', basis: null, y: t }
}

/** ROE and payout of the dividend year (TTM, or FY0 when the TTM dividend line is null) → gSust, and gSustBB with that
 * year's buybacks counted as payout too (stricter, information). ROE uses the equity at the start of the TTM year
 * (balPrev), else the end-of-period equity (roeBasis 'end'). Null, with why: 'missing_equity' (no equity on either
 * balance sheet), 'non_positive' (net income or equity ≤ 0), 'missing_div' (series stored before dividends were read,
 * or FY0 without a dividend line after a paying FY−1). */
export function sustainableGrowth(s: Series | null | undefined): LtSustain | null {
  const t = s?.ttm
  if (!s || !t) return null
  const startEq = s.balPrev?.equity
  const roeBasis: LtSustain['roeBasis'] = ok(startEq) ? 'start' : 'end'
  const eq = ok(startEq) ? startEq : s.bal?.equity ?? null
  const src = divSource(s)
  const ni = src.y.ni
  const base: LtSustain = { v: 1, roe: null, roeBasis, payout: null, gSust: null, gSustBB: null, div: src.div, divBasis: src.basis, why: null }
  if (!ok(eq)) return { ...base, why: 'missing_equity' }
  if (!ok(ni) || ni <= 0 || eq <= 0) return { ...base, why: 'non_positive' }
  const roe = ni / eq
  if (src.div === 'missing') return { ...base, roe, why: 'missing_div' }
  const d = src.div === 'reported' ? (src.y.div as number) : 0
  const payout = d / ni
  const bb = ok(src.y.buyback) ? src.y.buyback : 0
  return { ...base, roe, payout, gSust: (1 - payout) * roe, gSustBB: (1 - (d + bb) / ni) * roe }
}

/** The flag for the ValueCard warning 'g_above_sustainable' (site adds that key to ValueWarning with its text):
 * g (fraction) > gSust + LT_SUST_TOL; null when either is unknown. */
export function gAboveSustainable(g: Num | undefined, s: LtSustain | null | undefined): boolean | null {
  return ok(g) && ok(s?.gSust) ? g > s!.gSust! + LT_SUST_TOL : null
}

/** A stored gs (lt_metrics.m) → LtSustain, or undefined when it is not one. */
export function toSustain(x: unknown): LtSustain | undefined {
  if (!x || typeof x !== 'object') return undefined
  const o = x as Record<string, unknown>
  if (o.v !== 1) return undefined
  const n = (k: string): Num => (ok(o[k] as Num) ? (o[k] as number) : null)
  return {
    v: 1, roe: n('roe'), roeBasis: o.roeBasis === 'end' ? 'end' : 'start', payout: n('payout'), gSust: n('gSust'), gSustBB: n('gSustBB'),
    div: o.div === 'reported' || o.div === 'assumed_zero' || o.div === 'stopped' ? o.div : 'missing',
    divBasis: o.divBasis === 'ttm' || o.divBasis === 'fy0' ? o.divBasis : null,
    why: o.why === 'non_positive' || o.why === 'missing_div' || o.why === 'missing_equity' ? o.why : null,
  }
}
