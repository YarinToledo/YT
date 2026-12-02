import { describe, expect, it } from 'vitest'
import { portfolioSnapshot } from './portfolio'
import { ATTENTION_THRESHOLD, buildPortfolioView, checkQuote, NO_HORIZON_ONE_KEY, PORTFOLIO_VIEW_KEYS, type PortfolioViewInput } from './portfolioView'
import { LESSON_MODEL } from './allocation'
import type { SystemStatusModel } from './systemStatus'
import type { Trade } from './types'

const now = Date.parse('2026-11-28T12:00:00Z')
const trade = (patch: Partial<Trade> = {}): Trade => ({ id: 'a', symbol: 'A', company: null, direction: 'LONG', status: 'OPEN', entry_price: 100, quantity: 2, stop_loss: 90, take_profit: 130, exit_price: null, fees: 2, opened_at: '2026-11-01', closed_at: null, setup: null, notes: null, created_at: '2026-11-01', investment_horizon: 'LONG_TERM', ...patch })
const quote = (symbol: string, price: number | null, at: number | undefined = now) => ({ symbol, price, at, change: null, changePct: null })

function view(trades: Trade[], quotes: PortfolioViewInput['quotes'], patch: Partial<PortfolioViewInput> = {}) {
  return buildPortfolioView({ trades, capital: 1000, quotes, system: null, demo: false, now, ...patch })
}

describe('header numbers', () => {
  it('market P&L is realized + unrealized and equals value minus net deposited capital', () => {
    const trades = [trade(), trade({ id: 'c', status: 'CLOSED', exit_price: 120, fees: 3 })]
    const v = view(trades, { A: quote('A', 110) })
    expect(v.realized).toBe(37); expect(v.unrealized.value).toBe(18)
    expect(v.marketPnl).toEqual({ value: 55, reason: null })
    expect(v.value.value! - v.netDeposited).toBeCloseTo(v.marketPnl.value!, 9)
    // The snapshot is the same call the screen made before (net deposited capital as the base).
    expect(v.snapshot).toEqual(portfolioSnapshot(trades, 1000, { A: quote('A', 110) }, now))
    expect(v.pnlPctOfNetDeposited).toBeCloseTo(0.055, 12)
  })
  it('no holdings: value is the cash and P&L the realized result', () => {
    const v = view([trade({ status: 'CLOSED', exit_price: 110, fees: 0 })], {})
    expect(v.value.value).toBe(1020); expect(v.marketPnl.value).toBe(20); expect(v.quotes.state).toBe('none')
  })
  it('a missing price leaves value and P&L null with the symbols named, never 0', () => {
    const v = view([trade(), trade({ id: 'b', symbol: 'B' })], { A: quote('A', 110), B: quote('B', null) })
    expect(v.value).toEqual({ value: null, reason: { code: 'missing', symbols: ['B'] } })
    expect(v.marketPnl.value).toBeNull(); expect(v.marketPnl.reason?.code).toBe('missing')
    expect(v.pnlPctOfNetDeposited).toBeNull(); expect(v.realized).toBe(0)
  })
  it('expired prices are reported as expired, not missing', () => {
    const v = view([trade()], { A: quote('A', 110, now - 16 * 60_000) })
    expect(v.value.reason).toEqual({ code: 'expired' })
    expect(v.quotes).toMatchObject({ state: 'expired', expired: true, missing: [], validMin: 15, fetchedAt: now - 16 * 60_000 })
  })
  it('loading, failed and demo reasons', () => {
    expect(view([trade()], {}, { refreshing: true }).value.reason).toEqual({ code: 'loading' })
    expect(view([trade()], {}, { quotesFailed: true }).value.reason).toEqual({ code: 'failed' })
    const d = view([trade()], {}, { demo: true })
    expect(d.value.reason).toEqual({ code: 'demo' }); expect(d.quotes).toMatchObject({ source: 'demo', state: 'demo' })
    expect(d.attention.some(a => a.kind === 'quotes-expired')).toBe(false)
  })
  it('open shorts: value, unrealized, P&L and cash are withheld with the reason', () => {
    const v = view([trade(), trade({ id: 's', symbol: 'S', direction: 'SHORT' })], { A: quote('A', 110) })
    expect(v.value.reason).toEqual({ code: 'shorts' }); expect(v.unrealized.reason).toEqual({ code: 'shorts' })
    expect(v.marketPnl.value).toBeNull(); expect(v.sleeves.cash).toEqual({ value: null, reason: { code: 'shorts' } })
  })
  it('percent is null when net deposited capital is zero or negative', () => {
    expect(view([], {}, { capital: 0 }).pnlPctOfNetDeposited).toBeNull()
    expect(view([], {}, { capital: -5 }).pnlPctOfNetDeposited).toBeNull()
  })
})

describe('quotes', () => {
  it('falls back to the screen fetch time only when no held quote carries one', () => {
    expect(view([], {}, { fetchedAt: 5 }).quotes.fetchedAt).toBeNull()
    expect(view([trade()], { A: quote('A', 110, now - 60_000) }, { fetchedAt: now }).quotes.fetchedAt).toBe(now - 60_000)
  })
  it('fetchedAt is the oldest valid retrieval time among held symbols', () => {
    const v = view([trade(), trade({ id: 'b', symbol: 'B' })], { A: quote('A', 110, now - 60_000), B: quote('B', 50, now - 5 * 60_000) })
    expect(v.quotes).toMatchObject({ state: 'fresh', fetchedAt: now - 5 * 60_000, expired: false, source: 'FMP' })
  })
  it('checkQuote mirrors the portfolio validity rule with a reason', () => {
    expect(checkQuote(undefined, now).problem).toBe('no-quote')
    expect(checkQuote(quote('A', 0), now).problem).toBe('no-price')
    expect(checkQuote({ ...quote('A', 10), at: undefined }, now).problem).toBe('no-price')
    expect(checkQuote(quote('A', 10, now + 1), now).problem).toBe('future')
    expect(checkQuote(quote('A', 10, now - 15 * 60_000), now)).toEqual({ price: 10, at: now - 15 * 60_000, problem: null })
    expect(checkQuote(quote('A', 10, now - 15 * 60_000 - 1), now).problem).toBe('expired')
    // Same answer as portfolioSnapshot for each case.
    for (const q of [quote('A', 10, now - 16 * 60_000), quote('A', 10, now + 1), quote('A', 0), quote('A', 10)]) {
      expect(portfolioSnapshot([trade()], 1000, { A: q }, now).rows[0].price).toBe(checkQuote(q, now).price)
    }
  })
})

describe('long / short split', () => {
  it('uses the long-term plan basePct as the target when saved', () => {
    const trades = [trade(), trade({ id: 'b', symbol: 'B', quantity: 1, investment_horizon: 'SHORT_TERM' }), trade({ id: 'u', symbol: 'U', quantity: 1, investment_horizon: null })]
    const v = view(trades, { A: quote('A', 100), B: quote('B', 100), U: quote('U', 100) }, { targetLongPct: LESSON_MODEL.basePct - 15 })
    expect(v.sleeves.target).toEqual({ longPct: 60, shortPct: 40, source: 'model' })
    expect(v.sleeves.long).toMatchObject({ value: 200, pctOfHoldings: 0.5, targetPct: 60 })
    expect(v.sleeves.long.vsTargetPts).toBeCloseTo(-10, 9)
    expect(v.sleeves.short.vsTargetPts).toBeCloseTo(-15, 9)
    expect(v.sleeves.unclassified).toEqual({ value: 100, pctOfHoldings: 0.25 })
    expect(v.sleeves).toMatchObject({ basis: 'value', holdingsTotal: 400, hasHoldings: true })
    expect(v.sleeves.cash.value).toBe(1000 - 400 - 6)
  })
  it('falls back to 75/25 labelled default when the pref is absent or invalid', () => {
    expect(view([], {}).sleeves.target).toEqual({ longPct: 75, shortPct: 25, source: 'default' })
    for (const p of [null, undefined, 0, -1, 101, NaN]) expect(view([], {}, { targetLongPct: p }).sleeves.target.source).toBe('default')
  })
  it('reports the cost basis when a price is missing, and null shares with no holdings', () => {
    expect(view([trade()], {}).sleeves.basis).toBe('cost')
    const empty = view([], {})
    expect(empty.sleeves.hasHoldings).toBe(false); expect(empty.sleeves.long.vsTargetPts).toBeNull()
  })
})

describe('attention strip', () => {
  const kinds = (v: ReturnType<typeof view>) => v.attention.map(a => a.kind)
  it('flags a price within the display threshold of a stop or target, and a reached level', () => {
    expect(ATTENTION_THRESHOLD).toBe(0.02)
    const near = view([trade({ stop_loss: 98, take_profit: 200 })], { A: quote('A', 100) })
    expect(near.attention).toEqual([{ kind: 'near-stop', symbol: 'A', key: expect.any(String), vars: { symbol: 'A', price: 100, level: 98, distance: 0.02 } }])
    expect(kinds(view([trade({ stop_loss: 97.9, take_profit: 200 })], { A: quote('A', 100) }))).toEqual([])
    expect(kinds(view([trade({ stop_loss: 101 })], { A: quote('A', 100) }))).toEqual(['stop-reached'])
    expect(kinds(view([trade({ take_profit: 101.5 })], { A: quote('A', 100) }))).toEqual(['near-target'])
    expect(kinds(view([trade({ take_profit: 99 })], { A: quote('A', 100) }))).toEqual(['target-reached'])
  })
  it('mirrors the levels for short sales and ignores missing levels', () => {
    expect(kinds(view([trade({ direction: 'SHORT', stop_loss: 101, take_profit: 50 })], { A: quote('A', 100) }))).toEqual(['near-stop'])
    expect(kinds(view([trade({ direction: 'SHORT', stop_loss: 99, take_profit: null })], { A: quote('A', 100) }))).toEqual(['stop-reached'])
    expect(kinds(view([trade({ stop_loss: 0, take_profit: null })], { A: quote('A', 100) }))).toEqual([])
  })
  it('does not check levels without a valid price, and says prices expired instead', () => {
    expect(kinds(view([trade({ stop_loss: 99 })], { A: quote('A', 100, now - 20 * 60_000) }))).toEqual(['quotes-expired'])
    expect(kinds(view([trade({ stop_loss: 99, status: 'PLANNED' })], { A: quote('A', 100) }))).toEqual([])
  })
  it('one item per symbol and level even with several lots', () => {
    const v = view([trade({ stop_loss: 99 }), trade({ id: 'a2', stop_loss: 99 })], { A: quote('A', 100) })
    expect(kinds(v)).toEqual(['near-stop'])
  })
  it('lists holdings without a horizon in one item', () => {
    const v = view([trade({ investment_horizon: null, symbol: 'Z' }), trade({ id: 'b', investment_horizon: null, symbol: 'B' }), trade({ id: 'b2', investment_horizon: null, symbol: 'B' })], {})
    expect(v.attention.find(a => a.kind === 'no-horizon')?.vars).toEqual({ n: 2, symbols: 'B, Z' })
  })
  it('flags the worker only when the status model says the service is not reporting', () => {
    const status = (mark: 'ok' | 'warn' | 'unknown'): SystemStatusModel => ({ kind: 'status', notice: null, summary: { mark, row: null, text: { key: 'x' } },
      rows: [{ id: 'service', label: 'Service on the computer', mark, text: { key: 'No report since {time} ({ago} ago)', vars: { time: '10:00', ago: '1 h' } }, detail: [] }] })
    const w = view([], {}, { system: status('warn') })
    expect(w.attention).toEqual([{ kind: 'worker-silent', key: expect.any(String), vars: { status: { key: 'No report since {time} ({ago} ago)', vars: { time: '10:00', ago: '1 h' } } } }])
    expect(view([], {}, { system: status('ok') }).attention).toEqual([])
    expect(view([], {}, { system: status('unknown') }).attention).toEqual([])
    expect(view([], {}, { system: { kind: 'demo', text: { key: 'x' } } }).attention).toEqual([])
  })
  it('orders expired, worker, stop, target, horizon', () => {
    const status: SystemStatusModel = { kind: 'status', notice: null, summary: { mark: 'warn', row: 'service', text: { key: 'x' } }, rows: [{ id: 'service', label: '', mark: 'warn', text: { key: 'x' }, detail: [] }] }
    const v = view([trade({ symbol: 'A', take_profit: 101 }), trade({ id: 'b', symbol: 'B', stop_loss: 99, investment_horizon: null }), trade({ id: 'c', symbol: 'C' })],
      { A: quote('A', 100), B: quote('B', 100), C: quote('C', 100, now - 20 * 60_000) }, { system: status })
    expect(kinds(v)).toEqual(['quotes-expired', 'worker-silent', 'near-stop', 'near-target', 'no-horizon'])
  })
})

it('exports every key it emits', () => {
  expect(PORTFOLIO_VIEW_KEYS.length).toBeGreaterThan(10)
  expect(new Set(PORTFOLIO_VIEW_KEYS).size).toBe(PORTFOLIO_VIEW_KEYS.length)
})

describe('review fixes', () => {
  // F3: open shorts with a recorded stop are priced, so their expiry shows (with the refresh control) instead of the
  // stop check stopping silently.
  it('an expired quote on an open short is reported as expired, with an attention item', () => {
    const short = trade({ id: 's', symbol: 'TSLA', direction: 'SHORT', entry_price: 250, stop_loss: 260, take_profit: null })
    const fresh = view([short], { TSLA: quote('TSLA', 259) })
    expect(fresh.quotes.state).toBe('fresh')
    expect(fresh.attention.map(a => a.kind)).toEqual(['near-stop'])
    const old = view([short], { TSLA: quote('TSLA', 259, now - 20 * 60_000) })
    expect(old.quotes).toMatchObject({ state: 'expired', expired: true })
    expect(old.attention.map(a => a.kind)).toEqual(['quotes-expired'])
  })
  it('only open trades count toward the priced symbols', () => {
    expect(view([trade({ status: 'PLANNED' })], {}).quotes.state).toBe('none')
  })

  // F4: the net deposited capital says what it is made of, and never claims deposits it could not load.
  it('capital basis: unavailable flows, none recorded, recorded', () => {
    expect(view([], {}, { startingCapital: 1000, flowsAvailable: false }).capitalBasis)
      .toEqual({ flows: 'unavailable', startingCapital: 1000, netFlows: 0 })
    expect(view([], {}, { startingCapital: 1000, flowCount: 0 }).capitalBasis.flows).toBe('none')
    expect(view([], {}, { capital: 1500, startingCapital: 1000, flowCount: 2 }).capitalBasis)
      .toEqual({ flows: 'recorded', startingCapital: 1000, netFlows: 500 })
    expect(view([], {}).capitalBasis).toEqual({ flows: 'none', startingCapital: null, netFlows: null })
  })
})

describe('review fixes', () => {
  it('a failed refresh with still-valid earlier prices keeps the prices state and flags the failure', () => {
    const v = view([trade({ quantity: 10, fees: 1 })], { A: quote('A', 110, now - 60_000) }, { capital: 10000, quotesFailed: true })
    expect(v.quotes).toMatchObject({ state: 'fresh', fetchedAt: now - 60_000, refreshFailed: true })
    expect(v.value.value).toBe(10099)
  })
  it('a failed refresh that leaves a symbol without a price is still the failed state', () => {
    const v = view([trade()], {}, { quotesFailed: true })
    expect(v.quotes).toMatchObject({ state: 'failed', refreshFailed: true })
    expect(v.value.reason).toEqual({ code: 'failed' })
  })
  it('no-horizon uses a singular key for one holding', () => {
    const one = view([trade({ investment_horizon: null })], { A: quote('A', 110) })
    expect(one.attention.find(a => a.kind === 'no-horizon')?.key).toBe(NO_HORIZON_ONE_KEY)
    const two = view([trade({ investment_horizon: null }), trade({ id: 'b', symbol: 'B', investment_horizon: null })], { A: quote('A', 110), B: quote('B', 110) })
    expect(two.attention.find(a => a.kind === 'no-horizon')?.key).toBe('{n} holdings without a horizon (long or short term): {symbols}')
    expect(PORTFOLIO_VIEW_KEYS).toContain(NO_HORIZON_ONE_KEY)
  })
})
