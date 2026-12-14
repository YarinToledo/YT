/** The course calculator's sensitivity to r (Damodaran, docs/knowledge/damodaran/vs-lax.md, "ריבית ואינפלציה"): the
 * fair value and the margin at r − 1, r and r + 1 point, the exit P/E and everything else held. Information only: the
 * calculator, its default r and the value rule are unchanged; the middle row is the calculator's own result.
 * Site only (ltValue.ts, synced to Deno, is not touched). */
import type { CheckAt } from './ltCriteria'
import type { ValueResult } from './ltTypes'
import { fairValue, marginPctOf } from './ltValue'

export interface SensitivityRow {
  /** r in percent units. */
  waccPct: number
  fair: number
  marginPct: number
  /** Against the minimum margin. */
  pass: boolean
  /** The calculator's own r. */
  base: boolean
}

/** r ± `stepPct` points at the multiple the value rule checks (value.checkAt: low, mid or high), so each row's mark
 * agrees with the calculator's chip. A row whose r would not be above zero is left out. */
export function waccSensitivity(v: ValueResult, price: number, minMarginPct: number, checkAt: CheckAt = 'mid', stepPct = 1): SensitivityRow[] {
  const rows: SensitivityRow[] = []
  for (const d of [-stepPct, 0, stepPct]) {
    const base = d === 0
    const r = v.wacc + d / 100
    if (r <= 0) continue
    const fair = base ? v.fair[checkAt] : fairValue(v.eps, v.g, r, v.multiple[checkAt], v.years)
    const marginPct = base ? v.marginPct[checkAt] : marginPctOf(fair, price)
    rows.push({ waccPct: r * 100, fair, marginPct, pass: marginPct >= minMarginPct - 1e-9, base })
  }
  return rows
}

/** The English keys ValueCard shows for the sensitivity, for the Hebrew test. */
export const SENSITIVITY_KEYS: readonly string[] = [
  'Sensitivity to r (±{n} point) at exit P/E {pe}',
  'r (WACC)',
  'The exit P/E is held. When rates rise the exit P/E usually falls too, so the real effect is larger (Damodaran). Information only: the calculator uses the r above.',
]
