// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Growth the company can fund from its earnings: g = (1 − payout) × ROE (Damodaran V-s8, LB-3; damodaran-additions-spec
 * §א). Information only: no rule reads it. Pure (synced to Deno). Fractions throughout. */
import type { LtSustain, Num, Series, Vals } from './ltTypes.ts'

/** The typed g counts as above the sustainable growth when it exceeds gSust by more than this (A). */
export const LT_SUST_TOL = 0.02

const ok = (x: Num | undefined): x is number => typeof x === 'number' && Number.isFinite(x)

const pos = (x: Num | undefined): boolean => ok(x) && x > 0

/** Where the payout comes from (spec §א v3). The 1b series (`ttm.div` not undefined):
 * - TTM reports a dividend: TTM ('reported'; when it is ≤ 0, 'stopped' after a paying FY0…FY−5 (v6, "stopped (reported
 *   0)", no year), else 'reported_zero').
 * - TTM line null (e.g. GOOGL's 2026 10-Qs moved to another tag): FY0 when it reports one, with payout, ROE and buyback
 *   from FY0 ('reported'; a 0 after a paying year is 'stopped', else 'reported_zero'); 'missing' when FY0 has no line
 *   but FY−1 paid; payout 0 'stopped' when an older year paid.
 * - Values exist but none is > 0: 'reported_zero'. No value at all in TTM or any year: 'missing', why 'no_div_tag'
 *   (no tag in SEC: not assumed 0; gSustMax = ROE is the bound). */
function divSource(s: Series): { div: LtSustain['div']; basis: LtSustain['divBasis']; y: Vals; noTag?: true } {
  const t = s.ttm!
  if (t.div === undefined) return { div: 'missing', basis: null, y: t }
  const paidAny = s.fy.some(y => pos(y.div))
  if (ok(t.div)) return { div: t.div > 0 ? 'reported' : paidAny ? 'stopped' : 'reported_zero', basis: 'ttm', y: t }
  const [f0, f1] = s.fy
  const paidOlder = s.fy.slice(1).some(y => pos(y.div))
  if (f0 && ok(f0.div)) return { div: f0.div > 0 ? 'reported' : paidOlder ? 'stopped' : 'reported_zero', basis: 'fy0', y: f0 }
  if (f1 && pos(f1.div)) return { div: 'missing', basis: null, y: t }
  if (paidOlder) return { div: 'stopped', basis: null, y: t }
  if (s.fy.some(y => ok(y.div))) return { div: 'reported_zero', basis: null, y: t }
  return { div: 'missing', basis: null, y: t, noTag: true }
}

/** ROE and payout of the dividend year (TTM, or FY0 when the TTM dividend line is null) → gSust, and gSustBB with that
 * year's buybacks counted as payout too (stricter, information). ROE uses the equity at the start of that year (TTM:
 * balPrev; FY0: the end of FY−1), else at its end (roeBasis 'end': bal; the end of FY0). Null, with why: 'missing_equity' (no equity on either
 * balance sheet), 'non_positive' (net income or equity ≤ 0), 'missing_div' (series stored before dividends were read,
 * or FY0 without a dividend line after a paying FY−1), 'no_div_tag' (no dividend value at all: gSustMax = ROE, the
 * bound with payout 0, is set instead). A dividend ≤ 0 counts as 0. */
export function sustainableGrowth(s: Series | null | undefined): LtSustain | null {
  const t = s?.ttm
  if (!s || !t) return null
  const src = divSource(s)
  // Equity at the start of the dividend year, else at its end (spec §א v4): TTM → balPrev, else bal; FY0 → the end of
  // FY−1, else the end of FY0 (never balPrev: it belongs to another period).
  const fy0 = src.basis === 'fy0'
  const startEq = fy0 ? s.fy[1]?.equity : s.balPrev?.equity
  const endEq = fy0 ? s.fy[0]?.equity : s.bal?.equity
  const roeBasis: LtSustain['roeBasis'] = ok(startEq) ? 'start' : 'end'
  const eq = ok(startEq) ? startEq : endEq ?? null
  const ni = src.y.ni
  const fyEnd = fy0 || (src.div === 'stopped' && src.basis !== 'ttm') ? s.fy[0]?.end ?? null : null
  const base: LtSustain = { v: 1, roe: null, roeBasis, payout: null, gSust: null, gSustBB: null, gSustMax: null, div: src.div, divBasis: src.basis, fyEnd, why: null }
  if (!ok(eq)) return { ...base, why: 'missing_equity' }
  if (!ok(ni) || ni <= 0 || eq <= 0) return { ...base, why: 'non_positive' }
  const roe = ni / eq
  if (src.noTag) return { ...base, roe, gSustMax: roe, why: 'no_div_tag' }
  if (src.div === 'missing') return { ...base, roe, why: 'missing_div' }
  const d = src.div === 'reported' ? Math.max(0, src.y.div as number) : 0
  const payout = d / ni
  const bb = ok(src.y.buyback) ? src.y.buyback : 0
  return { ...base, roe, payout, gSust: (1 - payout) * roe, gSustBB: (1 - (d + bb) / ni) * roe }
}

/** What the g check runs against: gSust, else the upper bound gSustMax ('max': shown as "upper bound", dividend
 * unknown); null when neither is known. */
export function gSustBound(s: LtSustain | null | undefined): { v: number; kind: 'gSust' | 'max' } | null {
  if (ok(s?.gSust)) return { v: s!.gSust!, kind: 'gSust' }
  if (ok(s?.gSustMax)) return { v: s!.gSustMax!, kind: 'max' }
  return null
}

/** The flag for the ValueCard warning 'g_above_sustainable' (site adds that key to ValueWarning with its text):
 * g (fraction) > bound + LT_SUST_TOL, the bound from gSustBound (mark it "upper bound" when its kind is 'max');
 * null when either is unknown. */
export function gAboveSustainable(g: Num | undefined, s: LtSustain | null | undefined): boolean | null {
  const b = gSustBound(s)
  return ok(g) && b ? g > b.v + LT_SUST_TOL : null
}

/** A stored gs (lt_metrics.m) → LtSustain, or undefined when it is not one. */
export function toSustain(x: unknown): LtSustain | undefined {
  if (!x || typeof x !== 'object') return undefined
  const o = x as Record<string, unknown>
  if (o.v !== 1) return undefined
  const n = (k: string): Num => (ok(o[k] as Num) ? (o[k] as number) : null)
  return {
    v: 1, roe: n('roe'), roeBasis: o.roeBasis === 'end' ? 'end' : 'start', payout: n('payout'), gSust: n('gSust'), gSustBB: n('gSustBB'), gSustMax: n('gSustMax'),
    div: o.div === 'reported' || o.div === 'reported_zero' || o.div === 'assumed_zero' || o.div === 'stopped' ? o.div : 'missing',
    divBasis: o.divBasis === 'ttm' || o.divBasis === 'fy0' ? o.divBasis : null,
    fyEnd: typeof o.fyEnd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.fyEnd) ? o.fyEnd : null,
    why: o.why === 'non_positive' || o.why === 'missing_div' || o.why === 'missing_equity' || o.why === 'no_div_tag' ? o.why : null,
  }
}
