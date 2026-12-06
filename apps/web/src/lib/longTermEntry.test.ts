import { describe, expect, it } from 'vitest'
import { sharesFor } from '../components/portfolio/LongTermEntry'
import { validateTrade } from './validate'
import type { TradeInput } from './types'

const lt: TradeInput = {
  symbol: 'VOO', company: null, investment_horizon: 'LONG_TERM', direction: 'LONG', status: 'OPEN',
  entry_price: 672.5, stop_loss: null, take_profit: null, quantity: 3, exit_price: null, fees: 0,
  opened_at: '2026-12-04T15:00:00Z', closed_at: null, setup: null, notes: null,
}

describe('long-term holdings without a stop', () => {
  it('a long-term LONG may be saved without a stop', () => {
    expect(validateTrade(lt)).toBeNull()
  })
  it('any other trade still needs a stop', () => {
    expect(validateTrade({ ...lt, investment_horizon: 'SHORT_TERM' })).toMatch(/stop loss/i)
    expect(validateTrade({ ...lt, investment_horizon: null })).toMatch(/stop loss/i)
    expect(validateTrade({ ...lt, direction: 'SHORT' })).toMatch(/stop loss/i)
  })
  it('a stop, when given, must still sit below entry', () => {
    expect(validateTrade({ ...lt, stop_loss: 700 })).toBe('For a LONG, the stop must be below entry.')
    expect(validateTrade({ ...lt, stop_loss: 600 })).toBeNull()
  })
})

describe('sharesFor', () => {
  it('rounds down to whole shares unless fractional shares are allowed', () => {
    expect(sharesFor(1000, 672.5, false)).toBe(1)
    expect(sharesFor(1000, 672.5, true)).toBeCloseTo(1.486988, 6)
    expect(sharesFor(500, 672.5, false)).toBe(0)
    expect(sharesFor(0, 10, true)).toBe(0)
    // Floating point: 3.3 / 1.1 is 2.9999999999999996, still 3 shares.
    expect(sharesFor(3.3, 1.1, false)).toBe(3)
    expect(sharesFor(3.3, 1.1, true)).toBe(3)
    expect(sharesFor(0.3, 0.1, false)).toBe(3)
  })
})
