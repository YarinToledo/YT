import { describe, expect, it } from 'vitest'
import {
  choiceOnSubmit, draftFor, growthMissing, isIncluded, lensTarget, marketState, offerSymbol, parseLens, projectionsView,
  marginMissingReason, reportedGroups, savedNotesLoad, savedThesis, symbolFromQuery, tickerLike, toggleInclude,
} from './analyzeView'
import { researchOnlyData, type MarketData } from './market'
import { assess, blankDraft, defaultPolicy, type Draft } from './research/engine'
import type { CompanyHit, Decision } from './research/api'
import type { LtInputs } from './ltTypes'

const hit = (ticker: string, name = ticker): CompanyHit => ({ cik: '1', ticker, name, exchange: 'Nasdaq' })

const md = (over: Partial<MarketData> = {}): MarketData => ({
  symbol: 'ACME', fetchedAt: '2026-11-30T15:00:00.000Z', profile: null, bars: [], fundamentals: null, years: [], peers: [], errors: {}, ...over,
})

describe('lenses', () => {
  it('reads the spec lenses and the old map names, rejects the rest', () => {
    for (const l of ['summary', 'reported', 'value', 'rules', 'technical', 'news', 'price', 'projections']) expect(parseLens(l)).toBe(l)
    expect(parseLens('VALUE')).toBe('value')
    expect(parseLens('overview')).toBe('summary')
    expect(parseLens('growth')).toBe('reported')
    expect(parseLens('health')).toBe('reported')
    expect(parseLens('nope')).toBeNull()
    expect(parseLens(null)).toBeNull()
  })
  it('news lives inside the reported data', () => {
    expect(lensTarget('news')).toEqual({ section: 'reported', anchor: 'az-news' })
    expect(lensTarget('rules')).toEqual({ section: 'rules', anchor: 'az-rules' })
  })
})

describe('search box', () => {
  it('takes a ticker-shaped query as a symbol, never a Hebrew or spaced name', () => {
    expect(symbolFromQuery(' nvda ')).toBe('NVDA')
    expect(symbolFromQuery('BRK.B')).toBe('BRK.B')
    expect(symbolFromQuery('פלנטיר')).toBeNull()
    expect(symbolFromQuery('Palantir Technologies')).toBeNull()
    expect(symbolFromQuery('')).toBeNull()
  })
  it('Enter picks the exact ticker hit, else the typed symbol when allowed', () => {
    const hits = [hit('PLTR', 'Palantir'), hit('PLTRX')]
    expect(choiceOnSubmit('pltr', hits, true)).toEqual({ kind: 'company', hit: hits[0] })
    expect(choiceOnSubmit('QQQ', hits, true)).toEqual({ kind: 'symbol', symbol: 'QQQ' })
    expect(choiceOnSubmit('QQQ', hits, false)).toBeNull()
    expect(choiceOnSubmit('פלנטיר', hits, true)).toBeNull()
  })
  it('a typed company name is never opened as a made-up ticker while there are hits (review S4-1)', () => {
    const nvda = [hit('NVDA', 'NVIDIA Corp')]
    expect(choiceOnSubmit('nvidia', nvda, true)).toBeNull()
    expect(offerSymbol('nvidia', nvda, true)).toBeNull()
    // Before the search settled for this text (Enter inside the 400 ms debounce): wait for the list.
    expect(choiceOnSubmit('nvidia', [], true, false)).toBeNull()
    expect(offerSymbol('nvidia', [], true, false)).toBeNull()
    // The search finished and found nothing (or failed): the typed text may be opened as a symbol.
    expect(choiceOnSubmit('nvidia', [], true, true)).toEqual({ kind: 'symbol', symbol: 'NVIDIA' })
    // Short ticker-shaped text stays a symbol, also next to other hits and before the search settles.
    expect(choiceOnSubmit('spy', nvda, true, false)).toEqual({ kind: 'symbol', symbol: 'SPY' })
    expect(choiceOnSubmit('brk.b', [], true, false)).toEqual({ kind: 'symbol', symbol: 'BRK.B' })
    expect(tickerLike('NVIDIA')).toBe(false)
    expect(tickerLike('GOOGL')).toBe(true)
  })
  it('offers the typed symbol only when it is not already a hit', () => {
    expect(offerSymbol('PLTR', [hit('PLTR')], true)).toBeNull()
    expect(offerSymbol('SPY', [], true)).toBe('SPY')
    expect(offerSymbol('SPY', [], false)).toBeNull()
  })
})

describe('market data state', () => {
  it('a failed load carries the reason and no date', () => {
    const s = marketState({ symbol: 'ACME', loading: false, error: 'FMP 429', data: null, demo: false })
    expect(s).toEqual({ kind: 'failed', reason: 'FMP 429' })
    expect(JSON.stringify(s)).not.toMatch(/fetchedAt|20\d\d-/)
  })
  it('uses the snapshot time, not the time of the page load', () => {
    const s = marketState({ symbol: 'ACME', loading: false, error: null, data: { ...md({ bars: [{ date: '2026-11-27', open: 1, high: 1, low: 1, close: 1, volume: 0 }], dataSources: { history: 'FMP' } }), cache: { cached: false, stale: false, at: 1 } }, demo: false })
    expect(s).toMatchObject({ kind: 'ok', fetchedAt: '2026-11-30T15:00:00.000Z', copy: 'fresh', lastBar: '2026-11-27', provider: 'FMP', savedAt: null })
  })
  it('names saved and stale copies with their save time', () => {
    expect(marketState({ symbol: 'A', loading: false, error: null, data: { ...md(), cache: { cached: true, stale: false, at: 5 } }, demo: false })).toMatchObject({ copy: 'saved', savedAt: 5 })
    expect(marketState({ symbol: 'A', loading: false, error: null, data: { ...md(), cache: { cached: true, stale: true, at: 7 } }, demo: false })).toMatchObject({ copy: 'stale', savedAt: 7 })
    expect(marketState({ symbol: 'A', loading: false, error: null, data: md(), demo: true })).toMatchObject({ copy: 'demo' })
  })
  it('a refresh that fails keeps the data and reports the error', () => {
    expect(marketState({ symbol: 'A', loading: false, error: 'timeout', data: md(), demo: false })).toMatchObject({ kind: 'ok', refreshError: 'timeout' })
    expect(marketState({ symbol: 'A', loading: true, error: null, data: md(), demo: false })).toMatchObject({ kind: 'ok', refreshing: true })
    expect(marketState({ symbol: 'A', loading: true, error: null, data: null, demo: false })).toEqual({ kind: 'loading' })
    expect(marketState({ symbol: null, loading: false, error: null, data: null, demo: false })).toEqual({ kind: 'idle' })
  })
})

describe('reported data', () => {
  const data = md({
    profile: { symbol: 'ACME', name: 'Acme', price: 10, changePct: 1, marketCap: 5e9, beta: null, sector: 'Tech', industry: null, country: null, exchange: null, website: null, description: null, ceo: null, employees: null, image: null, currency: 'USD' },
    fundamentals: { pe: 20, ps: null, pb: 3, evEbitda: 12, grossMargin: 0.5, operatingMargin: 0.2, netMargin: 0.1, roe: 0.15, debtToEquity: 0.4, currentRatio: 1.5, dividendYield: null, fcfYield: 0.03 },
    years: [
      { year: '2024', periodEnd: '2024-12-31', currency: 'USD', revenue: 100, netIncome: 10, eps: 1 },
      { year: '2025', periodEnd: '2025-12-31', currency: 'USD', revenue: 120, netIncome: 18, eps: 1.8, sources: [{ metric: 'revenue', url: 'https://sec.gov/r', filed: '2026-02-01' }] },
    ],
    dataSources: { income: 'SEC', ratios: 'FMP', metrics: 'FMP', profile: 'FMP' },
  })
  const groups = reportedGroups(data)
  const fig = (g: string, label: string) => groups.find(x => x.id === g)!.figures.find(f => f.label === label)!
  it('has the four groups (and the balance sheet) in order', () => {
    expect(groups.map(g => g.id)).toEqual(['revenue', 'profit', 'eps', 'valuation', 'balance'])
  })
  it('every shown figure has a basis and a source; annual ones a period and filing link', () => {
    for (const g of groups) for (const f of g.figures) if (f.value != null) { expect(f.basis).toBeTruthy(); expect(f.source).toBeTruthy() }
    expect(fig('revenue', 'Revenue')).toMatchObject({ value: 120, source: 'SEC', period: '2025-12-31', url: 'https://sec.gov/r' })
    expect(fig('valuation', 'P/E')).toMatchObject({ value: 20, source: 'FMP', basis: 'Trailing 12 months' })
  })
  it('derived values reuse the existing definitions', () => {
    expect(fig('revenue', 'Annual revenue growth').value).toBeCloseTo(0.2)
    expect(fig('profit', 'Net margin (annual report)').value).toBeCloseTo(0.15)
  })
  it('a missing figure has a reason instead of a value', () => {
    const ps = fig('valuation', 'P/S')
    expect(ps.value).toBeNull()
    expect(ps.missing).toBe('Not reported by the data source')
    const failed = reportedGroups(md({ errors: { ratios: '429', income: '429' } }))
    const pe = failed.find(g => g.id === 'valuation')!.figures.find(f => f.label === 'P/E')!
    expect(pe.missing).toMatch(/error/)
    const rev = failed.find(g => g.id === 'revenue')!.figures[0]
    expect(rev.missing).toMatch(/error/)
    for (const g of reportedGroups(researchOnlyData('X'))) for (const f of g.figures) { expect(f.value).toBeNull(); expect(f.missing).toBeTruthy() }
  })
  it('explains a missing growth figure', () => {
    expect(growthMissing([])).toBe('Needs two annual reports')
    expect(growthMissing([{ year: '2024', revenue: 1, netIncome: 0, eps: 0, currency: 'USD' }, { year: '2025', revenue: 1, netIncome: 0, eps: 0, currency: 'EUR' }])).toMatch(/currencies/)
  })
})

describe('saved thesis and risks', () => {
  const lt = (checklist: LtInputs['checklist']) => ({ data: { asOf: '2026-11-01', urls: {}, checklist } as LtInputs, createdAt: '2026-11-02T10:00:00Z' })
  const decision = (ticker: string, thesis: string, counter: string, createdAt: string) => ({ createdAt, data: { ...blankDraft(), ticker, thesis, counter } } as unknown as Decision)
  it('prefers the long-term inputs, then the newest decision, then the draft', () => {
    const decisions = [decision('ACME', 'old', 'old risk', '2026-01-01'), decision('ACME', 'new', 'new risk', '2026-06-01'), decision('OTHER', 'x', 'y', '2026-09-01')]
    expect(savedThesis({ symbol: 'ACME', lt: lt({ thesis: 'moat' }), decisions })).toEqual({
      thesis: { text: 'moat', from: 'longterm', at: '2026-11-02T10:00:00Z' },
      risks: { text: 'new risk', from: 'decision', at: '2026-06-01' },
    })
    const draft: Draft = { ...blankDraft(), ticker: 'acme', thesis: 'draft thesis' }
    expect(savedThesis({ symbol: 'ACME', decisions: [], draft }).thesis).toEqual({ text: 'draft thesis', from: 'draft', at: null })
  })
  it('nothing written gives null (shown as "not entered"), and other symbols never leak in', () => {
    expect(savedThesis({ symbol: 'ACME', lt: lt({ thesis: '  ' }), decisions: [decision('OTHER', 'x', 'y', '2026-01-01')], draft: { ...blankDraft(), ticker: 'ZZZ', thesis: 'z' } })).toEqual({ thesis: null, risks: null })
  })
  it('one failed source is a load failure, never "not entered" (review S4-2)', () => {
    const ok = { state: 'ready' as const, decisions: [decision('ACME', 'dec thesis', '', '2026-06-01')], draft: null }
    const failedR = { state: 'error' as const, reason: 'network', decisions: [], draft: null }
    const ltOk = { state: 'ready' as const, row: lt({ risks: 'lt risk' }) }
    const ltFail = { state: 'error' as const, reason: 'RLS', row: null }
    // Research failed, long-term loaded: the risk from the long-term notes shows; the thesis carries the failure.
    const a = savedNotesLoad({ symbol: 'ACME', research: failedR, lt: ltOk, ltWanted: true })
    expect(a).toMatchObject({ state: 'ready', thesis: null, risks: { text: 'lt risk' }, partialError: { source: 'research', reason: 'network' } })
    // Long-term failed, research loaded.
    const b = savedNotesLoad({ symbol: 'ACME', research: ok, lt: ltFail, ltWanted: true })
    expect(b).toMatchObject({ state: 'ready', thesis: { text: 'dec thesis' }, risks: null, partialError: { source: 'longterm', reason: 'RLS' } })
    // Both failed, or the only wanted source failed: an error.
    expect(savedNotesLoad({ symbol: 'ACME', research: failedR, lt: ltFail, ltWanted: true })).toEqual({ state: 'error', reason: 'network' })
    expect(savedNotesLoad({ symbol: 'ACME', research: failedR, lt: { state: 'loading', row: null }, ltWanted: false })).toEqual({ state: 'error', reason: 'network' })
    // Both loaded: no partial error.
    expect(savedNotesLoad({ symbol: 'ACME', research: ok, lt: ltOk, ltWanted: true })).not.toHaveProperty('partialError')
  })
  it('a draft on the trade analysis type gets the real reason the margin is missing (review S4-4)', () => {
    const d: Draft = { ...blankDraft(), ticker: 'ACME', mode: 'trade', bear: '80', base: '100', bull: '120', price: '90' }
    expect(assess(d, defaultPolicy()).margin).toBeNull()
    expect(marginMissingReason(d)).toMatch(/trade analysis/)
    expect(marginMissingReason({ ...d, mode: 'investment' })).toBe('Needs an ordered positive range and a price')
    expect(marginMissingReason(null)).toBe('Needs an ordered positive range and a price')
  })
  it('matches share classes as one company', () => {
    expect(draftFor({ ...blankDraft(), ticker: 'GOOG' }, 'GOOGL')).not.toBeNull()
    expect(draftFor({ ...blankDraft(), ticker: 'MSFT' }, 'GOOGL')).toBeNull()
    expect(draftFor(null, 'GOOGL')).toBeNull()
  })
})

describe('projections', () => {
  it('reads the saved inputs with their date and source; none saved gives null', () => {
    expect(projectionsView(null)).toBeNull()
    const est = { label: 'FY2026', periodEnd: '2026-12-31', low: 1, avg: 2, high: 3, analysts: 9, basis: 'adjusted' as const }
    const v = projectionsView({ data: { asOf: '2026-10-01', urls: {}, ltgPct: 12, fy1: est }, source: 'ai', asOf: '2026-10-01', createdAt: '2026-10-02T00:00:00Z' })
    expect(v).toMatchObject({ asOf: '2026-10-01', source: 'ai', ltgPct: 12, waccPct: null, multiple: null, estimates: [est] })
  })
})

describe('long-term plan pin', () => {
  it('include adds and drops the exclusion; again removes', () => {
    const on = toggleInclude({ include: [], exclude: ['ACME'], conviction: [] }, 'ACME', 50)
    expect(on).toEqual({ include: ['ACME'], exclude: [], conviction: [] })
    expect(isIncluded(on, 'ACME')).toBe(true)
    const off = toggleInclude(on, 'ACME', 50)
    expect(off.include).toEqual([])
    expect(isIncluded(off, 'ACME')).toBe(false)
  })
  it('keeps the list within its maximum', () => {
    expect(toggleInclude({ include: ['A', 'B'], exclude: [], conviction: [] }, 'C', 2).include).toEqual(['B', 'C'])
  })
})
