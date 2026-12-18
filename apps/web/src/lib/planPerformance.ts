import type { Trade } from './types'
import type { Closes } from './ltTrack'

const SECTOR: Record<string, string> = {
  technology: 'XLK', 'information technology': 'XLK',
  'communication services': 'XLC', 'consumer discretionary': 'XLY', 'consumer cyclical': 'XLY',
  'consumer staples': 'XLP', 'consumer defensive': 'XLP', energy: 'XLE',
  financials: 'XLF', 'financial services': 'XLF', healthcare: 'XLV', 'health care': 'XLV',
  industrials: 'XLI', materials: 'XLB', 'basic materials': 'XLB', 'real estate': 'XLRE', utilities: 'XLU',
}
export const sectorBenchmark = (sector: string | null) => sector ? SECTOR[sector.trim().toLowerCase()] ?? null : null
const valid = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
export function dateMonthsBefore(day: string, months: number) {
  const d = new Date(day + 'T12:00:00Z'), original = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - months)
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(original, last))
  return d.toISOString().slice(0, 10)
}
function recent(day: string, reference: string) {
  const age = (Date.parse(reference) - Date.parse(day)) / 86_400_000
  return age >= 0 && age <= 7
}

export function relativeReturn(closes: Closes, symbol: string, sector: string, start: string, end: string) {
  if (!closes[symbol] || !closes[sector]) return null
  const s = closes[symbol], b = closes[sector]
  const shared = Object.keys(s).filter(d => valid(s[d]) && valid(b[d])).sort().reverse()
  const a = shared.find(d => recent(d, start)), z = shared.find(d => recent(d, end))
  if (!a || !z || a >= z) return null
  return { from: a, to: z, stock: s[z] / s[a] - 1, benchmark: b[z] / b[a] - 1 }
}
export function actualStockReturns(trades: Trade[], prices: Record<string, number | null>) {
  const rows = new Map<string, { cost: number; pnl: number; missing: number }>()
  for (const t of trades) {
    if (t.investment_horizon !== 'LONG_TERM' || t.direction !== 'LONG' || !['OPEN', 'CLOSED'].includes(t.status)) continue
    const row = rows.get(t.symbol) ?? { cost: 0, pnl: 0, missing: 0 }
    rows.set(t.symbol, row)
    const endpoint = t.status === 'OPEN' ? prices[t.symbol] : t.exit_price
    const cost = t.entry_price * t.quantity
    if (valid(cost)) row.cost += cost
    if (!valid(cost) || !valid(endpoint) || !Number.isFinite(t.fees)) row.missing++
    else row.pnl += endpoint * t.quantity - cost - t.fees
  }
  const result = [...rows].map(([symbol, x]) => ({ symbol, ...x, return: x.cost > 0 && x.missing === 0 ? x.pnl / x.cost : null }))
  const totalCost = result.reduce((a, r) => a + r.cost, 0)
  const pnl = result.reduce((a, r) => a + r.pnl, 0)
  const missing = result.reduce((a, r) => a + r.missing, 0)
  return { rows: result, missing, total: totalCost > 0 && !missing ? pnl / totalCost : null, pnl }
}
