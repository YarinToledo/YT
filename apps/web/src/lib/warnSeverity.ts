/** How loud each calculator warning is on screen (site goal 2). Display only: no rule reads it, and the rule screen's
 * pass or fail is unchanged. The levels are an assumption for qa and the manager to review:
 *   high: the result rests on something the lesson rejects or that points the other way (below the lesson's analyst
 *         minimum, falling estimates);
 *   medium: the result is usable but an input is weaker or mixed (thin coverage, mixed bases, a typed multiple
 *           outside the range, a fallback WACC, an adjusted EPS, an estimate year too near, no forward estimate: the
 *           value then rests on a typed multiple, as with multiple_outside);
 *   low: a note on what the calculator chose (an ignored single estimate, the default multiple). */
import type { ValueWarning } from './ltTypes'

export type Severity = 'high' | 'medium' | 'low'

export const WARN_SEVERITY: Record<ValueWarning, Severity> = {
  few_analysts: 'high',
  earnings_down: 'high',
  low_coverage: 'medium',
  basis_mix: 'medium',
  multiple_outside: 'medium',
  wacc_fallback: 'medium',
  adjusted_ignored: 'medium',
  eps_adjusted: 'medium',
  year_too_near: 'medium',
  no_forward: 'medium',
  single_analyst: 'low',
  multiple_default: 'low',
}

/** Sort order on screen: high first. */
export const SEVERITY_RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 }

/** A code's level; an unknown code (a newer server) counts as medium. */
export const severityOf = (w: string): Severity => WARN_SEVERITY[w as ValueWarning] ?? 'medium'

export const SEVERITY_LABEL: Record<Severity, string> = { high: 'Important', medium: 'Caution', low: 'Info' }

/** The English keys WarnList shows, for the Hebrew test. */
export const SEVERITY_KEYS: readonly string[] = Object.values(SEVERITY_LABEL)
