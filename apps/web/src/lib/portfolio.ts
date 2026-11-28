import type { Trade } from './types'
import type { Quote } from './market'
import { tradePnl } from './calc'

export type Horizon = 'LONG_TERM' | 'SHORT_TERM' | null
export function portfolioSnapshot(trades: Trade[], startingCapital: number, quotes: Record<string, Quote & { at?: number }>, now = Date.now()) {
  const held = trades.filter(t => t.status === 'OPEN' && t.direction === 'LONG')
  const realized = trades.reduce((sum, t) => sum + (tradePnl(t) ?? 0), 0)
  const rows = held.map(trade => {
    const q = quotes[trade.symbol]
    const valid = q?.price != null && Number.isFinite(q.price) && q.price > 0 && q.at != null && q.at <= now && now - q.at <= 15 * 60000
    const price = valid ? q.price! : null
    const cost = trade.entry_price * trade.quantity
    const value = price == null ? null : price * trade.quantity
    const gain = value == null ? null : value - cost - trade.fees
    return { trade, cost, value, price, gain, gainPct: gain == null || cost <= 0 ? null : gain / cost, at: valid ? q.at! : null }
  })
  const cost = rows.reduce((sum, r) => sum + r.cost, 0)
  const complete = rows.every(r => r.value != null)
  const invested = complete ? rows.reduce((sum, r) => sum + r.value!, 0) : cost
  const basis = complete ? 'value' : 'cost'
  const openFees = held.reduce((sum, t) => sum + t.fees, 0)
  const hasShorts = trades.some(t => t.status === 'OPEN' && t.direction === 'SHORT')
  const cash = hasShorts ? null : startingCapital + realized - cost - openFees
  const unrealized = complete ? rows.reduce((sum, r) => sum + r.gain!, 0) : null
  const equity = complete && cash != null ? cash + invested : null
  const buckets = (['LONG_TERM', 'SHORT_TERM', null] as const).map(horizon => {
    const members = rows.filter(r => (r.trade.investment_horizon ?? null) === horizon)
    const amount = members.reduce((sum, r) => sum + (complete ? r.value! : r.cost), 0)
    return { horizon, amount, share: invested > 0 ? amount / invested : null }
  })
  return { rows, cost, invested, basis, buckets, complete, cash, realized, unrealized, equity, hasShorts }
}
