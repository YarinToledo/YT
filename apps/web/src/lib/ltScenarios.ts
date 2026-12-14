/** Bear / base / bull around the course calculator (site goal 4). Site only: information, no rule reads it, and it is
 * not synced to the server. An assumption for research and the manager to review:
 *   base = the calculator itself (entered g, middle exit multiple);
 *   bear = the lower of the entered g and the company's own revenue growth (lc.gUse, basis lc.gBasis), with the lower
 *          exit multiple; bull = the higher of the two, with the higher multiple;
 *   r, the EPS and the years stay the calculator's.
 * Revenue growth stands in for EPS growth until the server has a five-year EPS average (backend, after research decides
 * how to treat EPS ≤ 0). */
import type { ValueResult } from './ltTypes'
import { annualPctOf, fairValue, marginPctOf } from './ltValue'

/** The entered g is flagged when it is more than this many points above the revenue history (A). */
export const G_GAP_PTS = 5

export type ScenarioKey = 'bear' | 'base' | 'bull'
export interface ScenarioRow { key: ScenarioKey; g: number; gFrom: 'entered' | 'history'; multiple: number; fair: number; marginPct: number; annualPct: number }
export interface RevenueHistory { gUse: number | null | undefined; gBasis: '5y' | '3y' | '1y' | null | undefined }
export interface Scenarios { rows: [ScenarioRow, ScenarioRow, ScenarioRow]; hist: { g: number; basis: '5y' | '3y' | '1y' | null } | null; gAbove: boolean }

const ok = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

export function scenarios(v: ValueResult, price: number, h: RevenueHistory | null | undefined): Scenarios {
  const hist = h && ok(h.gUse) && h.gUse > -1 ? { g: h.gUse, basis: h.gBasis ?? null } : null
  const lo = Math.min(v.multiple.low, v.multiple.high), hi = Math.max(v.multiple.low, v.multiple.high)
  const row = (key: ScenarioKey, g: number, gFrom: ScenarioRow['gFrom'], multiple: number): ScenarioRow => {
    const fair = fairValue(v.eps, g, v.wacc, multiple, v.years)
    return { key, g, gFrom, multiple, fair, marginPct: marginPctOf(fair, price), annualPct: annualPctOf(v.eps, g, multiple, price, v.years) }
  }
  const histLower = hist != null && hist.g < v.g
  const histHigher = hist != null && hist.g > v.g
  return {
    rows: [
      row('bear', histLower ? hist!.g : v.g, histLower ? 'history' : 'entered', lo),
      row('base', v.g, 'entered', v.multiple.mid),
      row('bull', histHigher ? hist!.g : v.g, histHigher ? 'history' : 'entered', hi),
    ],
    hist,
    // Compared in rounded basis points so a gap of exactly G_GAP_PTS is not flagged by float noise.
    gAbove: hist != null && Math.round((v.g - hist.g) * 10000) > G_GAP_PTS * 100,
  }
}

export const SCENARIO_LABEL: Record<ScenarioKey, string> = { bear: 'Bear', base: 'Base', bull: 'Bull' }
export const BASIS_TEXT = { '5y': 'by revenue growth over 5 fiscal years', '3y': 'by revenue growth over 3 fiscal years', '1y': 'by revenue growth over the last 12 months' } as const
export const SCENARIO_TEXT = {
  title: 'Scenarios (information only)',
  g: 'Growth (g)',
  exitPe: 'Exit P/E',
  fair: 'Fair value',
  margin: 'Margin',
  annual: 'Implied %/year',
  entered: 'entered',
  history: 'history',
  histLine: 'Company history: {g}/year {basis}.',
  noHist: 'No revenue history: only the exit multiple varies.',
  above: 'The g entered ({g}) is more than {n} points above the company’s revenue growth ({h}, {basis}).',
  note: 'Bear and bull take the lower and higher of the entered g and the revenue history, with the lower and higher exit multiple; r and the EPS stay the same. Revenue stands in for EPS growth for now. Information only: not a forecast and not a rule.',
} as const

/** The English keys Scenarios shows, for the Hebrew test. */
export const SCENARIO_KEYS: readonly string[] = [...Object.values(SCENARIO_LABEL), ...Object.values(BASIS_TEXT), ...Object.values(SCENARIO_TEXT)]
