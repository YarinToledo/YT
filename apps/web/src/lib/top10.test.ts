import { describe, expect, it } from 'vitest'
import { compareTop10, parseTop10, reviewDue } from './top10'
import type { Trade } from './types'

const trade = (symbol: string, patch: Partial<Trade> = {}): Trade => ({ id: symbol, symbol, company: null, direction: 'LONG', status: 'OPEN', entry_price: 100, quantity: 1, stop_loss: 90, take_profit: null, exit_price: null, fees: 0, opened_at: '2026-01-02', closed_at: null, setup: null, notes: null, created_at: '2026-01-02', investment_horizon: 'LONG_TERM', ...patch })

describe('top 10 review', () => {
  it('parses a pasted list, merging share classes of one company', () => {
    expect(parseTop10('aapl, msft\nAMZN  NVDA;GOOGL goog')).toEqual({ symbols: ['AAPL', 'MSFT', 'AMZN', 'NVDA', 'GOOGL'], error: null })
    expect(parseTop10('AAPL AAPL').symbols).toEqual(['AAPL'])
  })

  it('rejects bad symbols, an empty list and more than ten names', () => {
    expect(parseTop10('AAPL $$$').error).toMatch(/^Not a valid symbol/)
    expect(parseTop10('  ').error).toBe('Enter at least one symbol.')
    expect(parseTop10('A B C D E F G H I J K').error).toBe('Enter at most 10 symbols.')
  })

  it('compares the list with long-term holdings only', () => {
    const trades = [
      trade('AAPL'), trade('GOOG'), trade('INTC'),                 // long term
      trade('NVDA', { investment_horizon: 'SHORT_TERM' }),         // held, other horizon
      trade('MSFT', { status: 'CLOSED', exit_price: 110 }),        // closed: not held
      trade('AMZN', { direction: 'SHORT' }),                       // short: not a holding
    ]
    const c = compareTop10(['AAPL', 'MSFT', 'AMZN', 'NVDA', 'GOOGL'], trades)
    expect(c.held).toEqual(['AAPL', 'GOOGL'])
    expect(c.otherHorizon).toEqual(['NVDA'])
    expect(c.notHeld).toEqual(['MSFT', 'AMZN'])
    expect(c.outside).toEqual(['INTC'])
  })

  it('the annual review is due once the list is from an earlier year', () => {
    const now = new Date('2027-01-03T10:00:00')
    expect(reviewDue('2026-12-15', now)).toBe(true)
    expect(reviewDue('2027-01-02', now)).toBe(false)
  })
})
