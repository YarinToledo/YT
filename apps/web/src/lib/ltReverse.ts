/** Reverse DCF in g (research's spec, docs/knowledge/reverse-dcf-spec.md, 15.12.2026; feature #7): which yearly EPS
 * growth today's price already implies in the course calculator, with the exit multiple and r held fixed.
 * Information only: no rule reads it, G2 does not change, and it adds no threshold (the marks reuse gAboveSustainable
 * and G_GAP_PTS). Site only, not synced to Deno, like ltScenarios.ts and ltSensitivity.ts. One input solved, the rest
 * fixed (Damodaran, "Uncertainty in Investing and Valuation", damodaran/blog.md "17"). */
import { gSustBound, LT_SUST_TOL } from './ltSustainable'
import { G_GAP_PTS, type RevenueHistory } from './ltScenarios'
import type { CheckAt } from './ltCriteria'
import type { LtSustain, Tri, ValueResult } from './ltTypes'

/** The growth g (fraction) at which FV = E·(1+g)^Y·M ÷ (1+r)^Y gives exactly marginPct over the price, in closed form:
 * ((1 + m)·P·(1+r)^Y ÷ (E·M))^(1/Y) − 1. Null when E, M or P is not above 0, or 1 + r is not above 0. */
export function impliedG(e: number, r: number, m: number, p: number, marginPct = 0, years = 5): number | null {
  if (!(e > 0) || !(m > 0) || !(p > 0) || !(1 + r > 0) || !(years > 0)) return null
  const x = (1 + marginPct / 100) * p * Math.pow(1 + r, years) / (e * m)
  return x > 0 && Number.isFinite(x) ? Math.pow(x, 1 / years) - 1 : null
}

export interface ReverseDcf {
  /** g₀ (fraction) at the low / mid / high exit multiple: the growth at which the price is exactly fair. */
  g0: Tri
  /** The growth that gives exactly minMarginPct, at the checked multiple (the same as saved-scan spec 1.3). */
  gAtMin: number
  /** The analysts' g the calculator uses. */
  analysts: number
  /** The bound g₀ (at checkAt) is above by more than LT_SUST_TOL; null when not above or unknown. */
  aboveSust: { v: number; kind: 'gSust' | 'max' } | null
  /** The revenue history g₀ (at checkAt) is above by more than G_GAP_PTS, or any g₀ > 0 over a history ≤ 0; else null. */
  aboveHist: { g: number; basis: '5y' | '3y' | '1y' | null } | null
  /** g₀ (at checkAt) below 0: the price assumes falling earnings. */
  belowZero: boolean
}

const ok = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

/** The reverse DCF from the calculator's own result: its EPS, r, multiples and years, and the price it was given. */
export function reverseDcf(v: ValueResult, price: number, o: { minMarginPct: number; checkAt: CheckAt; sust?: LtSustain | null; hist?: RevenueHistory | null }): ReverseDcf | null {
  const at = (m: number, margin = 0) => impliedG(v.eps, v.wacc, m, price, margin, v.years)
  const low = at(v.multiple.low), mid = at(v.multiple.mid), high = at(v.multiple.high)
  const gAtMin = at(v.multiple[o.checkAt], o.minMarginPct)
  if (low == null || mid == null || high == null || gAtMin == null) return null
  const g0: Tri = { low, mid, high }
  const g = g0[o.checkAt]
  const b = gSustBound(o.sust ?? null)
  const h = o.hist && ok(o.hist.gUse) && o.hist.gUse > -1 ? { g: o.hist.gUse, basis: o.hist.gBasis ?? null } : null
  // The same tests as Scenarios: the bound plus LT_SUST_TOL, and G_GAP_PTS in rounded basis points.
  const overHist = h != null && (Math.round((g - h.g) * 10000) > G_GAP_PTS * 100 || (h.g <= 0 && g > 0))
  return {
    g0, gAtMin, analysts: v.g,
    aboveSust: b && g > b.v + LT_SUST_TOL ? b : null,
    aboveHist: overHist ? h : null,
    belowZero: g < 0,
  }
}
