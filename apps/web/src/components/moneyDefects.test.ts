/** Rendered-markup regressions for the money defects in docs/ux-review.md §4 (items 1, 3 and 6), in Hebrew. */
import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CashFlow, Trade } from '../lib/types'

const store = vi.hoisted(() => {
  ;(globalThis as Record<string, unknown>).localStorage = { getItem: () => 'he', setItem: () => {}, removeItem: () => {} }
  return { value: {} as Record<string, unknown> }
})
vi.mock('../lib/store', () => ({ useStore: () => store.value }))
vi.mock('../lib/data', async orig => ({ ...(await orig<Record<string, unknown>>()), isDemo: false }))

const { LangProvider, translate } = await import('../lib/i18n')
const { DEFAULT_SETTINGS } = await import('../lib/types')
const { riskUsage } = await import('../lib/calc')
const { buildPortfolioView } = await import('../lib/portfolioView')
const { default: EquityChart, EQUITY_CHART_KEYS } = await import('./EquityChart')
const { default: CashFlowsCard, CASH_KEYS } = await import('./CashFlowsCard')
const { default: MissingExitNote, MISSING_EXIT_KEYS } = await import('./MissingExitNote')
const { default: PortfolioHeader } = await import('./portfolio/PortfolioHeader')
const { default: RiskPanel } = await import('./RiskPanel')
const { money, signedMoney } = await import('../lib/format')

const he = (k: string, v?: Record<string, string | number>) => translate('he', k, v)
const render = (el: ReactElement) => renderToStaticMarkup(h(MemoryRouter, null, h(LangProvider, null, el)))
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toLocaleDateString('en-CA') }
const trade = (patch: Partial<Trade> = {}): Trade => ({
  id: 'a', symbol: 'AAA', company: null, direction: 'LONG', status: 'CLOSED', entry_price: 10, stop_loss: 9, take_profit: null, quantity: 10, exit_price: 15, fees: 0,
  opened_at: `${day(-60)}T15:00:00Z`, closed_at: `${day(-59)}T15:00:00Z`, setup: null, notes: null, created_at: `${day(-60)}T15:00:00Z`, ...patch,
})
const settings = { ...DEFAULT_SETTINGS, starting_capital: 1000 }

beforeEach(() => { store.value = {} })

describe('EquityChart (§4.1)', () => {
  it('a deposit inside the window is not shown as a gain', () => {
    const flows: CashFlow[] = [{ id: 'd', flow_date: day(-5), amount: 5000, note: null }]
    store.value = { settings, trades: [trade()], cashFlows: flows }
    const out = text(render(h(EquityChart, { days: 30 })))
    expect(out).toContain(he(EQUITY_CHART_KEYS.title))
    expect(out).toContain(he(EQUITY_CHART_KEYS.sub, { n: 30, v: signedMoney(0) })) // the trade closed before the window; the deposit is not a change
    expect(out).not.toContain(signedMoney(5000))
    expect(out).toContain(he(EQUITY_CHART_KEYS.capital, { d: money(6000), e: money(6050) }))
    expect(out).toContain(he(EQUITY_CHART_KEYS.flowsNote))
  })
  it('says how many closed trades without an exit price are left out', () => {
    store.value = { settings, trades: [trade(), trade({ id: 'x', exit_price: null })], cashFlows: [] }
    expect(text(render(h(EquityChart, { days: 30 })))).toContain(he(EQUITY_CHART_KEYS.missing, { n: 1 }))
  })
  it('every chart text has Hebrew', () => {
    for (const k of Object.values(EQUITY_CHART_KEYS)) if (k !== '{n}D') expect(he(k)).not.toBe(k)
  })
})

describe('CashFlowsCard (§4.3)', () => {
  const base = (trades: Trade[], capital: number) => ({
    hasData: true, cashFlows: [], flowsAvailable: true, addCashFlow: async () => {}, deleteCashFlow: async () => {}, settings, capital, trades,
    usage: riskUsage(settings, trades, new Date()),
  })
  it('warns when the available cash is already below zero', () => {
    const open = trade({ status: 'OPEN', exit_price: null, closed_at: null, entry_price: 100, quantity: 20 }) // 2,000 in a holding, capital 1,000
    store.value = base([open], 1000)
    const out = text(render(h(CashFlowsCard)))
    expect(out).toContain(he(CASH_KEYS.negative, { v: money(-1000) }))
  })
  it('shows no warning with positive cash', () => {
    store.value = base([trade()], 1000)
    expect(text(render(h(CashFlowsCard)))).not.toContain(he(CASH_KEYS.negative, { v: '' }).split('(')[0])
  })
  it('every cash text has Hebrew', () => {
    expect(he(CASH_KEYS.assumes)).not.toBe(CASH_KEYS.assumes)
    for (const k of Object.values(CASH_KEYS)) expect(he(k)).not.toBe(k)
  })
})

describe('closed trades without an exit price (§4.6)', () => {
  const noExit = trade({ id: 'x', symbol: 'BBB', exit_price: null })
  it('MissingExitNote counts them and offers to open each one to add the exit', () => {
    store.value = { updateTrade: async () => {} }
    const out = text(render(h(MissingExitNote, { trades: [noExit] })))
    expect(out).toContain(he(MISSING_EXIT_KEYS.one))
    expect(out).toContain('חסר מחיר יציאה')
    expect(out).toContain(he(MISSING_EXIT_KEYS.fix, { s: '⁦BBB⁩' }))
    expect(text(render(h(MissingExitNote, { trades: [noExit, { ...noExit, id: 'y' }] })))).toContain(he(MISSING_EXIT_KEYS.many, { n: 2 }))
    expect(render(h(MissingExitNote, { trades: [] }))).toBe('')
  })
  it('the portfolio header shows them next to the realized total, which leaves them out', () => {
    store.value = { trades: [], capital: 1000, hasData: true, updateTrade: async () => {} }
    const view = buildPortfolioView({ trades: [trade(), noExit], capital: 1000, quotes: {}, now: Date.now(), system: null, demo: false })
    expect(view.realized).toBe(50)
    const out = text(render(h(PortfolioHeader, { view, onRefresh: () => {} })))
    expect(out).toContain(he(MISSING_EXIT_KEYS.one))
  })
  it('the edit dialog renders outside the note\'s live region (review: dialog nested in role=status)', () => {
    const src = readFileSync(fileURLToPath(new URL('./MissingExitNote.tsx', import.meta.url)), 'utf8')
    const region = src.slice(src.indexOf('role="status"'), src.lastIndexOf('{dialog}'))
    expect(region).toMatch(/<\/div>\s*<\/div>\s*$/) // the status div is closed before {dialog}
    expect(src).toMatch(/if \(trades\.length === 0\) return <>\{dialog\}<\/>/)
  })
  it('the portfolio header says the value and cash assume break-even for them (review F3)', () => {
    store.value = { trades: [], capital: 1000, hasData: true, updateTrade: async () => {} }
    const view = buildPortfolioView({ trades: [trade(), noExit], capital: 1000, quotes: {}, now: Date.now(), system: null, demo: false })
    expect(text(render(h(PortfolioHeader, { view, onRefresh: () => {} })))).toContain(he(MISSING_EXIT_KEYS.cash))
  })
  it('the withdrawal form says the available cash assumes break-even for them (review F3)', () => {
    const trades = [trade(), noExit]
    store.value = { hasData: true, cashFlows: [], flowsAvailable: true, addCashFlow: async () => {}, deleteCashFlow: async () => {}, settings, capital: 1000, trades, usage: riskUsage(settings, trades, new Date()) }
    expect(text(render(h(CashFlowsCard)))).toContain(he(CASH_KEYS.assumes, { n: 1 }))
  })
  it('the risk panel never shows a confident $0 loss for a trade closed today without an exit (review F2)', () => {
    const today = trade({ id: 'c', symbol: 'CCC', entry_price: 200, quantity: 5, exit_price: null, opened_at: new Date().toISOString(), closed_at: new Date().toISOString() })
    const trades = [today]
    store.value = { settings, trades, usage: riskUsage(settings, trades, new Date()), updateTrade: async () => {} }
    const out = text(render(h(RiskPanel)))
    expect(out.split(he('not including {n} without an exit price', { n: 1 })).length - 1).toBe(2) // daily and weekly rows
    expect(out).toContain(he(MISSING_EXIT_KEYS.one))
    expect(out).toContain(he(MISSING_EXIT_KEYS.equity))
    expect(out).toContain(he(MISSING_EXIT_KEYS.fix, { s: '⁦CCC⁩' }))
    store.value = { settings, trades: [trade()], usage: riskUsage(settings, [trade()], new Date()), updateTrade: async () => {} }
    expect(text(render(h(RiskPanel)))).not.toContain(he('not including {n} without an exit price', { n: 1 }))
  })
  it('the analytics page shows the note above its statistics', () => {
    const src = readFileSync(fileURLToPath(new URL('../pages/Analytics.tsx', import.meta.url)), 'utf8')
    expect(src).toMatch(/<MissingExitNote trades=\{missingExitTrades\(trades\)\} \/>/)
  })
  it('every note text has Hebrew', () => {
    for (const k of Object.values(MISSING_EXIT_KEYS)) expect(he(k)).not.toBe(k)
  })
})
