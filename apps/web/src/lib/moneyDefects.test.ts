/** Regression tests for the money defects in docs/ux-review.md §4 (items 1, 2, 3 and 6). */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  currentEquity, EQUITY_FORMULA_KEY, equityCurve, missingExit, missingExitTrades, realizedPnl, realizedTrades, riskUsage, rMultiple, tradePnl, tradeStats,
} from './calc'
import { availableCash, checkWithdrawal, portfolioSnapshot, WITHDRAWAL_KEYS } from './portfolio'
import { buildPortfolioView } from './portfolioView'
import { monthlySummary } from './monthly'
import { journalR } from './expectancy'
import { reviewJournal } from './desk'
import { CASHFLOWS_HE } from './cashflows-he'
import { PORTFOLIO_HE } from './portfolio-he'
import { translate } from './i18n'
import { DEFAULT_SETTINGS, type CashFlow, type Trade } from './types'

const settings = { ...DEFAULT_SETTINGS, starting_capital: 1000 }
const trade = (patch: Partial<Trade> = {}): Trade => ({
  id: 'w', symbol: 'A', company: null, direction: 'LONG', status: 'CLOSED', entry_price: 10, stop_loss: 9, take_profit: 12, quantity: 10, exit_price: 15, fees: 0,
  opened_at: '2026-11-01T15:00:00Z', closed_at: '2026-11-02T20:00:00Z', setup: 'breakout', notes: null, created_at: '2026-11-01T15:00:00Z', ...patch,
})
const won = trade() // +50
const noExit = trade({ id: 'x', symbol: 'B', exit_price: null, closed_at: '2026-11-03T20:00:00Z' })
const deposit: CashFlow = { id: 'd', flow_date: '2026-11-10', amount: 5000, note: null }
const withdrawal: CashFlow = { id: 'o', flow_date: '2026-11-20', amount: -2000, note: null }
const today = new Date('2026-11-25T12:00:00')

describe('§4.1 the performance curve does not show cash flows as gains', () => {
  const pts = equityCurve(settings, [won], 20, today, [deposit, withdrawal]) // Nov 6 to Nov 25: the trade closed before it
  const at = (d: string) => pts.find(p => p.date.toLocaleDateString('en-CA') === d)!

  it('a deposit or withdrawal leaves the cumulative P&L unchanged', () => {
    expect(at('2026-11-09').pnl).toBe(50)
    expect(at('2026-11-10').pnl).toBe(50)
    expect(at('2026-11-20').pnl).toBe(50)
    expect(pts[pts.length - 1].pnl - pts[0].pnl).toBe(0) // nothing closed in the window: no "change", despite +3,000 net deposits
  })
  it('the net deposited capital steps on the flow date, separately from P&L', () => {
    expect(at('2026-11-09').netDeposited).toBe(1000)
    expect(at('2026-11-10').netDeposited).toBe(6000)
    expect(at('2026-11-20').netDeposited).toBe(4000)
  })
  it('equity is still net deposited capital + P&L, so the gap between them is the P&L', () => {
    for (const p of pts) expect(p.equity).toBe(p.netDeposited + p.pnl)
    expect(at('2026-11-20').equity).toBe(currentEquity(settings, [won], [deposit, withdrawal]))
  })
  it('a closed trade moves the P&L on its close date', () => {
    const p = equityCurve(settings, [won], 3, new Date('2026-11-03T12:00:00'))
    expect(p.map(x => x.pnl)).toEqual([0, 50, 50])
    expect(p.map(x => x.netDeposited)).toEqual([1000, 1000, 1000])
  })
})

describe('§4.2 the settings text states the actual equity formula', () => {
  it('names deposits and withdrawals, and that risk limits are sized from that equity', () => {
    expect(EQUITY_FORMULA_KEY).toMatch(/deposits − withdrawals/)
    expect(EQUITY_FORMULA_KEY).toMatch(/Risk limits are sized from this equity/)
    const he = translate('he', EQUITY_FORMULA_KEY)
    expect(he).not.toBe(EQUITY_FORMULA_KEY)
    expect(he).toContain('הפקדות')
    expect(he).toContain('משיכות')
  })
  it('matches currentEquity: starting capital + deposits − withdrawals + realized P&L', () => {
    expect(currentEquity(settings, [won], [deposit, withdrawal])).toBe(1000 + 5000 - 2000 + 50)
  })
  it('risk is still sized from equity including deposits (unchanged)', () => {
    expect(riskUsage(settings, [won], today, [deposit]).equity).toBe(6050)
  })
  it('the settings page uses the corrected text, not the old formula', () => {
    const src = readFileSync(fileURLToPath(new URL('../pages/Settings.tsx', import.meta.url)), 'utf8')
    expect(src).toContain('t(EQUITY_FORMULA_KEY)')
    expect(src).not.toContain('Equity = starting capital + realized P&L')
  })
})

describe('§4.3 a withdrawal is capped at the available cash', () => {
  const open = trade({ id: 'o1', status: 'OPEN', exit_price: null, closed_at: null, quantity: 50, entry_price: 100, fees: 0 }) // 5,000 in a holding

  it('available cash is the portfolio screen figure: capital + realized − cost of open long holdings', () => {
    expect(availableCash([won, open], 6000)).toBe(6000 + 50 - 5000)
    expect(availableCash([won, open], 6000)).toBe(portfolioSnapshot([won, open], 6000, {}).cash)
  })
  it('refuses a withdrawal above the cash even when the equity would allow it', () => {
    const equity = currentEquity(settings, [won, open], [deposit]) // 6,050
    expect(checkWithdrawal(2000, 1050, equity)).toEqual({ ok: false, key: WITHDRAWAL_KEYS.overCash, vars: { v: 1050 } })
    expect(checkWithdrawal(1050, 1050, equity)).toEqual({ ok: true })
  })
  it('refuses any withdrawal when the cash is zero or negative', () => {
    expect(checkWithdrawal(1, -300, 5000)).toEqual({ ok: false, key: WITHDRAWAL_KEYS.noCash, vars: { v: -300 } })
    expect(checkWithdrawal(1, 0, 5000).ok).toBe(false)
  })
  it('accepts the exact cap the hint shows when the cash has sub-cent digits (review: withdrawal rounding)', () => {
    const frac = trade({ id: 'f', status: 'OPEN', exit_price: null, closed_at: null, entry_price: 150.15, quantity: 3.3333 })
    const cash = availableCash([frac], 2000) as number
    expect(cash).toBeCloseTo(1499.505005, 6)
    expect(checkWithdrawal(1499.51, cash, 2000)).toEqual({ ok: true })
    expect(checkWithdrawal(1499.52, cash, 2000)).toEqual({ ok: false, key: WITHDRAWAL_KEYS.overCash, vars: { v: 1499.51 } })
    expect(checkWithdrawal(1000.004, null, 1000)).toEqual({ ok: true })
  })
  it('falls back to the equity cap when cash is unknown (open short sales)', () => {
    const short = trade({ id: 's', status: 'OPEN', direction: 'SHORT', exit_price: null, closed_at: null })
    expect(availableCash([short], 1000)).toBeNull()
    expect(checkWithdrawal(900, null, 1000)).toEqual({ ok: true })
    expect(checkWithdrawal(1100, null, 1000)).toEqual({ ok: false, key: WITHDRAWAL_KEYS.overEquity, vars: { v: 1000 } })
  })
  it('every withdrawal message has Hebrew', () => {
    for (const k of Object.values(WITHDRAWAL_KEYS)) expect(CASHFLOWS_HE[k] ?? translate('he', k)).not.toBe(k)
  })
})

describe('§4.6 a closed trade without an exit price is unknown, never 0', () => {
  const trades = [won, noExit]

  it('is detected (missing, zero or not a number), and only for closed trades', () => {
    expect(missingExit(noExit)).toBe(true)
    expect(missingExit(trade({ exit_price: 0 }))).toBe(true)
    expect(missingExit(trade({ exit_price: Number.NaN }))).toBe(true)
    expect(missingExit(trade({ status: 'OPEN', exit_price: null }))).toBe(false)
    expect(missingExit(won)).toBe(false)
    expect(missingExitTrades(trades)).toEqual([noExit])
    expect(realizedTrades(trades)).toEqual([won])
  })
  it('has no P&L or R (null, not 0)', () => {
    expect(tradePnl(noExit)).toBeNull()
    expect(rMultiple(noExit)).toBeNull()
  })
  it('is excluded from realized sums and counted separately', () => {
    expect(realizedPnl(trades)).toBe(50)
    expect(currentEquity(settings, trades)).toBe(1050)
    const s = portfolioSnapshot(trades, 1000, {})
    expect(s.realized).toBe(50)
    expect(s.missingExit).toEqual([noExit])
    const v = buildPortfolioView({ trades, capital: 1000, quotes: {}, now: Date.now(), system: null, demo: false })
    expect(v.realized).toBe(50)
    expect(v.missingExit.map(t => t.id)).toEqual(['x'])
  })
  it('is excluded from win rate, expectancy and the other statistics', () => {
    const s = tradeStats(trades)
    expect(s.closed).toBe(1)
    expect(s.wins).toBe(1)
    expect(s.losses).toBe(0)
    expect(s.winRate).toBe(1) // not 1 of 2
    expect(s.expectancy).toBe(50) // not 25
    expect(s.worst).toBe(50) // not 0
    expect(s.missingExit).toBe(1)
    expect(journalR(trades).trades).toBe(1)
    expect(monthlySummary(trades, 2).total.trades).toBe(1)
    expect(reviewJournal([won, { ...noExit, setup: 'breakout' }], 0).groups.find(g => g.setup === 'breakout')?.pnl ?? 50).toBe(50)
  })
  it('does not move the performance curve', () => {
    const pts = equityCurve(settings, trades, 3, new Date('2026-11-04T12:00:00'))
    expect(pts.map(p => p.pnl)).toEqual([50, 50, 50])
  })
  it('the "missing exit price" texts have Hebrew', () => {
    expect(PORTFOLIO_HE['Missing exit price']).toBe('חסר מחיר יציאה')
    expect(PORTFOLIO_HE['not including {n} without an exit price']).toBeTruthy()
  })
})
