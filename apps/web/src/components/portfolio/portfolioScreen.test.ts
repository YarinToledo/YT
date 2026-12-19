/** Rendered-markup regressions for the "התיק שלי" components (review fixes). Server rendering shows the first paint,
 * before any effect runs, which is also what the quote hook's initial state looks like. */
import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Trade } from '../../lib/types'

const store = vi.hoisted(() => {
  // The screen is in Hebrew: i18n reads the saved language when it loads.
  ;(globalThis as Record<string, unknown>).localStorage = { getItem: () => 'he', setItem: () => {}, removeItem: () => {} }
  return { value: {} as Record<string, unknown> }
})
vi.mock('../../lib/store', () => ({ useStore: () => store.value }))
vi.mock('../../lib/data', async orig => ({ ...(await orig<Record<string, unknown>>()), isDemo: false }))

const { LangProvider, translate } = await import('../../lib/i18n')
const { buildPortfolioView } = await import('../../lib/portfolioView')
const { holdingsView } = await import('../../lib/holdingsView')
const { portfolioSnapshot } = await import('../../lib/portfolio')
const { default: PortfolioHeader } = await import('./PortfolioHeader')
const { default: AllocationSplit } = await import('./AllocationSplit')
const { default: AttentionStrip } = await import('./AttentionStrip')
const { default: HoldingsList, useHoldingQuotes, horizonBuckets } = await import('./HoldingsList')
const { default: HoldingDetail } = await import('./HoldingDetail')

const now = Date.now()
const he = (k: string, v?: Record<string, string | number>) => translate('he', k, v)
const trade = (patch: Partial<Trade> = {}): Trade => ({ id: 'a', symbol: 'A', company: null, direction: 'LONG', status: 'OPEN', entry_price: 100, quantity: 10, stop_loss: 0, take_profit: null, exit_price: null, fees: 1, opened_at: '2026-11-01', closed_at: null, setup: null, notes: null, created_at: '2026-11-01', investment_horizon: 'LONG_TERM', ...patch })
const quote = (symbol: string, price: number, at = now) => ({ symbol, price, at, change: null, changePct: null })
const render = (el: ReactElement) => renderToStaticMarkup(h(MemoryRouter, null, h(LangProvider, null, el)))
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const noop = () => {}

beforeEach(() => {
  store.value = { trades: [], capital: 10000, hasData: true, updateTrade: async () => {} }
})

describe('PortfolioHeader', () => {
  it('a failed refresh with still-valid prices keeps the retrieval time and says the refresh failed', () => {
    const view = buildPortfolioView({ trades: [trade()], capital: 10000, quotes: { A: quote('A', 110, now - 60_000) }, quotesFailed: true, now, system: null, demo: false })
    const out = text(render(h(PortfolioHeader, { view, onRefresh: noop })))
    expect(out).not.toContain(he('Prices could not be loaded'))
    expect(out).toContain(he('the last refresh failed'))
    expect(out).toContain(he('Prices: {source}, retrieved {time} (valid {min} min)', { source: 'FMP', time: '', min: 15 }).split('(')[0].split(',')[0])
  })
  it('gives a reason when the percent cannot be computed because net deposited capital is not positive', () => {
    const view = buildPortfolioView({ trades: [trade({ quantity: 1 })], capital: 0, quotes: { A: quote('A', 110) }, now, system: null, demo: false })
    expect(view.marketPnl.value).toBe(9)
    expect(view.pnlPctOfNetDeposited).toBeNull()
    const out = text(render(h(PortfolioHeader, { view, onRefresh: noop })))
    expect(out).toContain(he('No percent: net deposited capital is zero or negative'))
  })
})

describe('AllocationSplit', () => {
  it('does not claim the cash includes deposits when they could not be loaded', () => {
    const view = buildPortfolioView({ trades: [], capital: 10000, startingCapital: 10000, flowsAvailable: false, quotes: {}, now, system: null, demo: false })
    const out = text(render(h(AllocationSplit, { view })))
    expect(out).not.toContain(he('Outside the holdings split. Includes recorded deposits and withdrawals.'))
    expect(out).toContain(he('Outside the holdings split. Deposits and withdrawals could not be loaded, so they are not included.'))
  })
  it('keeps the deposits note when they were loaded', () => {
    const view = buildPortfolioView({ trades: [], capital: 10000, startingCapital: 10000, flowsAvailable: true, quotes: {}, now, system: null, demo: false })
    expect(text(render(h(AllocationSplit, { view })))).toContain(he('Outside the holdings split. Includes recorded deposits and withdrawals.'))
  })
})

describe('AttentionStrip', () => {
  it('uses the Hebrew singular for one holding without a horizon', () => {
    const view = buildPortfolioView({ trades: [trade({ symbol: 'BBB', investment_horizon: null })], capital: 10000, quotes: { BBB: quote('BBB', 100) }, now, system: null, demo: false })
    const out = text(render(h(AttentionStrip, { items: view.attention })))
    expect(out).toContain('החזקה אחת ללא טווח השקעה')
    expect(out).not.toContain('1 החזקות')
  })
})

describe('useHoldingQuotes first paint', () => {
  function Probe() {
    const q = useHoldingQuotes()
    return h('i', null, q.busy ? 'busy' : 'idle')
  }
  it('is loading before the first request has finished, so no "no price" flashes', () => {
    store.value = { ...store.value, trades: [trade(), trade({ id: 'b', symbol: 'B' })] }
    expect(render(h(Probe))).toContain('busy')
  })
  it('is idle with no open symbols to fetch', () => {
    expect(render(h(Probe))).toContain('idle')
  })
  it('the header shows loading, not "no price for", on the first paint', () => {
    const trades = [trade(), trade({ id: 'b', symbol: 'B' })]
    store.value = { ...store.value, trades }
    function Screen() {
      const q = useHoldingQuotes()
      const view = buildPortfolioView({ trades, capital: 10000, quotes: q.quotes, now: q.now, refreshing: q.busy, quotesFailed: q.failed, system: null, demo: false })
      return h(PortfolioHeader, { view, onRefresh: noop })
    }
    const out = text(render(h(Screen)))
    expect(out).toContain(he('Loading prices…'))
    expect(out).not.toContain(he('No price for {symbols}', { symbols: '' }).trim())
  })
})

describe('HoldingsList', () => {
  const prices = (quotes: Record<string, ReturnType<typeof quote>>) => ({ quotes, now, busy: false, failed: false, fetchedAt: now, refresh: async () => {} })
  it('a short row gives the short-sale reason, not "needs a valid price", and shows the symbol price', () => {
    const trades = [trade({ id: 's', symbol: 'AAA', direction: 'SHORT', quantity: 3, entry_price: 130 })]
    store.value = { ...store.value, trades }
    const html = render(h(HoldingsList, { prices: prices({ AAA: quote('AAA', 110) }) }))
    const shortRow = html.split('<tr').find(r => r.includes(he('SHORT')) && r.includes('hl-row'))!
    expect(shortRow).toBeTruthy()
    const out = text(shortRow)
    expect(out).not.toContain(he('Needs a valid price'))
    expect(out).not.toContain(he('No price'))
    expect(out).toContain(he('Not valued'))
    expect(out).toContain(he('Short sales are not valued on this screen'))
    expect(out).toContain('$110.00')
  })
  it('wraps each value cell in one element, so the mobile layout keeps the value with its arrow and sub-line', () => {
    store.value = { ...store.value, trades: [trade({ symbol: 'AAPL' })] }
    const html = render(h(HoldingsList, { prices: prices({ AAPL: quote('AAPL', 91) }) }))
    const cells = [...html.matchAll(/<td class="num[^"]*" data-label="[^"]*">([\s\S]*?)<\/td>/g)].map(m => m[1])
    expect(cells).toHaveLength(4)
    for (const c of cells) expect(c.startsWith('<span class="hl-val">') && c.endsWith('</span>')).toBe(true)
    const css = readFileSync(fileURLToPath(new URL('../../styles.css', import.meta.url)), 'utf8')
    expect(css).toMatch(/\.hl-table td>\.hl-val\{display:block/)
  })
})

describe('HoldingDetail', () => {
  it('labels per-lot weights "by cost" when the weights fall back to cost', () => {
    const trades = [trade({ id: 'a1', symbol: 'AAA' }), trade({ id: 'a2', symbol: 'AAA', opened_at: '2026-11-05' }), trade({ id: 'e', symbol: 'EXP' })]
    const quotes = { AAA: quote('AAA', 110), EXP: quote('EXP', 100, now - 30 * 60_000) }
    const groups = holdingsView(trades, portfolioSnapshot(trades, 10000, quotes, now), { quotes, now })
    const g = groups.find(x => x.symbol === 'AAA')!
    expect(g.weightBasis).toBe('cost')
    const out = text(render(h(HoldingDetail, { group: g })))
    expect(out.split(he('by cost')).length - 1).toBe(2)
  })
  it('calls an open short sale a short sale, not a purchase', () => {
    const trades = [trade({ id: 's1', symbol: 'AAA', direction: 'SHORT' }), trade({ id: 's2', symbol: 'AAA', direction: 'SHORT', opened_at: '2026-11-05' })]
    const groups = holdingsView(trades, portfolioSnapshot(trades, 10000, {}, now), { now })
    const out = text(render(h(HoldingDetail, { group: groups[0] })))
    expect(out).not.toContain(he('Purchase {n}', { n: 1 }))
    expect(out).not.toContain(he('Purchases ({n})', { n: 2 }))
    expect(out).toContain(he('Short sale {n}', { n: 1 }))
    expect(out).toContain(he('Short sales ({n})', { n: 2 }))
  })
})

describe('IBKR fallback prices', () => {
  const day = new Date(now - 86_400_000).toISOString().slice(0, 10)
  const ib = { symbol: 'DRUG', price: 2.5, kind: 'close' as const, day, time: null, delayed: false, dataAt: now - 86_400_000, source: 'daily_scan' as const }
  const ibQuote = { symbol: 'DRUG', price: 2.5, change: null, changePct: null, at: now, source: 'IBKR' as const, ibkr: ib }
  const dayHe = new Date(`${day}T12:00:00Z`).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', timeZone: 'UTC' })

  it('the holdings row shows the IBKR source and the close date instead of a retrieval time, with value and P&L', () => {
    const trades = [trade({ id: 'd', symbol: 'DRUG', entry_price: 2, quantity: 100 })]
    store.value = { ...store.value, trades }
    const prices = { quotes: { DRUG: ibQuote }, now, busy: false, failed: false, fetchedAt: now, refresh: async () => {} }
    const out = text(render(h(HoldingsList, { prices })))
    expect(out).toContain(`IBKR · ${he('close {date}', { date: dayHe })}`)
    expect(out).not.toContain(he('Retrieved {time}', { time: '' }).trim())
    expect(out).not.toContain(he('No quote for this symbol'))
    expect(out).toContain('250')
  })

  it('the source line names the symbols priced from IBKR and does not call them an FMP retrieval', () => {
    const trades = [trade({ id: 'd', symbol: 'DRUG', entry_price: 2, quantity: 100 })]
    const view = buildPortfolioView({ trades, capital: 10000, quotes: { DRUG: ibQuote }, now, system: null, demo: false })
    expect(view.quotes).toMatchObject({ state: 'fresh', fmpPriced: 0, fetchedAt: null })
    expect(view.quotes.ibkr).toEqual([ib])
    const out = text(render(h(PortfolioHeader, { view, onRefresh: noop })))
    expect(out).toContain(he('Prices from IBKR, not live: {list}', { list: '' }).trim())
    expect(out).toContain(he('close {date}', { date: dayHe }))
    expect(out).not.toContain(he('Prices: {source}', { source: 'FMP' }))
  })

  it('with FMP and IBKR prices both are named', () => {
    const trades = [trade({ id: 'd', symbol: 'DRUG', entry_price: 2, quantity: 100 }), trade({ id: 'a', symbol: 'A' })]
    const view = buildPortfolioView({ trades, capital: 10000, quotes: { DRUG: ibQuote, A: quote('A', 110) }, now, system: null, demo: false })
    expect(view.value.value).not.toBeNull()
    const out = text(render(h(PortfolioHeader, { view, onRefresh: noop })))
    expect(out).toContain(he('Prices: {source}, retrieved {time} (valid {min} min)', { source: 'FMP', time: '', min: 15 }).split('(')[0].split(',')[0])
    expect(out).toContain(he('Prices from IBKR, not live: {list}', { list: '' }).trim())
  })

  it('the failed and expired source lines still name the IBKR prices', () => {
    const trades = [trade({ id: 'd', symbol: 'DRUG', entry_price: 2, quantity: 100 }), trade({ id: 'a', symbol: 'A' })]
    const failed = buildPortfolioView({ trades, capital: 10000, quotes: { DRUG: ibQuote, A: { symbol: 'A', price: null, change: null, changePct: null, error: 'x' } }, quotesFailed: true, now, system: null, demo: false })
    expect(failed.quotes.state).toBe('failed')
    const out = text(render(h(PortfolioHeader, { view: failed, onRefresh: noop })))
    expect(out).toContain(he('Prices could not be loaded'))
    expect(out).toContain(he('Prices from IBKR, not live: {list}', { list: '' }).trim())
    const expired = buildPortfolioView({ trades, capital: 10000, quotes: { DRUG: ibQuote, A: quote('A', 110, now - 20 * 60_000) }, now, system: null, demo: false })
    expect(expired.quotes.state).toBe('expired')
    expect(text(render(h(PortfolioHeader, { view: expired, onRefresh: noop })))).toContain(he('Prices from IBKR, not live: {list}', { list: '' }).trim())
  })

  it('a stop alert on an IBKR price names the source and the close date', () => {
    const trades = [trade({ id: 'd', symbol: 'DRUG', entry_price: 3, quantity: 100, stop_loss: 2.6 })]
    const view = buildPortfolioView({ trades, capital: 10000, quotes: { DRUG: ibQuote }, now, system: null, demo: false })
    const item = view.attention.find(a => a.kind === 'stop-reached')!
    expect(item.ibkr).toEqual({ price: ib, now })
    const out = text(render(h(AttentionStrip, { items: view.attention })))
    expect(out).toContain(he('IBKR price, not live: {when}', { when: he('close {date}', { date: dayHe }) }))
  })

  it('a 402 with no IBKR price shows a plain sentence, not the raw code', () => {
    const trades = [trade({ id: 'd', symbol: 'DRUG' })]
    store.value = { ...store.value, trades }
    const prices = { quotes: { DRUG: { symbol: 'DRUG', price: null, change: null, changePct: null, at: now, error: 'HTTP 402' } }, now, busy: false, failed: false, fetchedAt: now, refresh: async () => {} }
    const html = render(h(HoldingsList, { prices }))
    const out = text(html)
    expect(out).toContain(he('Price not available on the current data plan; IBKR price after the evening scan'))
    expect(out).not.toContain('402')
    expect(html).toContain('title="HTTP 402"')
    // While the IBKR lookup runs the row says loading, not the error.
    expect(text(render(h(HoldingsList, { prices: { ...prices, fallbackPending: true } })))).toContain(he('Loading price…'))
  })
})

describe('UI cleanup 18.12: holdings by horizon, no research rail', () => {
  const prices = (quotes: Record<string, ReturnType<typeof quote>>) => ({ quotes, now, busy: false, failed: false, fetchedAt: now, refresh: async () => {} })
  const rows = (html: string) => html.split('<tr').filter(r => r.includes('hl-row'))
  const toggleBtn = (html: string, label: string) => html.split('<button').find(b => b.includes(`>${label}</button>`)) ?? ''
  it('classifies per symbol: a SHORT is always short term, mixed purchases stay without a horizon', () => {
    const b = horizonBuckets([
      trade({ id: 'l', symbol: 'LLL' }),
      trade({ id: 's', symbol: 'SSS', investment_horizon: 'SHORT_TERM' }),
      trade({ id: 'n', symbol: 'NNN', investment_horizon: null }),
      trade({ id: 'm1', symbol: 'MMM' }),
      trade({ id: 'm2', symbol: 'MMM', investment_horizon: 'SHORT_TERM' }),
      trade({ id: 'x', symbol: 'XXX', direction: 'SHORT', investment_horizon: 'LONG_TERM' }),
      trade({ id: 'c', symbol: 'CCC', status: 'CLOSED' }),
    ])
    expect(b.LONG_TERM.map(t => t.id)).toEqual(['l'])
    expect(b.SHORT_TERM.map(t => t.id).sort()).toEqual(['s', 'x'])
    expect(b.unclassified.map(t => t.id).sort()).toEqual(['m1', 'm2', 'n'])
  })
  it('shows one group at a time behind a toggle; the default is the first group with holdings', () => {
    store.value = { ...store.value, trades: [trade({ id: 's', symbol: 'SSS', investment_horizon: 'SHORT_TERM' }), trade({ id: 'n', symbol: 'NNN', investment_horizon: null })] }
    const html = render(h(HoldingsList, { prices: prices({ SSS: quote('SSS', 100), NNN: quote('NNN', 100) }) }))
    expect(html).toContain('holdings-horizon')
    expect(rows(html).map(r => r.includes('SSS'))).toEqual([true])
    expect(toggleBtn(html, he('Short term'))).toContain('aria-pressed="true"')
  })
  it('an empty group keeps its toggle, disabled', () => {
    store.value = { ...store.value, trades: [trade({ symbol: 'LLL' })] }
    const html = render(h(HoldingsList, { prices: prices({ LLL: quote('LLL', 100) }) }))
    expect(toggleBtn(html, he('Long term'))).not.toContain('disabled')
    expect(toggleBtn(html, he('Short term'))).toContain('disabled')
    expect(toggleBtn(html, he('Unclassified'))).toContain('disabled')
  })
  it('weights are computed within the group and labelled so', () => {
    store.value = { ...store.value, trades: [trade({ id: 'a', symbol: 'AAA' }), trade({ id: 'b', symbol: 'BBB' }), trade({ id: 's', symbol: 'SSS', investment_horizon: 'SHORT_TERM', quantity: 1000 })] }
    const html = render(h(HoldingsList, { prices: prices({ AAA: quote('AAA', 100), BBB: quote('BBB', 100), SSS: quote('SSS', 100) }) }))
    expect(text(html)).toContain(he('Weight within long term'))
    expect(rows(html).every(r => text(r).includes('50.0%'))).toBe(true)
  })
  it('the mixed-horizon note shows in the no-horizon group', () => {
    store.value = { ...store.value, trades: [trade({ id: 'm1', symbol: 'MMM' }), trade({ id: 'm2', symbol: 'MMM', investment_horizon: 'SHORT_TERM' })] }
    const html = render(h(HoldingsList, { prices: prices({ MMM: quote('MMM', 100) }) }))
    expect(text(html)).toContain(he('Mixed horizons: set one per purchase in the details'))
  })
  it('has no "show in side panel" button', () => {
    store.value = { ...store.value, trades: [trade({ symbol: 'LLL' })] }
    const html = render(h(HoldingsList, { prices: prices({ LLL: quote('LLL', 100) }) }))
    expect(html).not.toContain('holding-research')
    expect(text(html)).not.toContain(he('Show in side panel'))
  })
  it('the portfolio screen no longer has company research or a watchlist', () => {
    const src = readFileSync(fileURLToPath(new URL('../../pages/Overview.tsx', import.meta.url)), 'utf8')
    expect(src).not.toMatch(/PortfolioResearch|Company Research|Watchlist|watchlist/)
    expect(() => readFileSync(fileURLToPath(new URL('./PortfolioResearch.tsx', import.meta.url)), 'utf8')).toThrow()
  })
})
