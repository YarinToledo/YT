import { describe, expect, it } from 'vitest'
import { holdingsView, recordedStop, recordedTarget, sharedField } from './holdingsView'
import { portfolioSnapshot } from './portfolio'
import type { Trade } from './types'

const now = Date.parse('2026-11-28T12:00:00Z')
const trade = (patch: Partial<Trade> = {}): Trade => ({ id: 'a', symbol: 'A', company: null, direction: 'LONG', status: 'OPEN', entry_price: 100, quantity: 2, stop_loss: 90, take_profit: 130, exit_price: null, fees: 2, opened_at: '2026-11-01', closed_at: null, setup: null, notes: null, created_at: '2026-11-01', ...patch })
const quote = (symbol: string, price: number, at = now) => ({ symbol, price, at, change: null, changePct: null })
const view = (trades: Trade[], quotes: Record<string, ReturnType<typeof quote>> = {}, opts = {}) =>
  holdingsView(trades, portfolioSnapshot(trades, 10000, quotes, now), { quotes, ...opts })

describe('holdingsView grouping', () => {
  it('groups open lots by symbol and side and weights the average entry by quantity', () => {
    const g = view([
      trade({ id: 'a1', quantity: 2, entry_price: 100, fees: 1 }),
      trade({ id: 'a2', quantity: 6, entry_price: 120, fees: 3, opened_at: '2026-11-05' }),
      trade({ id: 'b', symbol: 'B', quantity: 1, entry_price: 50, fees: 0 }),
    ], { A: quote('A', 130), B: quote('B', 60) })
    expect(g.map(x => x.symbol)).toEqual(['A', 'B'])
    const a = g[0]
    expect(a.lots.map(l => l.trade.id)).toEqual(['a1', 'a2'])
    expect(a.quantity).toBe(8)
    expect(a.avgEntry).toBeCloseTo((2 * 100 + 6 * 120) / 8)
    expect(a.fees).toBe(4)
    expect(a.cost).toBe(920)
  })

  it('keeps long and short lots of one symbol apart and ignores planned and closed trades', () => {
    const g = view([
      trade({ id: 'l' }),
      trade({ id: 's', direction: 'SHORT', stop_loss: 110, take_profit: 80 }),
      trade({ id: 'p', status: 'PLANNED' }),
      trade({ id: 'c', status: 'CLOSED', exit_price: 120 }),
    ], { A: quote('A', 105) })
    expect(g.map(x => x.key)).toEqual(['A:LONG', 'A:SHORT'])
    expect(g[0].lots).toHaveLength(1)
  })

  it('sums value and gain from the snapshot rows and matches the snapshot totals', () => {
    const trades = [trade({ id: 'a1' }), trade({ id: 'a2', quantity: 3, entry_price: 110, fees: 1 }), trade({ id: 'b', symbol: 'B', quantity: 4, entry_price: 25, fees: 0 })]
    const quotes = { A: quote('A', 120), B: quote('B', 20) }
    const s = portfolioSnapshot(trades, 10000, quotes, now)
    const g = holdingsView(trades, s, { quotes })
    const a = g.find(x => x.symbol === 'A')!
    expect(a.value).toBe(600)
    expect(a.gain).toBe(600 - 530 - 3)
    expect(a.gainPct).toBeCloseTo(67 / 530)
    expect(a.price).toBe(120)
    expect(a.at).toBe(now)
    expect(a.priceState).toBe('ok')
    expect(g.reduce((x, y) => x + y.value!, 0)).toBe(s.invested)
    expect(g.reduce((x, y) => x + y.gain!, 0)).toBeCloseTo(s.unrealized!)
    expect(g.reduce((x, y) => x + y.weight!, 0)).toBeCloseTo(1)
    expect(a.weight).toBeCloseTo(600 / 680)
    expect(a.weightBasis).toBe('value')
  })

  it('never reports 0 for a missing price, and uses the cost basis for weight like the snapshot', () => {
    const g = view([trade({ id: 'a' }), trade({ id: 'b', symbol: 'B', quantity: 1, entry_price: 200 })], { A: quote('A', 120) })
    const b = g.find(x => x.symbol === 'B')!
    expect(b.price).toBeNull(); expect(b.value).toBeNull(); expect(b.gain).toBeNull(); expect(b.gainPct).toBeNull()
    expect(b.priceState).toBe('missing')
    expect(b.weightBasis).toBe('cost')
    expect(b.weight).toBeCloseTo(200 / 400)
    // A has a valid quote, but the snapshot is not complete: its value is still its own priced value.
    expect(g.find(x => x.symbol === 'A')!.value).toBe(240)
  })

  it('explains why a price is missing', () => {
    expect(view([trade()], { A: quote('A', 120, now - 16 * 60000) })[0].priceState).toBe('expired')
    expect(view([trade()], {}, { quoteFailed: true })[0].priceState).toBe('error')
    expect(view([trade()], {}, { demo: true })[0].priceState).toBe('demo')
    const withError = holdingsView([trade()], portfolioSnapshot([trade()], 1000, {}, now), { quotes: { A: { symbol: 'A', price: null, change: null, changePct: null, error: 'limit reached' } } })
    expect(withError[0].priceState).toBe('missing'); expect(withError[0].quoteError).toBe('limit reached')
    const short = view([trade({ direction: 'SHORT', stop_loss: 110, take_profit: 80 })], { A: quote('A', 100) })[0]
    expect(short.priceState).toBe('short'); expect(short.value).toBeNull(); expect(short.weight).toBeNull()
  })

  it('shows a stop or target once only when every lot agrees', () => {
    const same = view([trade({ id: '1' }), trade({ id: '2' })])[0]
    expect(same.stop).toEqual({ kind: 'same', value: 90 })
    expect(same.target).toEqual({ kind: 'same', value: 130 })
    const mixed = view([trade({ id: '1' }), trade({ id: '2', stop_loss: 95, take_profit: null })])[0]
    expect(mixed.stop).toEqual({ kind: 'mixed' })
    expect(mixed.target).toEqual({ kind: 'mixed' })
    const none = view([trade({ id: '1', stop_loss: 0, take_profit: null }), trade({ id: '2', stop_loss: 0, take_profit: null })])[0]
    expect(none.stop).toEqual({ kind: 'none' })
    expect(none.target).toEqual({ kind: 'none' })
  })

  it('reports a shared horizon, including "unclassified", or mixed', () => {
    expect(view([trade({ id: '1' }), trade({ id: '2' })])[0].horizon).toEqual({ kind: 'same', value: null })
    expect(view([trade({ id: '1', investment_horizon: 'LONG_TERM' })])[0].horizon).toEqual({ kind: 'same', value: 'LONG_TERM' })
    expect(view([trade({ id: '1', investment_horizon: 'LONG_TERM' }), trade({ id: '2' })])[0].horizon).toEqual({ kind: 'mixed' })
  })

  it('orders the largest holdings first, shorts last', () => {
    const g = view([
      trade({ id: 's', symbol: 'Z', direction: 'SHORT', quantity: 100 }),
      trade({ id: 'a', symbol: 'A', quantity: 1 }),
      trade({ id: 'b', symbol: 'B', quantity: 5 }),
    ], { A: quote('A', 100), B: quote('B', 100) })
    expect(g.map(x => x.symbol)).toEqual(['B', 'A', 'Z'])
  })
})

describe('field helpers', () => {
  it('treats a stop of 0 and a missing target as not recorded', () => {
    expect(recordedStop({ stop_loss: 0 })).toBeNull()
    expect(recordedStop({ stop_loss: 12.5 })).toBe(12.5)
    expect(recordedTarget({ take_profit: null })).toBeNull()
    expect(recordedTarget({ take_profit: 40 })).toBe(40)
  })
  it('sharedField', () => {
    expect(sharedField<number>([])).toEqual({ kind: 'none' })
    expect(sharedField([null, null])).toEqual({ kind: 'none' })
    expect(sharedField([null, null], false)).toEqual({ kind: 'same', value: null })
    expect(sharedField([1, 2])).toEqual({ kind: 'mixed' })
  })
})

describe('price reason matches the header (review F5)', () => {
  it('a quote dated after the device clock is "future", not "expired"', () => {
    const trades = [trade()]
    const quotes = { A: quote('A', 110, now + 5 * 60_000) }
    expect(view(trades, quotes, { now })[0].priceState).toBe('future')
    expect(view(trades, { A: quote('A', 110, now - 20 * 60_000) }, { now })[0].priceState).toBe('expired')
  })
})

describe('holdingsView order follows the weight basis', () => {
  it('on the cost basis sorts every group by cost, matching the weight column', () => {
    // PRC is priced (value 500, cost 1000); UNP's quote expired (cost 800). Basis is cost for both.
    const trades = [
      trade({ id: 'p', symbol: 'PRC', quantity: 10, entry_price: 100, fees: 0 }),
      trade({ id: 'u', symbol: 'UNP', quantity: 10, entry_price: 80, fees: 0 }),
    ]
    const g = view(trades, { PRC: quote('PRC', 50), UNP: quote('UNP', 90, now - 30 * 60_000) }, { now })
    expect(g.map(x => x.symbol)).toEqual(['PRC', 'UNP'])
    expect(g.map(x => x.weightBasis)).toEqual(['cost', 'cost'])
    expect(g[0].weight!).toBeGreaterThan(g[1].weight!)
  })
  it('on the value basis sorts by market value', () => {
    const trades = [
      trade({ id: 'p', symbol: 'PRC', quantity: 10, entry_price: 100, fees: 0 }),
      trade({ id: 'u', symbol: 'UNP', quantity: 10, entry_price: 80, fees: 0 }),
    ]
    const g = view(trades, { PRC: quote('PRC', 50), UNP: quote('UNP', 90) }, { now })
    expect(g.map(x => x.symbol)).toEqual(['UNP', 'PRC'])
    expect(g[0].weight!).toBeGreaterThan(g[1].weight!)
  })
})

describe('holdingsView with an IBKR fallback price', () => {
  const ib = { symbol: 'DRUG', price: 2.5, kind: 'close' as const, day: '2026-11-27', time: null, delayed: false, dataAt: Date.parse('2026-11-27T21:00:00Z'), source: 'daily_scan' as const }
  const ibQuote = { symbol: 'DRUG', price: 2.5, change: null, changePct: null, at: now, source: 'IBKR' as const, ibkr: ib }

  it('values the holding like an FMP price and carries the IBKR source for the label', () => {
    const trades = [trade({ id: 'd', symbol: 'DRUG', entry_price: 2, quantity: 100, fees: 1 }), trade({ id: 'b', symbol: 'B', quantity: 1, entry_price: 50, fees: 0 })]
    const quotes = { DRUG: ibQuote, B: quote('B', 60) }
    const snap = portfolioSnapshot(trades, 10000, quotes, now)
    const g = holdingsView(trades, snap, { quotes, now })
    const drug = g.find(x => x.symbol === 'DRUG')!
    expect(drug.priceState).toBe('ok')
    expect(drug.price).toBe(2.5)
    expect(drug.value).toBe(250)
    expect(drug.gain).toBe(250 - 200 - 1)
    expect(drug.weightBasis).toBe('value')
    expect(drug.ibkr).toEqual(ib)
    expect(g.find(x => x.symbol === 'B')!.ibkr).toBeNull()
  })

  it('an FMP 402 with no IBKR price stays missing with the service error', () => {
    const trades = [trade({ id: 'd', symbol: 'DRUG' })]
    const quotes = { DRUG: { symbol: 'DRUG', price: null, change: null, changePct: null, at: now, error: 'HTTP 402' } }
    const g = holdingsView(trades, portfolioSnapshot(trades, 10000, quotes, now), { quotes, now })
    expect(g[0]).toMatchObject({ priceState: 'missing', quoteError: 'HTTP 402', value: null, ibkr: null })
  })
})
