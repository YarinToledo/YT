import { describe, expect, it } from 'vitest'
import { dbErrorKey, horizonLocked, validateTrade } from './validate'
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
