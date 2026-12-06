import type { Trade } from './types'
import type { Quote } from './market'
import { staleExchangeDay } from './quoteTime'
import { missingExitTrades, realizedTrades, tradePnl } from './calc'

export type Horizon = 'LONG_TERM' | 'SHORT_TERM' | null
export function portfolioSnapshot(trades: Trade[], startingCapital: number, quotes: Record<string, Quote & { at?: number }>, now = Date.now()) {
  const held = trades.filter(t => t.status === 'OPEN' && t.direction === 'LONG')
  // Closed trades with a known exit price only; the ones without an exit price are listed in `missingExit` (unknown
  // result, review §4.6), never counted as 0.
  const realized = realizedTrades(trades).reduce((sum, t) => sum + (tradePnl(t) ?? 0), 0)
  const missingExit = missingExitTrades(trades)
  const rows = held.map(trade => {
    const q = quotes[trade.symbol]
    const valid = q?.price != null && Number.isFinite(q.price) && q.price > 0 && q.at != null && q.at <= now && now - q.at <= 15 * 60000
      // A price that last traded before the latest session (halted, delisted, a stuck feed) is not a current value.
      && staleExchangeDay(q, now) == null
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
  return { rows, cost, invested, basis, buckets, complete, cash, realized, missingExit, unrealized, equity, hasShorts }
}

/** Cash available in the account, the same figure the portfolio screen shows (portfolioSnapshot `cash`: net deposited
 * capital + realized P&L − cost and fees of open long holdings). It does not depend on prices. null when open short sales
 * make it unknown on this screen. */
export function availableCash(trades: Trade[], capital: number): number | null {
  return portfolioSnapshot(trades, capital, {}).cash
}

export type WithdrawalCheck =
  | { ok: true }
  | { ok: false; key: string; vars: Record<string, number> }

export const WITHDRAWAL_KEYS = Object.freeze({
  noCash: 'There is no available cash to withdraw (available cash {v}).',
  overCash: 'A withdrawal cannot exceed the available cash ({v}).',
  overEquity: 'A withdrawal cannot exceed the account equity ({v}).',
})

/** Whether a new withdrawal of `amount` fits. It is capped at the available cash (money in open holdings cannot be
 * withdrawn). When the cash is unknown (open short sales) the cap falls back to the account equity. Only new entries are
 * checked: existing records can always be edited or deleted. */
export function checkWithdrawal(amount: number, cash: number | null, equity: number): WithdrawalCheck {
  // Compared in whole cents: the amount is stored rounded to cents and the screen shows the cap rounded to cents, so
  // the figure the hint calls the maximum is always accepted (fractional shares can leave sub-cent cash).
  const cents = (v: number) => Math.round(v * 100)
  if (cash == null) return cents(amount) > cents(equity) ? { ok: false, key: WITHDRAWAL_KEYS.overEquity, vars: { v: cents(equity) / 100 } } : { ok: true }
  if (cents(cash) <= 0) return { ok: false, key: WITHDRAWAL_KEYS.noCash, vars: { v: cents(cash) / 100 } }
  if (cents(amount) > cents(cash)) return { ok: false, key: WITHDRAWAL_KEYS.overCash, vars: { v: cents(cash) / 100 } }
  return { ok: true }
}
