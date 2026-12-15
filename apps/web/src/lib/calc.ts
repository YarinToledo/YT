import type { AccountSettings, CashFlow, Direction, Trade } from './types'

const sign = (d: Direction) => (d === 'LONG' ? 1 : -1)

/** A closed trade with no usable exit price (missing, not a number, or not positive). Its result is unknown: it is
 * left out of every realized total and statistic and surfaced as "missing exit price" (UX review §4.6), never as 0. */
export function missingExit(t: Pick<Trade, 'status' | 'exit_price'>): boolean {
  return t.status === 'CLOSED' && !(t.exit_price != null && Number.isFinite(t.exit_price) && t.exit_price > 0)
}

/** Closed trades whose exit price is missing (see missingExit), in the order given. */
export function missingExitTrades(trades: Trade[]): Trade[] {
  return trades.filter(missingExit)
}

/** Closed trades without an exit price that closed at or after `since` (realizedPnl(trades, since) leaves them out). */
export function missingExitSince(trades: Trade[], since: Date): Trade[] {
  return trades.filter(t => missingExit(t) && t.closed_at != null && new Date(t.closed_at) >= since)
}

/** Closed trades with a known result: the ones every realized total and statistic is built from. */
export function realizedTrades(trades: Trade[]): Trade[] {
  return trades.filter(t => t.status === 'CLOSED' && !missingExit(t))
}

/** Realized P&L of a closed trade, net of fees. 0 for anything not closed (nothing realized); null for a closed trade
 * without a usable exit price, whose result is unknown. */
export function tradePnl(t: Trade): number | null {
  if (t.status !== 'CLOSED') return 0
  if (missingExit(t)) return null
  return sign(t.direction) * (t.exit_price! - t.entry_price) * t.quantity - t.fees
}

/** Dollars at risk between entry and stop; 0 for a holding without a stop (no defined risk, no R). */
export function tradeRisk(t: Pick<Trade, 'entry_price' | 'stop_loss' | 'quantity'>): number {
  if (t.stop_loss == null) return 0
  return Math.abs(t.entry_price - t.stop_loss) * t.quantity
}

/** Reward multiple of a closed trade (P&L / initial risk). */
export function rMultiple(t: Trade): number | null {
  const risk = tradeRisk(t)
  const pnl = tradePnl(t)
  if (t.status !== 'CLOSED' || risk <= 0 || pnl == null) return null
  return pnl / risk
}

/** R reached at `price` (before fees), e.g. the best price or the end-of-day price. */
export function rAt(t: Pick<Trade, 'direction' | 'entry_price' | 'stop_loss'>, price: number | null | undefined): number | null {
  if (t.stop_loss == null) return null
  const dist = Math.abs(t.entry_price - t.stop_loss)
  if (price == null || dist <= 0) return null
  return (sign(t.direction) * (price - t.entry_price)) / dist
}

/**
 * Theoretical result with a fixed target, as in the trade-journal lesson: the target if the best price reached it,
 * otherwise where the trade stood at the end of the day (the stop if stopped out). Falls back to the exit price.
 */
export function targetR(t: Trade, target: number): number | null {
  if (t.status !== 'CLOSED') return null
  const max = rAt(t, t.best_price)
  if (max == null) return null
  if (max >= target - 1e-9) return target
  return rAt(t, t.eod_price ?? t.exit_price)
}

/** Planned reward:risk ratio from entry/stop/target. */
export function plannedRR(t: Pick<Trade, 'direction' | 'entry_price' | 'stop_loss' | 'take_profit'>): number | null {
  if (t.take_profit == null || t.stop_loss == null) return null
  const dist = Math.abs(t.entry_price - t.stop_loss)
  if (dist <= 0) return null
  return (sign(t.direction) * (t.take_profit - t.entry_price)) / dist
}

/** Sum of realized P&L of closed trades with a known exit price (closed since `since` when given). Trades without an
 * exit price are excluded (their result is unknown); missingExitTrades lists them. */
export function realizedPnl(trades: Trade[], since?: Date): number {
  return realizedTrades(trades)
    .filter(t => t.closed_at && (!since || new Date(t.closed_at) >= since))
    .reduce((s, t) => s + (tradePnl(t) ?? 0), 0)
}

/** Net deposits minus withdrawals, optionally only those dated before `before` (local midnight of flow_date). */
export function netCashFlows(flows: CashFlow[] = [], before?: Date): number {
  return flows.filter(f => !before || new Date(`${f.flow_date}T00:00:00`) < before).reduce((s, f) => s + f.amount, 0)
}

/** Starting capital plus recorded deposits and withdrawals: the money put into the account. */
export function contributedCapital(settings: AccountSettings, flows: CashFlow[] = []): number {
  return settings.starting_capital + netCashFlows(flows)
}

/** How currentEquity is computed, as the Settings screen states it (Hebrew in cashflows-he.ts). Risk limits are sized
 * from this equity, deposits included (intended: deposited money is real capital). */
export const EQUITY_FORMULA_KEY = 'Equity = starting capital + deposits − withdrawals + realized P&L (closed trades). Risk limits are sized from this equity, so deposited money counts as capital. Unrealized P&L is not included.'

/** Account equity: starting capital + deposits − withdrawals + realized P&L (closed trades with a known exit price).
 * Risk limits are sized from this figure, so deposited money counts as capital; unrealized P&L is not included. */
export function currentEquity(settings: AccountSettings, trades: Trade[], flows: CashFlow[] = []): number {
  return contributedCapital(settings, flows) + realizedPnl(trades)
}

export function startOfDay(d = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/** Monday 00:00 local time of the week containing d. */
export function startOfWeek(d = new Date()): Date {
  const s = startOfDay(d)
  const diff = (s.getDay() + 6) % 7
  s.setDate(s.getDate() - diff)
  return s
}

// ---------------------------------------------------------------------------
// Position sizing
// ---------------------------------------------------------------------------
export interface PlanInput {
  direction: Direction
  entry: number
  stop: number
  target: number
  equity: number
  riskPct: number
  /** Fixed amount to risk in dollars; when set it replaces riskPct ("risk unit" sizing). */
  riskDollars?: number
  fractional: boolean
}

export type PlanResult =
  | { ok: true; quantity: number; riskBudget: number; riskAmount: number; rewardAmount: number; rr: number; positionValue: number }
  | { ok: false; error: string }

export function planPosition(p: PlanInput): PlanResult {
  const { direction, entry, stop, target } = p
  if (!(entry > 0) || !(stop > 0) || !(target > 0)) return { ok: false, error: 'Enter entry, stop and target prices.' }
  if (direction === 'LONG' && stop >= entry) return { ok: false, error: 'For a LONG, the stop must be below entry.' }
  if (direction === 'SHORT' && stop <= entry) return { ok: false, error: 'For a SHORT, the stop must be above entry.' }
  if (direction === 'LONG' && target <= entry) return { ok: false, error: 'For a LONG, the target must be above entry.' }
  if (direction === 'SHORT' && target >= entry) return { ok: false, error: 'For a SHORT, the target must be below entry.' }
  if (p.riskDollars == null && !(p.equity > 0)) return { ok: false, error: 'Account equity is zero or negative.' }
  if (p.riskDollars != null && !(p.riskDollars > 0)) return { ok: false, error: 'Risk amount must be more than $0.' }

  const dist = Math.abs(entry - stop)
  const riskBudget = p.riskDollars ?? (p.equity * p.riskPct) / 100
  const raw = riskBudget / dist
  // Always round down so the actual risk never exceeds the budget.
  const quantity = p.fractional ? Math.floor(raw * 1000) / 1000 : Math.floor(raw)
  if (quantity <= 0) return { ok: false, error: `Risk budget ($${riskBudget.toFixed(2)}) is too small for one share at this stop distance.` }

  const reward = Math.abs(target - entry)
  return {
    ok: true,
    quantity,
    riskBudget,
    riskAmount: quantity * dist,
    rewardAmount: quantity * reward,
    rr: reward / dist,
    positionValue: quantity * entry,
  }
}

// ---------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------
export interface TradeStats {
  closed: number
  wins: number
  losses: number
  winRate: number | null
  grossProfit: number
  grossLoss: number
  profitFactor: number | null
  avgWin: number | null
  avgLoss: number | null
  expectancy: number | null
  avgR: number | null
  best: number | null
  worst: number | null
  net: number
  /** Closed trades left out of every figure above because their exit price is missing. */
  missingExit: number
}

export function tradeStats(trades: Trade[]): TradeStats {
  const closed = realizedTrades(trades)
  const pnls = closed.map(t => tradePnl(t) ?? 0)
  const wins = pnls.filter(p => p > 0)
  const losses = pnls.filter(p => p < 0)
  const grossProfit = wins.reduce((a, b) => a + b, 0)
  const grossLoss = -losses.reduce((a, b) => a + b, 0)
  const rs = closed.map(rMultiple).filter((r): r is number => r != null)
  const net = pnls.reduce((a, b) => a + b, 0)
  const decided = wins.length + losses.length
  return {
    closed: closed.length,
    wins: wins.length,
    losses: losses.length,
    winRate: decided ? wins.length / decided : null,
    grossProfit,
    grossLoss,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : null,
    avgWin: wins.length ? grossProfit / wins.length : null,
    avgLoss: losses.length ? -grossLoss / losses.length : null,
    expectancy: closed.length ? net / closed.length : null,
    avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
    best: pnls.length ? Math.max(...pnls) : null,
    worst: pnls.length ? Math.min(...pnls) : null,
    net,
    missingExit: missingExitTrades(trades).length,
  }
}

export interface CurvePoint {
  date: Date
  /** Cumulative realized market P&L (closed trades with a known exit price, by close date) up to the end of the day. */
  pnl: number
  /** Net deposited capital at the end of the day: starting capital + deposits − withdrawals dated up to that day. */
  netDeposited: number
  /** Account equity at the end of the day: netDeposited + pnl. Cash flows move it, so it is not a performance line. */
  equity: number
}

/** End-of-day points for each of the last `days` days, ending today. Performance is `pnl` (realized, by close date);
 * deposits and withdrawals only move `netDeposited` (and so `equity`), never `pnl`. Trades without an exit price are
 * left out (unknown result). */
export function equityCurve(settings: AccountSettings, trades: Trade[], days = 30, today = new Date(), flows: CashFlow[] = []): CurvePoint[] {
  const closed = realizedTrades(trades)
    .filter(t => t.closed_at)
    .map(t => ({ at: new Date(t.closed_at!).getTime(), pnl: tradePnl(t) ?? 0 }))
  const points: CurvePoint[] = []
  const end = startOfDay(today)
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(end)
    day.setDate(end.getDate() - i)
    const cutoff = new Date(day)
    cutoff.setDate(day.getDate() + 1)
    const pnl = closed.filter(c => c.at < cutoff.getTime()).reduce((s, c) => s + c.pnl, 0)
    const netDeposited = settings.starting_capital + netCashFlows(flows, cutoff)
    points.push({ date: day, pnl, netDeposited, equity: netDeposited + pnl })
  }
  return points
}

/** Share of the account that is short-term trading capital (the 75 / 25 long / short policy). Risk per trade and the
 * daily / weekly loss limits are percentages of this capital, not of the whole account (long-term holdings included). */
export const SHORT_TERM_SHARE = 0.25

export interface RiskUsage {
  equity: number
  /** Short-term trading capital: SHORT_TERM_SHARE of equity. The base of riskPerTrade and the loss limits. */
  tradingCapital: number
  riskPerTrade: number
  dailyLimit: number
  weeklyLimit: number
  dailyLoss: number
  weeklyLoss: number
  openRisk: number
  /** Open trading positions; long-term holdings are not counted (they take no slot of max_open_positions). */
  openCount: number
  dailyLocked: boolean
  weeklyLocked: boolean
  /** Equity, or the equity a loss limit is measured from, is zero or negative: no short-term capital to risk, so
   * opening positions is blocked (fail closed; the loss limits would otherwise be ≤ 0 and never trigger). */
  noCapital: boolean
  positionsFull: boolean
}

/** The open-risk cap: one trade's risk times the maximum open positions (the bar on Risk management). */
export function openRiskCap(u: Pick<RiskUsage, 'riskPerTrade'>, s: Pick<AccountSettings, 'max_open_positions'>): number {
  return u.riskPerTrade * s.max_open_positions
}

/** True when the open risk is above its cap (by more than half a cent). A warning only: opening positions is blocked by
 * openBlockReason, which does not look at it. False without a cap (no capital: the no-capital lock speaks then). */
export function openRiskOver(u: Pick<RiskUsage, 'openRisk' | 'riskPerTrade'>, s: Pick<AccountSettings, 'max_open_positions'>): boolean {
  const cap = openRiskCap(u, s)
  return cap > 0 && u.openRisk > cap + 0.005
}

/** Trades of the trading journal: everything except long-term holdings (investments, measured on their own). Used by
 * the loss locks, open risk and the trading statistics. Unclassified trades count as trading. */
export const tradingTrades = <T extends Pick<Trade, 'investment_horizon'>>(trades: T[]): T[] => trades.filter(t => t.investment_horizon !== 'LONG_TERM')

export function riskUsage(settings: AccountSettings, trades: Trade[], now = new Date(), flows: CashFlow[] = []): RiskUsage {
  const equity = currentEquity(settings, trades, flows)
  const open = trades.filter(t => t.status === 'OPEN')
  // Long-term holdings are investments, not trading positions: they do not take a slot of max_open_positions.
  const trading = tradingTrades(open)
  // Limits are measured against the starting capital of the period, i.e. current equity minus the period's P&L.
  const dayPnl = realizedPnl(trades, startOfDay(now))
  const weekPnl = realizedPnl(trades, startOfWeek(now))
  // Only trading losses count toward the locks: selling a long-term holding at a loss is an investment decision and
  // does not block short-term trading (the user's policy, 2026-12-06).
  const tradingClosed = tradingTrades(trades)
  const dayTradingPnl = realizedPnl(tradingClosed, startOfDay(now))
  const weekTradingPnl = realizedPnl(tradingClosed, startOfWeek(now))
  // On short-term capital (SHORT_TERM_SHARE of the account at the period's start).
  const tradingCapital = equity * SHORT_TERM_SHARE
  const dailyLimit = ((equity - dayPnl) * SHORT_TERM_SHARE * settings.daily_loss_limit_pct) / 100
  const weeklyLimit = ((equity - weekPnl) * SHORT_TERM_SHARE * settings.weekly_loss_limit_pct) / 100
  const dailyLoss = Math.max(0, -dayTradingPnl)
  const weeklyLoss = Math.max(0, -weekTradingPnl)
  return {
    equity,
    tradingCapital,
    riskPerTrade: (tradingCapital * settings.risk_per_trade_pct) / 100,
    dailyLimit,
    weeklyLimit,
    dailyLoss,
    weeklyLoss,
    // Trading positions only, like openCount: a long-term holding is not trading risk (and may have no stop at all).
    openRisk: trading.reduce((s, t) => s + tradeRisk(t), 0),
    openCount: trading.length,
    dailyLocked: dailyLoss >= dailyLimit && dailyLimit > 0,
    weeklyLocked: weeklyLoss >= weeklyLimit && weeklyLimit > 0,
    noCapital: !(tradingCapital > 0) || !(dailyLimit > 0) || !(weeklyLimit > 0),
    positionsFull: trading.length >= settings.max_open_positions,
  }
}
