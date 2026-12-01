import { describe, expect, it } from 'vitest'
import { buildPlan, isAllocModel, LESSON_MODEL, longTermHoldings } from './allocation'
import type { Trade } from './types'

const lt = (symbol: string, quantity: number, entry: number, patch: Partial<Trade> = {}): Trade => ({
  id: symbol + quantity, symbol, company: null, direction: 'LONG', status: 'OPEN', entry_price: entry, stop_loss: entry * 0.8, take_profit: null,
  quantity, exit_price: null, fees: 0, opened_at: '2026-01-02', closed_at: null, setup: null, notes: null, created_at: '2026-01-02',
  investment_horizon: 'LONG_TERM', ...patch,
})

describe('long-term allocation model', () => {
  // Equity 100k × 75% → base 75k. 1% of base = $750.
  const trades = [
    lt('QQQ', 20, 500),          // 10k at cost, quote 600 → 12k = 16% (target 15%: within 1pp)
    lt('SPY', 10, 500),          // 5k = 6.7% → under 15%
    lt('AAPL', 30, 200),         // 6k = 8% → over the 7% cap
    lt('GOOG', 10, 150),         // merges with GOOGL from the list: 1.5k = 2% → under 5%
    lt('TINY', 1000, 3),         // 3k = 4%, small cap → over the 3% cap, not in the list
    lt('NVDA', 5, 100, { investment_horizon: 'SHORT_TERM' }), // not long term: ignored
    lt('MSFT', 5, 400, { status: 'CLOSED' }),                  // closed: ignored
  ]
  const prices = { QQQ: 600, SPY: null, IWM: 220, SMH: 250, AAPL: null, MSFT: 400 }
  const plan = buildPlan({
    model: LESSON_MODEL, equity: 100_000, top10: ['AAPL', 'MSFT', 'GOOGL'], holdings: longTermHoldings(trades, prices), prices,
    profiles: { AAPL: { sector: 'Technology', marketCap: 3e12 }, GOOGL: { sector: 'Communication', marketCap: 2e12 }, TINY: { sector: 'Technology', marketCap: 5e8 } },
  })
  const r = (s: string) => plan.rows.find(x => x.symbol === s)!

  it('sizes the base from equity and the plan share', () => {
    expect(plan.base).toBe(75_000)
    expect(plan.plannedPct).toBe(15 + 15 + 10 + 10 + 5 * 3)
    expect(plan.unplannedPct).toBe(35)
  })

  it('compares each slot with the long-term holdings', () => {
    expect(r('QQQ')).toMatchObject({ held: 12_000, status: 'ok' })
    expect(r('SPY')).toMatchObject({ held: 5_000, status: 'under', diff: 5_000 - 11_250 })
    expect(r('IWM')).toMatchObject({ status: 'missing', shares: Math.floor(7_500 / 220) })
    expect(r('AAPL')).toMatchObject({ status: 'over', overCap: 7 })
    expect(r('GOOG')).toMatchObject({ kind: 'stock', held: 1_500, status: 'under' })
    expect(r('MSFT')).toMatchObject({ status: 'missing', shares: Math.floor(3_750 / 400) })
    expect(r('TINY')).toMatchObject({ kind: 'other', smallCap: true, status: 'over', overCap: 3 })
    expect(plan.rows.some(x => x.symbol === 'NVDA')).toBe(false)
  })

  it('adds up sectors of the individual stocks and flags the cap', () => {
    expect(plan.sectors[0]).toMatchObject({ sector: 'Technology', over: false })
    expect(plan.sectors[0].pct).toBeCloseTo(0.12)
    const tight = buildPlan({ model: { ...LESSON_MODEL, maxSectorPct: 10 }, equity: 100_000, top10: [], holdings: longTermHoldings(trades, prices), prices, profiles: { AAPL: { sector: 'Technology', marketCap: 3e12 }, TINY: { sector: 'Technology', marketCap: 5e8 } } })
    expect(tight.sectors[0].over).toBe(true)
    expect(tight.unknownProfiles).toBe(1) // GOOG has no profile here
  })

  it('stockTargets override', () => {
    const p = buildPlan({
      model: { ...LESSON_MODEL, optionsPct: 15 }, equity: 100_000, top10: ['AAPL', 'MSFT', 'GOOGL'], holdings: longTermHoldings(trades, prices), prices,
      stockTargets: { MSFT: 6.5, GOOGL: 4.625, QQQ: 5 }, profiles: { TINY: { sector: 'Technology', marketCap: 5e8 } },
    })
    expect(p.rows.filter(x => x.kind === 'stock').map(x => [x.symbol, x.targetPct])).toEqual([['MSFT', 6.5], ['GOOG', 4.625]])
    expect(p.rows.find(x => x.symbol === 'AAPL')).toMatchObject({ kind: 'other', targetPct: null })   // the Top 10 list is ignored
    expect(p.rows.filter(x => x.symbol === 'QQQ')).toHaveLength(1)                                     // a core ETF stays core
    expect(p.plannedPct).toBe(50 + 6.5 + 4.625)
    expect(p.optionsPct).toBe(15)
    expect(p.unplannedPct).toBeCloseTo(100 - 61.125 - 15, 12)
  })

  it('leaves the options sleeve out of the Top 10 path, whose stocks do not make room for it', () => {
    // The long-term page saves optionsPct into the shared model; the Research Desk builder (no stockTargets) has no
    // options field and sizes 10 names at stockPct 5%, so it must not report −15% unplanned.
    const top10 = ['NVDA', 'MSFT', 'AAPL', 'AMZN', 'GOOGL', 'META', 'AVGO', 'TSLA', 'COST', 'NFLX']
    const p = buildPlan({ model: { ...LESSON_MODEL, optionsPct: 15 }, equity: 100_000, top10, holdings: new Map(), prices: {} })
    expect(p.plannedPct).toBe(100)
    expect(p.optionsPct).toBe(0)
    expect(p.unplannedPct).toBe(0)
  })

  it('old model valid', () => {
    const old = { basePct: 75, core: LESSON_MODEL.core, stockPct: 5, maxStockPct: 7, smallCapPct: 3, smallCapUnder: 2e9, maxSectorPct: 30 }
    expect(isAllocModel(old)).toBe(true)
    const p = buildPlan({ model: old, equity: 100_000, top10: ['AAPL'], holdings: new Map(), prices: {}, profiles: { AAPL: { sector: 'Technology', marketCap: 1.5e9 } } })
    expect(p.optionsPct).toBe(0)
    expect(p.rows.find(x => x.symbol === 'AAPL')).toMatchObject({ targetPct: 3, smallCap: true })    // the saved model keeps its $2B line
    expect(p.unplannedPct).toBe(100 - 53)
    expect(LESSON_MODEL).toMatchObject({ smallCapUnder: 1e9, slots: 10, convictionPct: 6.5, optionsPct: 0 })
    expect(isAllocModel({ ...LESSON_MODEL, slots: 2.5 })).toBe(false)
    expect(isAllocModel({ ...LESSON_MODEL, optionsPct: 120 })).toBe(false)
  })

  it('validates a stored model', () => {
    expect(isAllocModel(LESSON_MODEL)).toBe(true)
    expect(isAllocModel({ ...LESSON_MODEL, basePct: 0 })).toBe(false)
    expect(isAllocModel({ ...LESSON_MODEL, core: [{ symbol: 'bad sym', pct: 10 }] })).toBe(false)
    expect(isAllocModel(null)).toBe(false)
  })
})
