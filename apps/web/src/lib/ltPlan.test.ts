import { describe, expect, it } from 'vitest'
import { LESSON_MODEL, longTermHoldings } from './allocation'
import { upgradeV1, LT_CRITERIA_V1 } from './ltCriteria'
import { buildLtPlan, collectCandidates, drawdownScenario, optionsSleeveUse, proposeSlots, riskProfile, slotOptions, top10Diff, top10Pe, top10Review, type PlanCandidate } from './ltPlan'
import type { ScreenRow } from './ltTypes'
import type { Trade } from './types'

const SECTORS = ['Technology', 'Health Care', 'Financials', 'Industrials', 'Energy', 'Utilities', 'Materials', 'Real Estate', 'Consumer Staples', 'Communication Services', 'Consumer Discretionary']
const cand = (s: string, patch: Partial<PlanCandidate> = {}): PlanCandidate => ({ s, sector: 'Technology', cap: 50e9, status: 'pass', valFactor: 0.5, score: 3, ...patch })
/** n passing names, each in its own sector. */
const spread = (n: number, prefix = 'S') => Array.from({ length: n }, (_, i) => cand(`${prefix}${i}`, { sector: SECTORS[i], valFactor: 0.9 - i * 0.01 }))
const opts = (patch: Partial<typeof LESSON_MODEL> = {}) => slotOptions({ ...LESSON_MODEL, ...patch })
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0)

describe('long-term slots', () => {
  it('template sums to 100', () => {
    const p = proposeSlots(spread(10), opts())
    expect([p.corePct, p.sleevePct, p.basePct, p.optionsPct]).toEqual([50, 50, 5, 0])
    expect(p.slots.map(x => x.pct)).toEqual(Array(10).fill(5))
    expect(p.corePct + sum(p.slots.map(x => x.pct)) + p.cashPct).toBe(100)
    expect(p.full).toBe(true)
    expect(p.cashPct).toBe(0)
    expect(p.warnings).toEqual([])
  })

  it('options 15% → 3.5% slots', () => {
    const p = proposeSlots(spread(10), opts({ optionsPct: 15 }))
    expect(p.sleevePct).toBe(35)
    expect(p.basePct).toBeCloseTo(3.5, 12)
    for (const x of p.slots) expect(x.pct).toBeCloseTo(3.5, 12)
    expect(p.warnings).toEqual([])
    expect(proposeSlots(spread(10), opts({ optionsPct: 10 })).warnings).toEqual(['options_outside_lesson'])
  })

  it('two conviction 6.5% → others 4.625%', () => {
    const p = proposeSlots(spread(10), opts(), { include: [], exclude: [], conviction: ['S3', 'S7'] })
    const conv = p.slots.filter(x => x.conviction)
    expect(conv.map(x => [x.s, x.pct])).toEqual([['S3', 6.5], ['S7', 6.5]])
    for (const x of p.slots.filter(x => !x.conviction)) expect(x.pct).toBeCloseTo(4.625, 12)
    expect(sum(p.slots.map(x => x.pct))).toBeCloseTo(50, 12)
    expect(conv[0].tags).toContain('conviction')
  })

  it('$0.9B capped at 3%', () => {
    const names = spread(10)
    names[4] = cand('SMALL', { sector: SECTORS[4], cap: 0.9e9 })
    const p = proposeSlots(names, opts())
    const small = p.slots.find(x => x.s === 'SMALL')!
    expect([small.pct, small.small]).toEqual([3, true])
    expect(small.tags).toEqual(expect.arrayContaining(['small', 'below_preferred_cap']))
    // The other nine share the rest so the sleeve stays 50% (@03:53–04:00).
    for (const x of p.slots.filter(x => !x.small)) expect(x.pct).toBeCloseTo(47 / 9, 12)
    // Under the ~$300M floor a name is skipped.
    const tiny = proposeSlots([cand('TINY', { cap: 2e8 })], opts())
    expect(tiny.skipped).toEqual([{ s: 'TINY', reason: 'below_floor', group: 'D', sector: 'Technology' }])
  })

  it('sector cap skips a 7th tech name', () => {
    const tech = Array.from({ length: 7 }, (_, i) => cand(`T${i}`, { valFactor: 0.9 - i * 0.01 }))
    const p = proposeSlots([...tech, ...spread(3, 'O').map((c, i) => ({ ...c, sector: SECTORS[i + 1], valFactor: 0.1 }))], opts())
    expect(p.slots.filter(x => x.sector === 'Technology').map(x => x.s)).toEqual(['T0', 'T1', 'T2', 'T3', 'T4', 'T5'])
    expect(p.skipped).toEqual([{ s: 'T6', reason: 'sector_cap', group: 'D', sector: 'Technology' }])
    expect(p.sectors[0]).toEqual({ sector: 'Technology', pct: 30, over: false })
    expect(p.slots).toHaveLength(9)
    expect(p.cashPct).toBeCloseTo(5, 12)
  })

  it('keeps sectors under the cap when a small cap pushes the others up', () => {
    const names = [...Array.from({ length: 6 }, (_, i) => cand(`T${i}`)), cand('SM', { sector: 'Energy', cap: 5e8 }), ...spread(3, 'O').map((c, i) => ({ ...c, sector: SECTORS[i + 1] }))]
    const p = proposeSlots(names, opts())
    expect(p.full).toBe(true)
    const tech = p.slots.filter(x => x.sector === 'Technology')
    expect(sum(tech.map(x => x.pct))).toBeCloseTo(30, 9)            // 6 × 5, not 6 × 5.22
    for (const x of p.slots.filter(x => x.sector !== 'Technology' && !x.small)) expect(x.pct).toBeCloseTo((47 - 30) / 3, 9)
    expect(sum(p.slots.map(x => x.pct))).toBeCloseTo(50, 9)
    expect(p.sectors.every(s => !s.over)).toBe(true)
  })

  it('priority A>B>C>D', () => {
    const names = [
      cand('D1', { valFactor: 0.99 }),
      cand('C1', { top10: true, status: 'near', sector: 'Health Care' }),
      cand('B1', { top10: true, sector: 'Financials' }),
      cand('A1', { held: true, top10: true, status: 'fail', sector: 'Energy' }),
      cand('A2', { held: true, sector: 'Utilities', valFactor: 0.1 }),
      cand('HELD', { held: true, status: 'near', sector: 'Materials' }),   // held but neither Top 10 nor passing: not a slot
      cand('NEAR', { status: 'near', sector: 'Industrials' }),            // near: never added automatically
    ]
    const p = proposeSlots(names, opts({ slots: 4 }))
    expect(p.slots.map(x => [x.s, x.group])).toEqual([['A2', 'A'], ['A1', 'A'], ['B1', 'B'], ['C1', 'C']])
    expect(p.skipped).toEqual([{ s: 'D1', reason: 'slots_full', group: 'D', sector: 'Technology' }])
    expect(p.slots.find(x => x.s === 'C1')!.tags).toContain('valuation_warning')
    expect(p.slots.find(x => x.s === 'A1')!.tags).toEqual(expect.arrayContaining(['held', 'top10', 'valuation_warning']))
    expect(p.slots.find(x => x.s === 'B1')!.tags).not.toContain('valuation_warning')
    // Pins: included first (even a near name), excluded never; core ETFs are not stock slots.
    const pinned = proposeSlots([...names, cand('QQQ', { top10: true })], opts({ slots: 4 }), { include: ['NEAR'], exclude: ['A2'], conviction: [] })
    expect(pinned.slots.map(x => x.s)).toEqual(['NEAR', 'A1', 'B1', 'C1'])
    expect(pinned.slots[0].tags).toContain('pinned')
    expect(pinned.skipped.map(x => [x.s, x.reason])).toEqual(expect.arrayContaining([['A2', 'excluded'], ['QQQ', 'core_etf'], ['D1', 'slots_full']]))
  })

  it('warns on valuation only for a Top 10 name the screen did not pass; not screened or missing data is neutral (§3.6)', () => {
    const names = [
      cand('NEW', { top10: true, status: null, sector: 'Health Care' }),     // no screen ran (production until it is built)
      cand('GAP', { top10: true, status: 'data', sector: 'Financials' }),    // screened, data missing
      cand('NR', { top10: true, status: 'near', sector: 'Energy' }),
      cand('FL', { top10: true, status: 'fail', sector: 'Utilities' }),
      cand('PIN', { status: null, sector: 'Materials' }),
    ]
    const p = proposeSlots(names, opts({ slots: 5 }), { include: ['PIN'], exclude: [], conviction: [] })
    const tags = (s: string) => p.slots.find(x => x.s === s)!.tags
    expect(tags('NEW')).toEqual(expect.arrayContaining(['top10', 'not_screened']))
    expect(tags('GAP')).toEqual(expect.arrayContaining(['top10', 'needs_data']))
    for (const s of ['NEW', 'GAP', 'PIN']) expect(tags(s), s).not.toContain('valuation_warning')
    expect(tags('PIN')).toContain('not_screened')
    expect(tags('NR')).toContain('valuation_warning')
    expect(tags('FL')).toContain('valuation_warning')
    for (const s of ['NR', 'FL']) expect(tags(s), s).not.toContain('not_screened')
  })

  it('7 candidates leave 15% cash', () => {
    const p = proposeSlots(spread(7), opts())
    expect(p.full).toBe(false)
    expect(p.slots.map(x => x.pct)).toEqual(Array(7).fill(5))
    expect(p.cashPct).toBeCloseTo(15, 12)
    expect(p.stockTargets).toEqual(Object.fromEntries(spread(7).map(c => [c.s, 5])))
  })

  it('flags unprofitable names above 10% and scales oversized conviction', () => {
    const names = spread(3).map(c => ({ ...c, profitable: false }))
    expect(proposeSlots(names, opts()).warnings).toEqual(['unprofitable_over'])
    const allConv = proposeSlots(spread(10), opts(), { include: [], exclude: [], conviction: spread(10).map(c => c.s) })
    expect(allConv.warnings).toContain('fixed_over_sleeve')
    expect(sum(allConv.slots.map(x => x.pct))).toBeCloseTo(50, 9)
  })
})

describe('plan, candidates and the Top-10 review', () => {
  const trade = (symbol: string, quantity: number, entry: number): Trade => ({ id: symbol, symbol, company: null, direction: 'LONG', status: 'OPEN', entry_price: entry, stop_loss: 0, take_profit: null, quantity, exit_price: null, fees: 0, opened_at: '2026-01-05', closed_at: null, setup: null, notes: null, created_at: '2026-01-05', investment_horizon: 'LONG_TERM' })

  it('collects one candidate per company and feeds buildPlan through stockTargets', () => {
    const rows: ScreenRow[] = [
      { s: 'NVDA', status: 'pass', score: 4, valFactor: 0.8, grades: { prof: 'A', growth: 'A', val: 'B' }, rules: [], flags: [] },
      { s: 'GOOGL', status: 'near', score: 2, valFactor: 0.6, grades: { prof: null, growth: null, val: null }, rules: [], flags: [] },
      { s: 'XOM', status: 'fail', score: 1, valFactor: 0.2, grades: { prof: null, growth: null, val: null }, rules: [], flags: [] },
    ]
    const cands = collectCandidates({
      rows, top10: ['GOOG', 'AAPL'], held: ['AAPL'],
      metrics: { NVDA: { sector: 'Technology', cap: 3e12, ni: 7e10 }, GOOGL: { sector: 'Communication Services', cap: 2e12, ni: 1e11 } },
      profiles: { AAPL: { sector: 'Technology', marketCap: 3.5e12 } },
    })
    expect(cands.map(c => c.s)).toEqual(['NVDA', 'GOOGL', 'XOM', 'AAPL'])
    expect(cands.find(c => c.s === 'GOOGL')).toMatchObject({ top10: true, status: 'near', profitable: true })
    expect(cands.find(c => c.s === 'AAPL')).toMatchObject({ held: true, top10: true, status: null, cap: 3.5e12 })

    const trades = [trade('AAPL', 10, 200), trade('QQQ', 10, 500)]
    const { proposal, plan } = buildLtPlan({ model: LESSON_MODEL, equity: 100_000, holdings: longTermHoldings(trades, {}), prices: {}, candidates: cands })
    expect(proposal.slots.map(x => [x.s, x.group])).toEqual([['AAPL', 'A'], ['GOOGL', 'C'], ['NVDA', 'D']])
    expect(plan.rows.filter(r => r.kind === 'stock').map(r => [r.symbol, r.targetPct])).toEqual([['AAPL', 5], ['GOOGL', 5], ['NVDA', 5]])
    expect(plan.plannedPct).toBe(65)
    expect(plan.unplannedPct).toBe(proposal.cashPct)
    expect(plan.rows.find(r => r.symbol === 'AAPL')).toMatchObject({ held: 2000, sector: 'Technology' })
  })

  it('the review is the first session of the next year', () => {
    expect(top10Review('2026-01-05', '2026-11-30')).toEqual({ reviewDay: '2027-01-04', openEt: '09:30', openIsrael: '16:30', due: false, soon: false, covered: true })
    expect(top10Review('2026-01-05', '2026-12-21').soon).toBe(true)
    expect(top10Review('2026-01-05', '2027-01-04').due).toBe(true)
    expect(top10Review('2026-01-05', '2027-01-02').due).toBe(false)     // Saturday before the first session
    expect(top10Review(null, '2026-11-30')).toMatchObject({ reviewDay: '2026-01-02', due: true })
    expect(top10Review('2027-03-01', '2027-06-01')).toMatchObject({ reviewDay: '2028-01-03', covered: false })
  })

  it('diffs the annual swap with share classes merged', () => {
    expect(top10Diff(['AAPL', 'GOOGL', 'INTC'], ['GOOG', 'AAPL', 'AVGO'])).toEqual({ stay: ['AAPL', 'GOOGL'], out: ['INTC'], in: ['AVGO'] })
  })
})

describe('portfolio construction V2 (invest3 §4)', () => {
  it('all-tech slots warn', () => {
    const tech = ['Information Technology', 'Communication Services', 'Technology']
    const names = Array.from({ length: 10 }, (_, i) => cand(`T${i}`, { sector: tech[i % 3], valFactor: 0.9 - i * 0.01 }))
    const noCap = (c = slotOptions({ ...LESSON_MODEL, maxSectorPct: 0 })) => c
    expect(proposeSlots(names, noCap()).warnings).toEqual(['all_tech'])
    // One non-tech name clears it; an unknown sector is not counted as tech.
    expect(proposeSlots([...names.slice(0, 9), cand('XOM', { sector: 'Energy' })], noCap()).warnings).toEqual([])
    expect(proposeSlots([...names.slice(0, 9), cand('UNK', { sector: null })], noCap()).warnings).toEqual([])
    // Off under a stored version-1 rule set (upgradeV1: requireNonTech false).
    expect(proposeSlots(names, slotOptions({ ...LESSON_MODEL, maxSectorPct: 0 }, upgradeV1(LT_CRITERIA_V1))).warnings).toEqual([])
  })

  it('25 → conservative, 30 → conservative, 50 → medium, 50.1 → high', () => {
    expect([25, 30, 50, 50.1].map(x => riskProfile(x).band)).toEqual(['conservative', 'conservative', 'medium', 'high'])
    expect(riskProfile(null).band).toBeNull()
    expect(riskProfile(40, null).band).toBeNull()
    expect(riskProfile(40).src).toBe('invest-workshop-2@0:57:52–0:59:09')
  })

  it('50% stocks vs 20% budget → over (−21.12%)', () => {
    const d = drawdownScenario(50, 20)
    expect(d.worst).toMatchObject({ id: 'ndx_2008', year: 2008, yearPct: -42.24 })
    expect(d.worst!.portfolioPct).toBeCloseTo(-21.12, 9)
    expect(d.rows.map(r => r.portfolioPct)).toEqual([-21.12, -19.155].map(x => expect.closeTo(x, 9)))
    expect(d.over).toBe(true)
    expect(drawdownScenario(40, 20).over).toBe(false)               // −16.90%
    expect(drawdownScenario(50, null).over).toBeNull()               // no budget typed: no verdict
    expect(drawdownScenario(null, 20)).toMatchObject({ rows: [], worst: null, over: null })
  })

  it('META 29 under, NVDA 56.26 over', () => {
    const names = [
      cand('META', { top10: true, pe: 29, sector: 'Communication Services' }),
      cand('NVDA', { top10: true, pe: 56.26 }),
      cand('TSLA', { top10: true, pe: 70.22, sector: 'Consumer Discretionary' }),
      cand('GOOGL', { top10: true, pe: 23, sector: 'Communication Services' }),
      cand('NOPE', { top10: true, pe: null, sector: 'Health Care' }),     // unknown P/E: no tag
      cand('XOM', { pe: 40, sector: 'Energy' }),                          // not Top 10: the check does not apply
    ]
    const p = proposeSlots(names, opts())
    const over = p.slots.filter(x => x.tags.includes('pe_above_top10_max')).map(x => x.s)
    expect(over.sort()).toEqual(['NVDA', 'TSLA'])
    // Basis: non-GAAP TTM when typed, else GAAP TTM (A).
    expect(top10Pe({ pe: 56.26, price: 120 }, 4)).toBe(30)
    expect(top10Pe({ pe: 56.26, price: 120 })).toBe(56.26)
    expect(top10Pe(undefined)).toBeNull()
    const cands = collectCandidates({ rows: [], top10: ['NVDA'], held: [], metrics: { NVDA: { sector: 'Information Technology', cap: 3e12, ni: 7e10, pe: 56.26, price: 120 } }, inputs: { NVDA: { ttmEpsAdj: 3 } } })
    expect(cands[0].pe).toBe(40)
  })

  it('premiums against the options sleeve', () => {
    const u = optionsSleeveUse([{ s: 'MU', premium: 2000 }, { s: 'MU', premium: 1000 }, { s: 'AAPL', premium: 14_000 }], { base: 100_000, optionsPct: 15 }, 10)
    expect([u.sleeveUsd, u.totalPremium, u.overSleeve]).toEqual([15_000, 17_000, true])
    expect(u.usedPct).toBeCloseTo(113.333, 3)
    expect(u.perName).toEqual([{ s: 'MU', premium: 3000, pctOfPortfolio: 3, over: false }, { s: 'AAPL', premium: 14_000, pctOfPortfolio: expect.closeTo(14, 9), over: true }])
    const none = optionsSleeveUse([{ s: 'MU', premium: 500 }], { base: 100_000, optionsPct: 0 })
    expect([none.usedPct, none.overSleeve, none.perName[0].over]).toEqual([null, null, null])
  })
})
