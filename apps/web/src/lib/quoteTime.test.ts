import { describe, expect, it } from 'vitest'
import { latestPricedSession, staleExchangeDay } from './quoteTime'
import { checkQuote } from './portfolioView'
import { portfolioSnapshot } from './portfolio'
import { needsFallback } from './ibkrPrices'
import type { Quote } from './market'
import type { Trade } from './types'

// December: New York is UTC-5. 2026-12-04 is a Friday, 2026-12-07 a Monday.
const et = (day: string, time: string) => Date.parse(`${day}T${time}:00-05:00`)
const quote = (tradedAt: number, now: number): Quote & { at: number; timestamp: number } =>
  ({ symbol: 'HALT', price: 12.5, change: 0, changePct: 0, at: now, timestamp: Math.floor(tradedAt / 1000) })

describe('the latest session whose prices should be out', () => {
  it('is the previous session on a weekend and before 10:00 ET', () => {
    expect(latestPricedSession(et('2026-12-06', '12:00'))).toBe('2026-12-04')
    expect(latestPricedSession(et('2026-12-07', '09:45'))).toBe('2026-12-04')
  })
  it('is today from 30 minutes after the open', () => {
    expect(latestPricedSession(et('2026-12-07', '10:00'))).toBe('2026-12-07')
  })
  it('is unknown outside the calendar, so nothing is judged', () => {
    expect(latestPricedSession(Date.UTC(2031, 5, 4, 15))).toBeNull()
  })
})

describe('a price that last traded before the latest session', () => {
  it('Friday’s close is current on Sunday and on Monday before 10:00 ET', () => {
    const fri = et('2026-12-04', '16:00')
    for (const now of [et('2026-12-06', '12:00'), et('2026-12-07', '09:45')]) expect(staleExchangeDay(quote(fri, now), now)).toBeNull()
  })
  it('Friday’s price is not current on Monday at 10:30 ET', () => {
    const now = et('2026-12-07', '10:30')
    expect(staleExchangeDay(quote(et('2026-12-04', '16:00'), now), now)).toBe('2026-12-04')
  })
  it('a halted stock retrieved just now with a days-old trade is not valued and asks for the fallback', () => {
    const now = et('2026-12-06', '12:00')
    const q = quote(et('2026-12-01', '11:00'), now)
    expect(checkQuote(q, now)).toMatchObject({ price: null, problem: 'old-exchange' })
    expect(needsFallback(q, now)).toBe(true)
    const trade = { id: 't', symbol: 'HALT', direction: 'LONG', status: 'OPEN', entry_price: 10, quantity: 5, fees: 0, stop_loss: null, investment_horizon: 'LONG_TERM', opened_at: '2026-11-20T15:00:00Z', created_at: '2026-11-20T15:00:00Z' } as unknown as Trade
    expect(portfolioSnapshot([trade], 1000, { HALT: q }, now).rows[0].price).toBeNull()
  })
  it('a current price is still valued', () => {
    const now = et('2026-12-07', '11:00')
    const q = quote(et('2026-12-07', '10:58'), now)
    expect(checkQuote(q, now)).toMatchObject({ price: 12.5, problem: null })
    expect(needsFallback(q, now)).toBe(false)
  })
  it('a quote without an exchange time (an IBKR fallback) is judged by retrieval time only', () => {
    const now = et('2026-12-07', '11:00')
    expect(staleExchangeDay({ symbol: 'X', price: 3, change: null, changePct: null, at: now }, now)).toBeNull()
  })
})
