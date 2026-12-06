import { describe, expect, it } from 'vitest'
import { dbErrorKey, horizonLocked, roundToScale, toDbScale, validateTrade } from './validate'
import type { TradeInput } from './types'

const base: TradeInput = {
  symbol: 'MSFT', company: null, direction: 'LONG', status: 'OPEN', entry_price: 100, stop_loss: null, take_profit: null,
  quantity: 2, exit_price: null, fees: 0, opened_at: '2026-12-01T15:00:00Z', closed_at: null, setup: null, notes: null,
}

describe('a trade without a stop (trades_stop_required)', () => {
  it('is allowed only as a long-term LONG', () => {
    expect(validateTrade({ ...base, investment_horizon: 'LONG_TERM' })).toBeNull()
  })
  it('is rejected when unclassified, the case the old database rule let through', () => {
    expect(validateTrade({ ...base, investment_horizon: null })).toMatch(/stop loss/)
    expect(validateTrade(base)).toMatch(/stop loss/)
  })
  it('is rejected as short term or as a short', () => {
    expect(validateTrade({ ...base, investment_horizon: 'SHORT_TERM' })).toMatch(/stop loss/)
    expect(validateTrade({ ...base, investment_horizon: 'LONG_TERM', direction: 'SHORT' })).toMatch(/stop loss/)
  })
  it('locks the horizon only when there is no stop', () => {
    expect(horizonLocked({ stop_loss: null })).toBe(true)
    expect(horizonLocked({ stop_loss: 95 })).toBe(false)
  })
})

describe('database errors shown to the user', () => {
  it('translates the stop rule instead of the raw English message', () => {
    expect(dbErrorKey('new row for relation "trades" violates check constraint "trades_stop_required"')).toBe(validateTrade(base))
  })
  it('leaves other errors as they are', () => {
    expect(dbErrorKey('JWT expired')).toBeNull()
  })
})

describe('validation on the values the database stores', () => {
  const longTrade: TradeInput = { ...base, investment_horizon: 'SHORT_TERM', stop_loss: 95 }
  it('rounds half away from zero to the column scale, without float error', () => {
    expect(roundToScale(1.005, 2)).toBe(1.01)
    expect(roundToScale(-1.005, 2)).toBe(-1.01)
    expect(roundToScale(99.99995, 4)).toBe(100)
    expect(roundToScale(0.004, 2)).toBe(0)
    expect(roundToScale(1e-7, 6)).toBe(0)
    expect(roundToScale(Number.NaN, 2)).toBeNaN()
  })
  it('rejects a stop that rounds onto the entry (stop_side would fail in the database)', () => {
    expect(validateTrade({ ...longTrade, stop_loss: 99.99999 })).toMatch(/stop must be below entry/)
    expect(validateTrade({ ...longTrade, stop_loss: 99.9999 })).toBeNull()
  })
  it('rejects a quantity that rounds to 0 shares', () => {
    expect(validateTrade({ ...longTrade, quantity: 0.0000004 })).toMatch(/Quantity/)
  })
  it('rejects fees that are not a number, and negative fees', () => {
    expect(validateTrade({ ...longTrade, fees: Number.NaN })).toBe('Enter the fees as a number.')
    expect(validateTrade({ ...longTrade, fees: -1 })).toBe('Fees cannot be negative.')
    expect(validateTrade({ ...longTrade, fees: 1.5 })).toBeNull()
  })
  it('keeps null and missing optional prices as they are', () => {
    const d = toDbScale({ ...longTrade, take_profit: null })
    expect(d.take_profit).toBeNull()
    expect(d.best_price).toBeUndefined()
  })
})
