export type Direction = 'LONG' | 'SHORT'
export type TradeStatus = 'PLANNED' | 'OPEN' | 'CLOSED' | 'CANCELLED'

export interface AccountSettings {
  starting_capital: number
  risk_per_trade_pct: number
  daily_loss_limit_pct: number
  weekly_loss_limit_pct: number
  min_reward_risk: number
  max_open_positions: number
  fractional_shares: boolean
}

export interface Trade {
  id: string
  symbol: string
  company: string | null
  investment_horizon?: 'LONG_TERM' | 'SHORT_TERM' | null
  direction: Direction
  status: TradeStatus
  entry_price: number
  /** Null only on a long-term LONG holding recorded without a stop (the database enforces this). */
  stop_loss: number | null
  take_profit: number | null
  quantity: number
  exit_price: number | null
  /** Best price reached after entry before any stop-out (highest for LONG, lowest for SHORT). Optional. */
  best_price?: number | null
  /** End-of-day price while still in the trade; the stop price if stopped out. Optional. */
  eod_price?: number | null
  fees: number
  opened_at: string | null
  closed_at: string | null
  setup: string | null
  notes: string | null
  /** Trade review (migration trade_review): mistake and emotion ids from lib/tradeReview, and the rules checklist.
   * Optional: absent until the migration is applied. */
  mistakes?: string[]
  emotions?: string[]
  checklist?: { v: number; items: Record<string, boolean> } | null
  created_at: string
}

export type TradeInput = Omit<Trade, 'id' | 'created_at'>

/** A deposit (amount > 0) or withdrawal (amount < 0) after the starting capital. */
export interface CashFlow {
  id: string
  flow_date: string   // YYYY-MM-DD
  amount: number
  note: string | null
}

export interface WatchItem {
  symbol: string
  company: string | null
  note: string | null
  created_at: string
}

export const DEFAULT_SETTINGS: AccountSettings = {
  starting_capital: 1000,
  risk_per_trade_pct: 1.5,
  daily_loss_limit_pct: 3,
  weekly_loss_limit_pct: 6,
  min_reward_risk: 3,
  max_open_positions: 2,
  fractional_shares: true,
}
