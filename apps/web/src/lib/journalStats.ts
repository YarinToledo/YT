import { rAt, rMultiple, tradeStats } from './calc'
import type { Trade } from './types'

export type JournalHorizon = 'LONG_TERM' | 'SHORT_TERM' | 'UNCLASSIFIED'
export function journalHorizon(trade: Pick<Trade, 'investment_horizon'>): JournalHorizon {
  return trade.investment_horizon ?? 'UNCLASSIFIED'
}

export const journalSetup = (trade: Pick<Trade, 'setup'>) => trade.setup?.trim().toLowerCase() || ''

export function journalStats(trades: readonly Trade[]) {
  const closed = trades.filter(t => t.status === 'CLOSED')
  const realized = closed.map(rMultiple).filter((value): value is number => value != null && Number.isFinite(value))
  const favorable = closed.map(t => rAt(t, t.best_price)).filter((value): value is number => value != null && Number.isFinite(value))
  const pnl = tradeStats(closed)
  return {
    closed: closed.length,
    realizedCount: realized.length,
    average: realized.length ? realized.reduce((sum, v) => sum + v, 0) / realized.length : null,
    profitable: pnl.wins,
    decided: pnl.wins + pnl.losses,
    winRate: pnl.winRate,
    reachCount: favorable.length,
    reach2: favorable.filter(v => v >= 2 - 1e-9).length,
    reach3: favorable.filter(v => v >= 3 - 1e-9).length,
  }
}
