import { describe, expect, it } from 'vitest'
import { journalHorizon, journalSetup, journalStats } from './journalStats'
import type { Trade } from './types'

const t = (overrides: Partial<Trade> = {}) => ({
  direction: 'LONG', status: 'CLOSED', quantity: 10, entry_price: 10, stop_loss: 9,
  exit_price: 12, fees: 2, best_price: 12.5, ...overrides,
}) as Trade

describe('trade journal stats', () => {
  it('uses recorded fees, relative stop distance and short direction, excluding open and incomplete trades', () => {
    expect(journalStats([t(), t({ direction: 'SHORT', stop_loss: 11, exit_price: 11, best_price: 7 }), t({ status: 'OPEN' }), t({ stop_loss: null }), t({ exit_price: null, best_price: null })]))
      .toMatchObject({ closed: 4, realizedCount: 2, average: expect.closeTo(.3), profitable: 2, decided: 3, winRate: 2 / 3, reachCount: 2, reach2: 2, reach3: 1 })
  })
  it('keeps historical reach separate from results and does not invent missing data', () => {
    expect(journalStats([t({ stop_loss: null })])).toMatchObject({ average: null, realizedCount: 0, reachCount: 0 })
    expect(journalStats([t({ best_price: null, exit_price: 14 })])).toMatchObject({ average: 3.8, reachCount: 0, reach2: 0, reach3: 0 })
  })
  it('matches the existing net P&L win rate when R coverage is incomplete or a trade breaks even', () => {
    const winsAndFlat = [t(), t({ stop_loss: null }), t({ exit_price: 10, fees: 0 })]
    expect(journalStats(winsAndFlat)).toMatchObject({ closed: 3, realizedCount: 2, profitable: 2, decided: 2, winRate: 1 })
    expect(journalStats([...winsAndFlat, t({ stop_loss: null, exit_price: 9 }), t({ exit_price: null })]))
      .toMatchObject({ closed: 5, realizedCount: 2, profitable: 2, decided: 3, winRate: 2 / 3 })
    expect(journalStats([t({ exit_price: 10, fees: 0 })])).toMatchObject({ decided: 0, winRate: null })
  })
  it('uses explicit horizons and stable strategy keys', () => {
    expect(journalHorizon(t({ investment_horizon: 'LONG_TERM' }))).toBe('LONG_TERM')
    expect(journalHorizon(t({ investment_horizon: 'SHORT_TERM' }))).toBe('SHORT_TERM')
    expect(journalHorizon(t({ investment_horizon: null }))).toBe('UNCLASSIFIED')
    expect(journalSetup(t({ setup: ' Bollinger ' }))).toBe('bollinger')
  })
})
