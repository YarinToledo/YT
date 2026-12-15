/** The 95% Wilson range of a win rate (damodaran-additions-spec §ד; Statistics 101, ST-6A; vs-lax.md line 216).
 * Better than Wald at small n. Information only: no rule or threshold reads it.
 *   center = (p + z²/2n) ÷ (1 + z²/n);  half = z·√(p(1−p)/n + z²/4n²) ÷ (1 + z²/n) */

/** Below this many trades the range is shown in grey as a small sample: the target sweep's MIN_SAMPLE. */
export const SMALL_SAMPLE = 20
const Z = 1.96

/** The range for win rate `p` over `n` decided trades; null when there is no sample. */
export function wilson(p: number | null | undefined, n: number): { lo: number; hi: number } | null {
  if (p == null || !Number.isFinite(p) || !(n > 0) || p < 0 || p > 1) return null
  const z2 = Z * Z
  const d = 1 + z2 / n
  const center = (p + z2 / (2 * n)) / d
  const half = (Z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))) / d
  return { lo: Math.max(0, center - half), hi: Math.min(1, center + half) }
}

/** The English keys WinRange shows, for the Hebrew test. */
export const WILSON_KEYS: readonly string[] = [
  'range {range} · n={n}',
  'small sample',
  'no sample',
  '95% range of the win rate (Wilson). Past trades; it does not predict the next ones.',
]

/** Win rates the lessons state in the scanner's strategy rules (StrategyScanCard RULES), with n when the lesson gives
 * one: SC Swing 3R, 56% (sc-swing@05:56–09:00; the 53-trade count in the code had no source and is held until the lesson's table is checked); Day After 1.7R, 61% with no count (day-after@05:19–06:11). */
export const LESSON_WIN: Partial<Record<string, { p: number; n: number | null }>> = { scSwing: { p: 0.56, n: null }, dayAfter: { p: 0.61, n: null } }
/** The sample sizes shown when the lesson gives no n (spec §ד: one fixed wording, the same function). */
export const EXAMPLE_N: readonly number[] = [20, 50, 100]
export const LESSON_NO_N = 'n not known. For example, at n=20 the range is {a}, at n=50 {b}, at n=100 {c}.'
export const LESSON_WIN_KEYS: readonly string[] = [LESSON_NO_N, 'Lesson: {p}', ...WILSON_KEYS]
