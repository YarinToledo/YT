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
  'range {lo}–{hi} · n={n}',
  'small sample',
  'no sample',
  '95% range of the win rate (Wilson). Past trades; it does not predict the next ones.',
]
