import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The /today page wired to the app (qa on #130): the store, today's plan, the trade stats and the risk numbers are
// stood in for, so every branch of the page's wiring is rendered, not just the components on their own.
const WALL = Date.parse('2026-12-16T20:00:00Z') // Wednesday in New York
const s = vi.hoisted(() => ({
  store: { hasData: false, status: 'ready', trades: [] as unknown[], settings: {} as Record<string, number>, usage: {} as Record<string, number> },
  view: null as null | { rows: unknown[]; sections: unknown[] },
  tradesToday: 0,
  stats: { net: 0, closed: 0, winRate: 0 },
  cap: 1000,
}))
vi.mock('../lib/store', () => ({ useStore: () => s.store }))
vi.mock('../lib/calc', async orig => ({ ...(await orig<object>()), tradeStats: () => s.stats, openRiskCap: () => s.cap, openRiskOver: () => false }))
vi.mock('../components/TodayPlanTable', () => ({ useTodayPlan: () => ({ view: s.view, wall: WALL, tradesToday: s.tradesToday }) }))
vi.mock('../components/PositionsTable', () => ({ openBlockReason: () => null }))
vi.mock('../components/SystemStatus', () => ({
  default: () => null, StatusHeadline: () => null,
  useSystemBeat: () => ({ beat: null, now: WALL, loaded: false, checkFailed: false, lastCheck: null }),
}))
vi.mock('../lib/sentAlerts', async orig => ({ ...(await orig<object>()), loadSentAlerts: () => new Promise(() => {}) }))

const { LangProvider } = await import('../lib/i18n')
const { default: Today } = await import('./Today')
const render = () => renderToStaticMarkup(h(MemoryRouter, null, h(LangProvider, null, h(Today))))
/** The value of the KPI tile whose label is `label`. */
const tile = (out: string, label: string) => {
  const items = out.split('<li class="dash-kpi">').slice(1).map(x => x.slice(0, x.indexOf('</li>')))
  return items.find(x => x.includes(`dash-kpi-label">${label}<`)) ?? ''
}
const val = (t: string) => (t.match(/class="dash-kpi-val[^"]*">([^<]*)</) ?? [])[1] ?? ''
const trade = (over: object) => ({ id: Math.random().toString(36), symbol: 'X', company: null, direction: 'LONG', status: 'CLOSED', entry_price: 10, stop_loss: 9,
  take_profit: 12, quantity: 10, exit_price: 11, fees: 0, opened_at: '2026-12-15T15:00:00Z', closed_at: '2026-12-15T18:00:00Z', setup: null, notes: null, created_at: '2026-12-15T15:00:00Z', ...over })

beforeEach(() => {
  s.store = { hasData: false, status: 'ready', trades: [trade({}), trade({ opened_at: '2026-12-16T15:00:00Z', closed_at: '2026-12-16T18:00:00Z', exit_price: 9 })],
    settings: { max_open_positions: 4, daily_loss_limit_pct: 2, weekly_loss_limit_pct: 5 },
    usage: { openRisk: 250, openCount: 1, dailyLoss: 0, dailyLimit: 200, weeklyLoss: 0, weeklyLimit: 500 } }
  s.view = { rows: [{}, {}, {}], sections: [] }
  s.tradesToday = 1
  s.stats = { net: 312.5, closed: 4, winRate: 0.75 }
  s.cap = 1000
})

describe('/today, wired to the app', () => {
  it('before the account loads: every account number reads "Not loaded", even with trades in memory', () => {
    const out = render()
    for (const label of ['Trades opened today', 'Net P&amp;L', 'Win rate']) expect(val(tile(out, label))).toBe('Not loaded')
    expect(out).not.toContain('312.50')
    expect(out).not.toContain('dash-spark')
    expect(out).not.toContain('dash-bars')
    expect(out).not.toContain('dash-progress')
    expect(out).not.toContain('dash-ring-arc')
  })
  it('once the account loads: the numbers, the series, the focus against the lesson limit and the risk ring', () => {
    s.store.hasData = true
    const out = render()
    expect(val(tile(out, 'Trades opened today'))).toContain('1')
    expect(val(tile(out, 'Net P&amp;L'))).toContain('+$312.50')
    expect(val(tile(out, 'Win rate'))).toBe('75%')
    expect(tile(out, 'Net P&amp;L')).toContain('dash-spark')
    expect(tile(out, 'Trades opened today')).toContain('dash-bars')
    expect(out).toContain('<b dir="ltr">1 / 2</b>') // DAILY_TRADE_LIMIT
    expect(out).toContain('dash-ring-arc')
    expect(out).toMatch(/dash-ring[\s\S]*?<b dir="ltr">25%<\/b>/)
  })
  it('no closed trades: no win rate, not a made-up 0%', () => {
    s.store.hasData = true
    s.stats = { net: 0, closed: 0, winRate: 0 }
    expect(val(tile(render(), 'Win rate'))).toBe('Not loaded')
  })
  it('the plans tile: the number of rows, and "Not loaded" (not 0) while the plan has not loaded', () => {
    expect(val(tile(render(), 'Plans today'))).toContain('3')
    s.view = null
    expect(val(tile(render(), 'Plans today'))).toBe('Not loaded')
  })
})
