/** Analyst rating as plain counts, no consensus and no emphasis (Yarin, 18.12). */
type N = number | null | undefined
export type GradeCounts = { strongBuy: N; buy: N; hold: N; sell: N; strongSell: N }
export type AnalystCounts = { buyers: number | null; holders: number | null; sellers: number | null }

const ok = (n: N): n is number => typeof n === 'number' && isFinite(n)
const sum = (a: N, b: N) => (ok(a) && ok(b) ? a + b : null)

export function analystCounts(c: GradeCounts): AnalystCounts {
  return { buyers: sum(c.strongBuy, c.buy), holders: ok(c.hold) ? c.hold : null, sellers: sum(c.sell, c.strongSell) }
}

type T = (s: string, v?: Record<string, string | number>) => string
const PART = {
  buyers: ['{n} buyer', '{n} buyers', 'Buyers: missing'],
  holders: ['{n} holder', '{n} holders', 'Holders: missing'],
  sellers: ['{n} seller', '{n} sellers', 'Sellers: missing'],
} as const

/** "12 buyers, 5 holders, 1 seller"; a missing count reads as missing, never 0. */
export function analystLine(c: AnalystCounts, t: T): string {
  return (Object.keys(PART) as (keyof AnalystCounts)[]).map(k => {
    const n = c[k]
    if (n == null) return t(PART[k][2])
    return t(PART[k][n === 1 ? 0 : 1], { n })
  }).join(', ')
}
