/** Stock-equivalent exposure of an option (Damodaran F-s9/s13, docs/knowledge/damodaran/vs-lax.md: a call is delta
 * shares plus a loan, so 15–20% of a portfolio in calls is far more exposure than 15–20% in stock):
 *   shares = delta × 100 × contracts;  dollars = shares × spot;  % of the portfolio = dollars ÷ portfolio.
 * The delta is typed by the user from the broker: there is no default and nothing is fetched. A written option has the
 * opposite sign. Information only. Site only (ltOptions.ts, synced to Deno, is not touched). */
import { CONTRACT_SIZE, type OptionKind, type OptionSide } from './ltOptions'

export interface DeltaInput {
  kind: OptionKind
  side: OptionSide
  /** Per share, as the broker shows it: a call 0…1, a put −1…0. Null when the field is empty. */
  delta: number | null
  contracts: number
  spot: number | null
  /** The portfolio base; 0 or less gives no percent. */
  portfolio: number
}
export interface DeltaExposureResult { shares: number; dollars: number; pctOfPortfolio: number | null }

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

export function deltaExposure(i: DeltaInput): DeltaExposureResult | null {
  const { delta, spot, contracts } = i
  if (!finite(delta) || !finite(spot) || spot <= 0 || !finite(contracts) || contracts <= 0) return null
  if (i.kind === 'call' ? delta < 0 || delta > 1 : delta < -1 || delta > 0) return null
  const sign = i.side === 'short' ? -1 : 1
  const shares = sign * delta * CONTRACT_SIZE * contracts
  const dollars = shares * spot
  return { shares, dollars, pctOfPortfolio: finite(i.portfolio) && i.portfolio > 0 ? (dollars / i.portfolio) * 100 : null }
}

/** The English keys the call card shows for the exposure, for the Hebrew test. */
export const DELTA_KEYS: readonly string[] = [
  'Delta (from the broker, optional)',
  'Stock-equivalent exposure',
  '{n} shares · {d}',
  'Exposure = {p} of the portfolio base ({base})',
  'Premium paid = {q} of the base',
  'Delta × 100 × contracts × stock price. A call moves like this many shares, so its real exposure is larger than the premium paid (Damodaran). Information only.',
]
