import type { TradeInput } from './types'

const NO_STOP_KEY = 'Enter a stop loss. Only a long-term holding can be recorded without one.'

/** Mirrors the CHECK constraints in the database so errors show up before saving. */
export function validateTrade(t: TradeInput): string | null {
  if (!/^[A-Z0-9.\-]{1,12}$/.test(t.symbol)) return 'Symbol must be 1–12 letters, digits, dots or dashes.'
  if (!(t.entry_price > 0)) return 'Entry price must be positive.'
  if (t.stop_loss == null) {
    // Only a long-term LONG holding may go without a stop (trades_stop_required in the database).
    if (!(t.investment_horizon === 'LONG_TERM' && t.direction === 'LONG')) return NO_STOP_KEY
  } else if (!(t.stop_loss > 0)) return 'Stop loss must be positive.'
  if (!(t.quantity > 0)) return 'Quantity must be positive.'
  if (t.fees < 0) return 'Fees cannot be negative.'
  if (t.stop_loss != null && t.direction === 'LONG' && t.stop_loss >= t.entry_price) return 'For a LONG, the stop must be below entry.'
  if (t.stop_loss != null && t.direction === 'SHORT' && t.stop_loss <= t.entry_price) return 'For a SHORT, the stop must be above entry.'
  if (t.take_profit != null) {
    if (!(t.take_profit > 0)) return 'Target must be positive.'
    if (t.direction === 'LONG' && t.take_profit <= t.entry_price) return 'For a LONG, the target must be above entry.'
    if (t.direction === 'SHORT' && t.take_profit >= t.entry_price) return 'For a SHORT, the target must be below entry.'
  }
  if (t.status === 'OPEN' && !t.opened_at) return 'An open trade needs an open time.'
  if (t.status === 'CLOSED') {
    if (!(t.exit_price != null && t.exit_price > 0)) return 'Enter the exit price.'
    if (!t.closed_at || !t.opened_at) return 'A closed trade needs open and close times.'
    if (new Date(t.closed_at) < new Date(t.opened_at)) return 'Close time is before open time.'
  }
  if (t.best_price != null) {
    if (!(t.best_price > 0)) return 'Best price must be positive.'
    if (t.direction === 'LONG' && t.best_price < t.entry_price) return 'For a LONG, the best price reached is at or above entry.'
    if (t.direction === 'SHORT' && t.best_price > t.entry_price) return 'For a SHORT, the best price reached is at or below entry.'
  }
  if (t.eod_price != null && !(t.eod_price > 0)) return 'End-of-day price must be positive.'
  return null
}

/** A holding without a stop may only be a long-term LONG (trades_stop_required): its horizon cannot be changed away from long term. */
/** Shown next to a locked horizon select. */
export const NO_STOP_HORIZON = 'No stop recorded, so this holding can only be long term. Add a stop (Edit) to change it.'
export const horizonLocked = (t: { stop_loss: number | null }) => t.stop_loss == null

/** A translation key for a database error the user can act on, or null to show the raw message. */
export function dbErrorKey(message: string): string | null {
  if (/trades_stop_required/.test(message)) return NO_STOP_KEY
  return null
}

export const parseNum = (s: string): number | null => {
  if (s.trim() === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

export const normalizeSymbol = (s: string) => s.trim().toUpperCase()
