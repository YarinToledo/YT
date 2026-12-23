import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { openRiskCap, openRiskOver } from '../lib/calc'
import type { AlertsRead, SentAlert } from '../lib/sentAlerts'

// The account store and the plan hook are stubbed: the server render runs no effects, so the page gets its data here.
const usage0 = { openCount: 1, openRisk: 50, riskPerTrade: 100, tradingCapital: 10_000, dailyLoss: 0, dailyLimit: 300, weeklyLoss: 0, weeklyLimit: 700, noCapital: false, dailyLocked: false, weeklyLocked: false, positionsFull: false }
const store = {
  trades: [] as unknown[], prefs: {} as Record<string, unknown>, setPref: () => {},
  settings: { max_open_positions: 2, daily_loss_limit_pct: 3, weekly_loss_limit_pct: 6, min_reward_risk: 1.5 },
  usage: { ...usage0 }, loaded: true,
}
vi.mock('../lib/store', () => ({ useStore: () => store }))
vi.mock('../lib/loadState', async (orig) => ({ ...(await orig<typeof import('../lib/loadState')>()), canShowAccountData: (s: typeof store) => s.loaded }))

const plan = (i: number) => ({ key: `k${i}`, symbol: `SYM${i}`, side: 'long', status: 'waiting', order: { entry: 10 + i }, stop: 9, target: 12 })
const hook = { view: { day: '2026-12-02', sections: [] } as unknown, wall: Date.parse('2026-12-02T15:00:00Z'), today: '2026-12-02', tradesToday: 1 }
let plans = [0, 1, 2, 3, 4, 5, 6, 7].map(plan)
vi.mock('../lib/mini', async (orig) => ({ ...(await orig<typeof import('../lib/mini')>()), miniPlans: () => plans }))
vi.mock('../components/TodayPlanTable', async (orig) => ({ ...(await orig<typeof import('../components/TodayPlanTable')>()), useTodayPlan: () => hook }))

const { default: Today, AlertsCard, alertsReloadNeeded } = await import('./Today')
const { default: RiskPanel } = await import('../components/RiskPanel')

const wrap = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(LangProvider, null, el)))
const card = (h: string, id: string) => { const a = h.indexOf(`id="${id}"`); const b = h.indexOf('</section>', a); return h.slice(a, b) }

beforeEach(() => {
  store.loaded = true
  store.usage = { ...usage0 }
  plans = [0, 1, 2, 3, 4, 5, 6, 7].map(plan)
})

describe('open risk above its cap (risk per trade × max positions)', () => {
  it('openRiskCap / openRiskOver', () => {
    expect(openRiskCap(store.usage, store.settings)).toBe(200)
    expect(openRiskOver({ ...usage0, openRisk: 200 }, store.settings)).toBe(false)
    expect(openRiskOver({ ...usage0, openRisk: 200.004 }, store.settings)).toBe(false)
    expect(openRiskOver({ ...usage0, openRisk: 200.01 }, store.settings)).toBe(true)
    // no cap to measure against (no capital): the no-capital lock speaks instead
    expect(openRiskOver({ ...usage0, openRisk: 5, riskPerTrade: 0 }, store.settings)).toBe(false)
  })

  const WARN = 'Open risk is above the limit: {risk} of {limit}'
  it('RiskPanel and the Today risk card both show the warning, and only when over', () => {
    store.usage = { ...usage0, openRisk: 215 }
    for (const h of [wrap(createElement(RiskPanel)), card(wrap(createElement(Today)), 'today-risk')]) {
      expect(h).toContain('role="alert"')
      expect(h).toContain('Open risk is above the limit: $215.00 of $200.00')
    }
    store.usage = { ...usage0, openRisk: 200 }
    for (const h of [wrap(createElement(RiskPanel)), card(wrap(createElement(Today)), 'today-risk')]) expect(h).not.toContain('above the limit')
    expect(translate('he', WARN, { risk: '$215.00', limit: '$200.00' })).toBe('הסיכון הפתוח מעל התקרה: $215.00 מתוך $200.00')
  })
})

describe('/today wiring', () => {
  it('trades opened today only when the account data loaded', () => {
    expect(card(wrap(createElement(Today)), 'today-plan')).toContain('Trades opened today: <b dir="ltr">1 / 2</b>')
    store.loaded = false
    expect(card(wrap(createElement(Today)), 'today-plan')).not.toContain('Trades opened today')
  })

  it('the lock message in the risk card', () => {
    store.usage = { ...usage0, dailyLocked: true }
    expect(card(wrap(createElement(Today)), 'today-risk')).toContain('Daily loss limit reached: the app blocks opening positions')
  })

  it('the status card shows the headline (demo text in tests)', () => {
    expect(card(wrap(createElement(Today)), 'today-status')).toContain('Demo · sample data in this browser, no service or broker connection')
  })

  it('the plan card renders 5 rows and "N more rows"', () => {
    const h = card(wrap(createElement(Today)), 'today-plan')
    expect((h.match(/<span class="dash-check" aria-hidden="true">/g) ?? []).length).toBe(5)
    expect(h).toContain('3 more rows in the full plan')
    plans = plans.slice(0, 6)
    expect(card(wrap(createElement(Today)), 'today-plan')).toContain('1 more row in the full plan')
    plans = plans.slice(0, 5)
    expect(card(wrap(createElement(Today)), 'today-plan')).not.toContain('more row')
  })

  it("alerts: today is the New York trading day, not the local (Israel) day", () => {
    // 3 Dec 01:00 UTC = 3 Dec 03:00 Israel = 2 Dec 20:00 New York
    const now = Date.parse('2026-12-03T01:00:00Z')
    const a = (day: string, sentAt: string): SentAlert => ({ key: day, event: 'triggered', day, sentAt, kind: 'triggered', symbol: day === '2026-12-02' ? 'NYDAY' : 'LOCALDAY', strategy: null, side: null, value: null })
    const read: AlertsRead = { state: 'ok', total: 2, watchdog: null, days: [
      { day: '2026-12-03', alerts: [a('2026-12-03', '2026-12-03T00:59:00Z')], messages: 0 },
      { day: '2026-12-02', alerts: [a('2026-12-02', '2026-12-02T15:00:00Z')], messages: 0 },
    ] }
    const h = wrap(createElement(AlertsCard, { read, now }))
    expect(h).toContain('NYDAY')
    expect(h).not.toContain('LOCALDAY')
  })

  it('alerts load once on the first load, then again only on a plan refresh', () => {
    const v1 = {}, v2 = {}
    expect(alertsReloadNeeded(null, null)).toBe(false)
    expect(alertsReloadNeeded(null, v1)).toBe(false) // the first plan view: the mount load already ran
    expect(alertsReloadNeeded(v1, v1)).toBe(false)
    expect(alertsReloadNeeded(v1, v2)).toBe(true) // a refresh
  })
})
