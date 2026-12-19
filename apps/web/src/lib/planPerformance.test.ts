import { describe, expect, it } from 'vitest'
import { actualStockReturns, dateMonthsBefore, relativeReturn, sectorBenchmark } from './planPerformance'
import type { Trade } from './types'

const lot = (over: Partial<Trade> = {}) => ({
  investment_horizon: 'LONG_TERM', direction: 'LONG', status: 'OPEN', symbol: 'AAA',
  fees: 2, entry_price: 10, quantity: 10, ...over,
}) as Trade
describe('portfolio performance', () => {
  it('uses invested dollars, fees and actual exits, not the sum of per-stock percentages', () => {
    const r = actualStockReturns([
      lot(), lot({ symbol: 'BBB', quantity: 20, status: 'CLOSED', exit_price: 9 }),
      lot({ symbol: 'AAA', quantity: 1_000, investment_horizon: 'SHORT_TERM' }),
    ], { AAA: 13, BBB: 50 })
    expect(r.rows.map(x => x.return)).toEqual([.28, -.11])
    expect(r.total).toBe(.02)
  })
  it('withholds an incomplete aggregate instead of filling missing prices with cost', () => {
    const r = actualStockReturns([lot(), lot({ symbol: 'MISSING' })], { AAA: 11 })
    expect(r.total).toBeNull()
    expect(r.missing).toBe(1)
  })
  it('compares the same days and refuses short histories', () => {
    const close = { AAA: { '2025-12-17': 20, '2026-12-17': 26 }, XLK: { '2025-12-17': 20, '2026-12-17': 22, '2026-12-18': 99 } }
    const r = relativeReturn(close, 'AAA', 'XLK', '2025-12-18', '2026-12-18')
    expect(r?.to).toBe('2026-12-17')
    expect(r?.stock).toBeCloseTo(.3)
    expect(r?.benchmark).toBeCloseTo(.1)
    expect(relativeReturn(close, 'AAA', 'XLK', '2025-11-18', '2026-12-18')).toBeNull()
    expect(sectorBenchmark('Unmapped')).toBeNull()
    expect(sectorBenchmark('Information Technology')).toBe('XLK')
    expect(dateMonthsBefore('2025-08-31', 6)).toBe('2025-02-28')
  })
})
