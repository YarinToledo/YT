/** Currency consistency for the calculator's g (Damodaran V-s8; damodaran-additions-spec §ג): growth and the discount
 * rate in one currency. A warning only: the calculator keeps the g that was entered (courseValue is unchanged), and no
 * inflation rate has a default, since no current source for one was checked. */
import type { LtMetrics } from './ltTypes'

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

/** The warning when the filings are in another currency (m.cur, from the series) or the company files as a foreign
 * private issuer (20-F / 40-F: flag foreign_filer). */
export function gCurrencyWarning(m: Pick<LtMetrics, 'cur' | 'flags'> | null | undefined): { cur: string } | null {
  if (!m) return null
  return m.cur !== 'USD' || m.flags.includes('foreign_filer') ? { cur: m.cur } : null
}

/** g in USD = (1 + g_local) × (1 + π_US) ÷ (1 + π_local) − 1; fractions. Null unless all three are given. */
export function gUsd(gLocal: number | null, piUs: number | null, piLocal: number | null): number | null {
  if (!finite(gLocal) || !finite(piUs) || !finite(piLocal) || gLocal <= -1 || piUs <= -1 || piLocal <= -1) return null
  return (1 + gLocal) * (1 + piUs) / (1 + piLocal) - 1
}

/** The English keys ValueCard shows for the warning, for the Hebrew test. */
export const CURRENCY_KEYS: readonly string[] = [
  'The filings are in {cur}. If the g entered is EPS growth in the local currency, a WACC in dollars needs g in dollars:',
  'Foreign filer: the filings are in dollars, but the business may grow in a local currency.',
  'A WACC in dollars needs g in dollars:',
  'US inflation % (optional)',
  'Local inflation % (optional)',
  'g in dollars: {g}. Information only: the calculator uses the g entered.',
  'No inflation rate is filled in for you: enter both to see g in dollars.',
]
