import { describe, expect, it } from 'vitest'
import { contributedCapital, currentEquity, equityCurve, netCashFlows, riskUsage } from './calc'
import { portfolioSnapshot } from './portfolio'
import { DEFAULT_SETTINGS, type CashFlow, type Trade } from './types'

const settings = { ...DEFAULT_SETTINGS, starting_capital: 1000 }
const flows: CashFlow[] = [
  { id: 'a', flow_date: '2026-11-10', amount: 500, note: null },
  { id: 'b', flow_date: '2026-11-20', amount: -200, note: 'fees' },
]
const won: Trade = { id: 'w', symbol: 'A', company: null, direction: 'LONG', status: 'CLOSED', entry_price: 10, stop_loss: 9, take_profit: null, quantity: 10, exit_price: 15, fees: 0, opened_at: '2026-11-01T15:00:00Z', closed_at: '2026-11-02T20:00:00Z', setup: null, notes: null, created_at: '2026-11-01T15:00:00Z' }

describe('deposits and withdrawals', () => {
  it('add to contributed capital and equity, not to P&L', () => {
    expect(netCashFlows(flows)).toBe(300)
    expect(contributedCapital(settings, flows)).toBe(1300)
    expect(currentEquity(settings, [won], flows)).toBe(1350)
    expect(currentEquity(settings, [won])).toBe(1050)
  })

  it('step the equity curve on their date', () => {
    const pts = equityCurve(settings, [won], 30, new Date('2026-11-25T12:00:00'), flows)
    const at = (d: string) => pts.find(p => p.date.toLocaleDateString('en-CA') === d)!.equity
    expect(at('2026-11-09')).toBe(1050)
    expect(at('2026-11-10')).toBe(1550)
    expect(at('2026-11-20')).toBe(1350)
  })

  it('size risk from short-term capital (25% of equity) including deposits', () => {
    expect(riskUsage(settings, [won], new Date('2026-11-25T12:00:00'), flows).riskPerTrade).toBeCloseTo(1350 * 0.25 * settings.risk_per_trade_pct / 100)
  })

  it('count in the portfolio cash', () => {
    expect(portfolioSnapshot([won], contributedCapital(settings, flows), {}).cash).toBe(1350)
  })
})
