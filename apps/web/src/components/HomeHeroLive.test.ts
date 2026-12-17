import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The hero's container (qa on #127): what it reads from the store, the plan, the prices and the status, with each of
// them stood in for, so every branch of the wiring is rendered.
const s = vi.hoisted(() => ({
  demo: false,
  store: { hasData: false, status: 'ready', trades: [] as unknown[] },
  view: null as null | { day: string; rows: unknown[]; tradesToday: number },
  watch: { demo: false, quotes: {} as Record<string, { at?: number; price: number | null; changePct: number | null }>, now: 0 },
  stats: { net: 0, closed: 0, winRate: 0 },
}))
vi.mock('../lib/data', async orig => ({ ...(await orig<object>()), get isDemo() { return s.demo }, unconfiguredDeploy: false }))
vi.mock('../lib/store', () => ({ useStore: () => s.store }))
vi.mock('../lib/calc', async orig => ({ ...(await orig<object>()), tradeStats: () => s.stats }))
vi.mock('./TodayPlanTable', () => ({ useTodayPlan: () => ({ view: s.view }) }))
vi.mock('../pages/MarketWatch', () => ({ useWatchQuotes: () => s.watch }))
vi.mock('./SystemStatus', () => ({ useSystemBeat: () => ({ beat: null, now: Date.parse('2026-12-17T15:00:00Z'), loaded: false, checkFailed: false, lastCheck: null }) }))

const { LangProvider } = await import('../lib/i18n')
const { default: HomeHero } = await import('./living/HomeHero')
const render = () => renderToStaticMarkup(h(MemoryRouter, null, h(LangProvider, null, h(HomeHero))))
const cell = (out: string, label: string) => { const i = out.indexOf(`<dt>${label}</dt><dd`); return i < 0 ? '' : out.slice(i, out.indexOf('</dd>', i)) }
const AT = Date.parse('2026-12-17T16:05:00Z')

beforeEach(() => {
  s.demo = false
  s.store = { hasData: false, status: 'ready', trades: [] }
  s.view = { day: '2026-12-17', rows: [{}, {}, {}], tradesToday: 1 }
  s.watch = { demo: false, now: AT, quotes: { SPY: { at: AT, price: 612.4, changePct: 0.84 }, QQQ: { at: AT, price: null, changePct: 2 } } }
  s.stats = { net: 312.5, closed: 4, winRate: 0.75 }
})

describe('the home hero, wired to the app', () => {
  it('before the account loads: no results, even with trades in memory', () => {
    const out = render()
    expect(cell(out, 'Net P&amp;L, closed trades')).toContain('Not loaded')
    expect(cell(out, 'Win rate')).toContain('Not loaded')
    expect(out).not.toContain('+$312.50')
  })
  it('once the account loads: the net P&L and the win rate', () => {
    s.store.hasData = true
    const out = render()
    expect(cell(out, 'Net P&amp;L, closed trades')).toContain('+$312.50')
    expect(cell(out, 'Win rate')).toContain('75%')
  })
  it('no closed trades: no win rate, not a made-up 0%', () => {
    s.store.hasData = true
    s.stats = { net: 0, closed: 0, winRate: 0 }
    expect(cell(render(), 'Win rate')).toContain('Not loaded')
  })
  it('prices: each index in its place, a symbol with no quote says so, and a change is shown only with a price', () => {
    const out = render()
    expect(out).toContain('612.40')
    expect(out).toContain('+0.84%')
    expect(out.split('No price').length - 1).toBe(2) // QQQ (no price) and IWM (no quote)
    expect(out).not.toContain('+2.00%')
    expect(out).toMatch(/Prices · \d/)
  })
  it('demo: one line that there are no prices, not a row per index', () => {
    s.demo = true
    s.watch = { demo: true, now: AT, quotes: {} }
    const out = render()
    expect(out).toContain('No live prices in demo mode')
    expect(out).not.toContain('No price<')
    expect(out).not.toContain('<b dir="ltr">SPY</b>')
    expect(out).toContain('Demo')
  })
  it('the plan: its rows as the headline and the count; while it loads, a dash and not 0', () => {
    expect(render()).toMatch(/<em class="ttt-accent">3<\/em> opportunities\./)
    expect(cell(render(), 'Plans today')).toContain('>3')
    s.view = null
    const loading = render()
    expect(loading).toContain('Loading the plan…')
    expect(cell(loading, 'Plans today')).toContain('>—')
    expect(cell(loading, 'Trades opened today')).toContain('>—')
  })
})
