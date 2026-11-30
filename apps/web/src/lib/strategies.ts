/** Strategy tags from the course lessons. Stored in `trades.setup` under a stable English key and shown translated,
 * so the same strategy groups together whichever language it was typed in. Free-text setups still work. */
export const STRATEGIES = ['Gap', 'Day after', 'SC Swing', 'SCM', 'SCR', 'Reversal', 'Bollinger', 'Top 10'] as const

/** Map a typed setup to its strategy key when it matches a key or its label (any case); otherwise keep it as typed. */
export function canonicalSetup(raw: string, labelOf: (k: string) => string = k => k): string | null {
  const s = raw.trim().replace(/\s+/g, ' ')
  if (!s) return null
  const low = s.toLowerCase()
  return STRATEGIES.find(k => k.toLowerCase() === low || labelOf(k).toLowerCase() === low) ?? s
}
