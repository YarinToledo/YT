/** Bear / base / bull around the course calculator (site goal 4). Site only: information, no rule reads it, and it is
 * not synced to the server. Research's spec (2026-12-15):
 *   g_bear = min(gUse, g − 5 pts); g_bull = min(max(gUse, g + 5 pts), g + 10 pts), the cap so one unusual year does
 *   not inflate bull; no revenue history: g ± 5 pts. gUse is the company's revenue growth (lc.gUse, basis lc.gBasis).
 *   Multiples: bear at the exit P/E − the first conservative delta (5), base and bull at the exit P/E.
 *   r, the EPS and the years stay the calculator's. No weights and no weighted value.
 *   Bull above the growth the company can fund is marked, by the same test as SustainNote: gAboveSustainable, so
 *   bound + LT_SUST_TOL (research, 2026-12-15: one threshold, not two).
 *   When the exit P/E − the delta is not above 0, bear keeps the exit P/E and says so (bearPeKept).
 * Revenue growth stands in for EPS growth until the server has a five-year EPS average. */
import { gAboveSustainable, gSustBound } from './ltSustainable'
import type { LtSustain, ValueResult } from './ltTypes'
import { annualPctOf, fairValue, marginPctOf } from './ltValue'

/** The g warning shows when the entered g is more than this many points above the revenue history. */
export const G_GAP_PTS = 5
const STEP = 0.05, CAP = 0.10

export type ScenarioKey = 'bear' | 'base' | 'bull'
/** Where a row's g comes from: the g entered, the revenue history, g − 5 or g + 5 points, or the g + 10 cap. */
export type GFrom = 'entered' | 'history' | 'down' | 'up' | 'cap'
export interface ScenarioRow { key: ScenarioKey; g: number; gFrom: GFrom; multiple: number; fair: number; marginPct: number; annualPct: number; aboveSust: boolean }
export interface RevenueHistory { gUse: number | null | undefined; gBasis: '5y' | '3y' | '1y' | null | undefined }
export interface Scenarios {
  rows: [ScenarioRow, ScenarioRow, ScenarioRow]
  hist: { g: number; basis: '5y' | '3y' | '1y' | null } | null
  /** The g warning: g more than G_GAP_PTS above the history, or the history ≤ 0 while g > 0. */
  gAbove: boolean
  /** The bound bull is checked against (gSust, or gSustMax as an upper bound); null when unknown. */
  sust: { v: number; kind: 'gSust' | 'max' } | null
  /** True when the exit P/E − bearDelta is not above 0, so bear keeps the exit P/E. */
  bearPeKept: boolean
}

const ok = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

export function scenarios(v: ValueResult, price: number, h: RevenueHistory | null | undefined, o: { bearDelta: number; sust?: LtSustain | null }): Scenarios {
  const hist = h && ok(h.gUse) && h.gUse > -1 ? { g: h.gUse, basis: h.gBasis ?? null } : null
  const sust = gSustBound(o.sust ?? null)
  const M = v.multiple.mid
  const bearPeKept = !(M - o.bearDelta > 0)
  const bearM = bearPeKept ? M : M - o.bearDelta
  const row = (key: ScenarioKey, g: number, gFrom: GFrom, multiple: number): ScenarioRow => {
    const fair = fairValue(v.eps, g, v.wacc, multiple, v.years)
    return { key, g, gFrom, multiple, fair, marginPct: marginPctOf(fair, price), annualPct: annualPctOf(v.eps, g, multiple, price, v.years), aboveSust: key === 'bull' && gAboveSustainable(g, o.sust ?? null) === true }
  }
  const down = v.g - STEP, up = v.g + STEP, cap = v.g + CAP
  let bear: [number, GFrom] = [down, 'down']
  let bull: [number, GFrom] = [up, 'up']
  if (hist) {
    if (hist.g < down) bear = [hist.g, 'history']
    if (hist.g > cap) bull = [cap, 'cap']
    else if (hist.g > up) bull = [hist.g, 'history']
  }
  return {
    rows: [row('bear', bear[0], bear[1], bearM), row('base', v.g, 'entered', M), row('bull', bull[0], bull[1], M)],
    hist,
    // Compared in rounded basis points so a gap of exactly G_GAP_PTS is not flagged by float noise.
    gAbove: hist != null && (Math.round((v.g - hist.g) * 10000) > G_GAP_PTS * 100 || (hist.g <= 0 && v.g > 0)),
    sust,
    bearPeKept,
  }
}

export const SCENARIO_LABEL: Record<ScenarioKey, string> = { bear: 'Bear', base: 'Base', bull: 'Bull' }
export const BASIS_TEXT = { '5y': 'by revenue growth over 5 fiscal years', '3y': 'by revenue growth over 3 fiscal years', '1y': 'by revenue growth over the last 12 months' } as const
export const G_FROM_TEXT: Record<GFrom, string> = { entered: 'entered', history: 'history', down: 'g − 5 points', up: 'g + 5 points', cap: 'capped at g + 10 points' }
export const SCENARIO_TEXT = {
  title: 'Scenarios (information only)',
  g: 'Growth (g)',
  exitPe: 'Exit P/E',
  fair: 'Fair value',
  margin: 'Margin',
  annual: 'Implied %/year',
  histLine: 'Company history: {g}/year {basis}.',
  noHist: 'No revenue history: bear and bull are g ± 5 points.',
  above: 'The g is {x} points above revenue growth ({basis}): it assumes margin expansion or buybacks.',
  oneYear: '(one year, less stable)',
  aboveSust: 'Above the growth the company can fund ({b}).',
  aboveSustMax: 'Above the upper bound of the growth the company can fund ({b}).',
  noteBear: 'Bear: the lower of the revenue history and g − 5 points, at the exit P/E − {d}.',
  noteBearKept: 'Bear: the lower of the revenue history and g − 5 points. Bear keeps the exit P/E: the exit P/E − {d} would not be above 0.',
  note: 'Bull: the higher of the history and g + 5 points, capped at g + 10, at the exit P/E. r and the EPS stay the same. Revenue stands in for EPS growth for now. Information only: not a forecast and not a rule.',
} as const

/** The English keys Scenarios shows, for the Hebrew test. */
export const SCENARIO_KEYS: readonly string[] = [...Object.values(SCENARIO_LABEL), ...Object.values(BASIS_TEXT), ...Object.values(G_FROM_TEXT), ...Object.values(SCENARIO_TEXT)]
