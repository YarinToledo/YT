import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { navSection, WORKSPACE_LINKS } from '../lib/navSection'
import { todayAlerts, type AlertsRead, type SentAlert } from '../lib/sentAlerts'
import { systemStatus, type SystemBeat } from '../lib/systemStatus'
import { StatusHeadline } from '../components/SystemStatus'
import { TODAY_KEYS } from '../lib/today-he'

const store = {
  trades: [], settings: { max_open_positions: 4, daily_loss_limit_pct: 2, weekly_loss_limit_pct: 5, min_reward_risk: 1.5 },
  usage: { openCount: 0, openRisk: 0, riskPerTrade: 100, dailyLoss: 0, dailyLimit: 300, weeklyLoss: 0, weeklyLimit: 700, noCapital: false, dailyLocked: false, weeklyLocked: false, positionsFull: false },
  loaded: false, loadError: null as string | null, prefs: {} as Record<string, unknown>, setPref: () => {},
}
vi.mock('../lib/store', () => ({ useStore: () => store }))
vi.mock('../lib/loadState', async (orig) => ({ ...(await orig<typeof import('../lib/loadState')>()), canShowAccountData: (s: typeof store) => s.loaded }))

const src = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8')
const wrap = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(LangProvider, null, el)))

describe('/today: route and navigation', () => {
  it('is the first link under Trading, and the Trading section owns it', () => {
    expect(WORKSPACE_LINKS['/plan'][0]).toEqual({ to: '/today', label: 'Today' })
    expect(navSection('/today')).toBe('/plan')
  })
  it('has a route and a page title', () => {
    expect(src('../App.tsx')).toMatch(/<Route path="today" element={<Lazy><Today \/><\/Lazy>} \/>/)
    expect(src('../components/Layout.tsx')).toContain("{ path: '/today', title: 'Today', ico: 'plan' }")
  })
})

describe('/today: page', () => {
  it('shows the four cards in the reference order: plan, risk, system, alerts', async () => {
    const { default: Today } = await import('./Today')
    const h = wrap(createElement(Today))
    const ids = ['today-plan', 'today-risk', 'today-status', 'today-alerts'].map(id => h.indexOf(`id="${id}"`))
    expect(ids.every(i => i > 0)).toBe(true)
    expect([...ids].sort((a, b) => a - b)).toEqual(ids)
    // each card links to its full screen
    for (const to of ['/plan', '/risk', '/alerts']) expect(h).toContain(`href="${to}"`)
  })

  it('no bull and no drops: the stage holds the TTT lockup, as on the home page (Yarin, 17.12)', async () => {
    const { default: Today } = await import('./Today')
    const h = wrap(createElement(Today))
    const stage = h.slice(h.indexOf('class="dash-stage"'), h.indexOf('class="dash-quick"'))
    expect(stage).toContain('src="/ttt-v032-metallic.webp"')
    expect(stage).toContain('alt=""')
    expect(h).not.toMatch(/ttt-bull|ttt-blob|ttt-orb|dash-orbit|dash-plinth/)
    expect(src('./Today.tsx')).not.toContain('BullStage')
  })

  it('the focus of the day waits for the account: "Not loaded", never a 0 / 2 bar', async () => {
    const { default: Today } = await import('./Today')
    const h = wrap(createElement(Today))
    const hero = h.slice(h.indexOf('class="dash-hero"'), h.indexOf('class="dash-kpis"'))
    expect(hero).toContain('Not loaded')
    expect(hero).not.toContain('dash-progress')
  })

  it('risk numbers that did not load read "Not checked", never $0', async () => {
    const { default: Today } = await import('./Today')
    const h = wrap(createElement(Today))
    const risk = h.slice(h.indexOf('id="today-risk"'), h.indexOf('id="today-status"'))
    expect(risk).toContain('Not checked')
    expect(risk).not.toContain('$')
  })
})

describe('/today: status headline', () => {
  const NOW = Date.parse('2026-12-02T15:00:00Z')
  const beat = (over: Partial<SystemBeat>): SystemBeat => ({
    v: 2, at: new Date(NOW - 5 * 60_000).toISOString(), workerAt: null, connected: true, phase: 'open', lagS: 900, delayed: true,
    focus: {}, budget: null, jobs: {}, errors: [], asOf: '09:44', stale: false, blocked: null, conn: null, connSince: null, ...over,
  })
  const head = (b: SystemBeat | null) => wrap(createElement(StatusHeadline, { model: systemStatus({ beat: b, loaded: true, now: NOW, demo: false }) }))

  it('a problem: the summary line and, right under it, what to do', () => {
    const h = head(beat({ conn: 'other_ip', connected: false, blocked: true }))
    expect(h).toContain('TWS: The IBKR account is open on another connection')
    expect(h).toContain('class="sys-todo"')
    expect(h).toContain('hotspot or a VPN')
  })
  it('without conn (before worker #95) only the age of the last report', () => {
    const h = head(beat({}))
    expect(h).toContain('System OK · last report 16:55')
    expect(h).not.toContain('sys-todo')
    expect(head(beat({ at: new Date(NOW - 40 * 60_000).toISOString() }))).toContain('No report since 16:20 (40 min ago)')
  })
})

describe('/today: alerts', () => {
  const a = (day: string, sentAt: string, kind: SentAlert['kind'] = 'triggered'): SentAlert =>
    ({ key: `${day}|${sentAt}`, event: kind, day, sentAt, kind, symbol: 'NVDA', strategy: null, side: null, value: null })
  const read = (alerts: SentAlert[]): AlertsRead => ({
    state: 'ok', total: alerts.length, watchdog: null,
    days: [...new Set(alerts.map(x => x.day))].map(day => ({ day, alerts: alerts.filter(x => x.day === day), messages: 0 })),
  })
  it("today's alerts only (New York day), newest first, at most 3, with the full count", () => {
    const r = read([a('2026-12-02', '2026-12-02T16:00:00Z'), a('2026-12-02', '2026-12-02T15:30:00Z'), a('2026-12-02', '2026-12-02T15:00:00Z'),
      a('2026-12-02', '2026-12-02T14:00:00Z'), a('2026-12-01', '2026-12-01T15:00:00Z')])
    const t = todayAlerts(r, '2026-12-02')!
    expect(t.count).toBe(4)
    expect(t.latest.map(x => x.sentAt)).toEqual(['2026-12-02T16:00:00Z', '2026-12-02T15:30:00Z', '2026-12-02T15:00:00Z'])
    expect(todayAlerts(r, '2026-12-03')!.count).toBe(0)
    expect(todayAlerts({ state: 'demo' }, '2026-12-02')).toBeNull()
  })
})

describe('/today: Hebrew', () => {
  it('every new key has Hebrew', () => {
    for (const k of TODAY_KEYS) expect(translate('he', k), k).not.toBe(k)
    expect(translate('he', 'Today')).toBe('היום')
  })
})

describe('/today: plan rows', () => {
  it('the Today card caps the plan at 5 rows and says how many more; /mini keeps all', () => {
    expect(src('./Today.tsx')).toContain('<PlanTasks view={view} max={5} />')
    // the trades tile counts this week's trades per session day, only from loaded account data
    expect(src('./Today.tsx')).toContain('weekTrades={account ? weekBars(store.trades, wall).map(b => b.n) : null}')
    expect(src('./Mini.tsx')).toContain('<PlanTable view={view} />')
    expect(translate('he', '{n} more rows in the full plan', { n: 7 })).toBe('עוד 7 שורות בתוכנית המלאה')
  })
})
