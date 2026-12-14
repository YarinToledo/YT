// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Growth the company can fund from its earnings: g = (1 − payout) × ROE (Damodaran V-s8, LB-3; damodaran-additions-spec
 * §א). Information only: no rule reads it. Pure (synced to Deno). Fractions throughout. */
import type { LtSustain, Num, Series } from './ltTypes.ts'

/** The typed g counts as above the sustainable growth when it exceeds gSust by more than this (A). */
export const LT_SUST_TOL = 0.02

const ok = (x: Num | undefined): x is number => typeof x === 'number' && Number.isFinite(x)

/** TTM payout and ROE → gSust, and gSustBB with buybacks counted as payout too (stricter, information).
 * ROE uses the equity at the start of the TTM year (balPrev), else the end-of-period equity (roeBasis 'end').
 * A missing dividend line in a series stored before phase 1b (`div` absent) gives null; a 1b series without a
 * reported dividend (`div` null) counts it as 0. Non-positive net income or equity gives null. */
export function sustainableGrowth(s: Series | null | undefined): LtSustain | null {
  const t = s?.ttm
  if (!s || !t) return null
  const startEq = s.balPrev?.equity
  const roeBasis: LtSustain['roeBasis'] = ok(startEq) ? 'start' : 'end'
  const eq = ok(startEq) ? startEq : s.bal?.equity ?? null
  const ni = t.ni
  const div: LtSustain['div'] = t.div === undefined ? 'missing' : ok(t.div) ? 'reported' : 'assumed_zero'
  const base: LtSustain = { v: 1, roe: null, roeBasis, payout: null, gSust: null, gSustBB: null, div, why: null }
  if (!ok(ni) || ni <= 0 || !ok(eq) || eq <= 0) return { ...base, why: 'non_positive' }
  const roe = ni / eq
  if (div === 'missing') return { ...base, roe, why: 'missing_div' }
  const d = ok(t.div) ? t.div : 0
  const payout = d / ni
  const bb = ok(t.buyback) ? t.buyback : 0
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
    div: o.div === 'reported' || o.div === 'assumed_zero' ? o.div : 'missing',
    why: o.why === 'non_positive' || o.why === 'missing_div' ? o.why : null,
  }
}
