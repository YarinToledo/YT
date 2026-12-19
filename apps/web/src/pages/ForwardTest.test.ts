import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { navSection, WORKSPACE_LINKS } from '../lib/navSection'
import { FT_KEYS } from '../lib/forwardtest-he'
import { forwardFromDay, loadForwardPlans, type FtRead } from '../lib/forwardTestData'
import type { Db } from '../lib/sessionData'
import type { Plan } from '../lib/planTypes'

const store = {
  trades: [], prefs: { riskUnit: 'usd', riskUsd: '100' } as Record<string, unknown>, setPref: () => {},
  settings: { risk_per_trade_pct: 1 }, usage: { tradingCapital: 10_000 },
}
vi.mock('../lib/store', () => ({ useStore: () => store }))

const src = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8')
const wrap = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(LangProvider, null, el)))

/** A fake Supabase client: records the query and serves `pages` one per .range() call. */
function fakeDb(pages: unknown[][], fail = false) {
  const calls: string[] = []
  let page = 0
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'gte', 'order']) q[m] = (...a: unknown[]) => { calls.push(`${m}(${a.map(x => JSON.stringify(x)).join(',')})`); return q }
  q.range = (a: number, b: number) => { calls.push(`range(${a},${b})`); return Promise.resolve(fail ? { data: null, error: { message: 'x' } } : { data: pages[page++] ?? [], error: null }) }
  const db = { from: (t: string) => { calls.push(`from(${t})`); return q } } as unknown as Db
  return { db, calls }
}
const planJson = (key: string, status: string, r: number | null, day: string) => ({
  key, strategy: 'gap', side: 'long', status, order: { type: 'STP', entry: 10 }, stop: 9, target: 12, targetR: 2, quality: 'A', entryDay: day,
  fill: r == null && status === 'expired' ? null : { price: 10, day, time: '10:00' },
  exit: r == null ? null : { price: 12, day, time: '15:00', reason: 'target', r },
})

describe('forwardFromDay', () => {
  it('30 calendar days back from the New York day', () => {
    // 3 Dec 01:00 UTC is still 2 Dec in New York
    expect(forwardFromDay(Date.parse('2026-12-03T01:00:00Z'))).toBe('2026-11-02')
  })
})

describe('loadForwardPlans', () => {
  const NOW = Date.parse('2026-12-02T15:00:00Z')
  it('reads day_plan rows of the last 30 days in pages of 1000, and keeps the latest copy of each plan', async () => {
    const row = (symbol: string, day: string, plans: unknown[]) => ({ symbol, trading_day: day, payload: { v: 1, plans } })
    const full = Array.from({ length: 1000 }, (_, i) => row(`S${i}`, '2026-11-20', []))
    const { db, calls } = fakeDb([
      [...full.slice(0, 999), row('ABC', '2026-11-20', [planJson('2026-11-20:gap:ABC:long:1', 'triggered', null, '2026-11-20')])],
      [row('ABC', '2026-11-21', [planJson('2026-11-20:gap:ABC:long:1', 'target', 2, '2026-11-20')])],
    ])
    const r = await loadForwardPlans(NOW, db)
    expect(calls.slice(0, 6)).toEqual(['from(market_signals)', 'select("symbol, trading_day, payload")', 'eq("kind","day_plan")', 'gte("trading_day","2026-11-02")', 'order("trading_day",{"ascending":true})', 'order("symbol",{"ascending":true})'])
    expect(calls.filter(c => c.startsWith('range'))).toEqual(['range(0,999)', 'range(1000,1999)'])
    expect(r.state).toBe('ok')
    const plans = (r as Extract<FtRead, { state: 'ok' }>).plans
    expect(plans.map((p: Plan) => [p.key, p.status])).toEqual([['2026-11-20:gap:ABC:long:1', 'target']])
  })
  it('an error is an error, never an empty summary', async () => {
    expect((await loadForwardPlans(NOW, fakeDb([], true).db)).state).toBe('error')
  })
  it('a throw while loading is shown as an error too (the catch branch), sync or async', async () => {
    const syncThrow = { from: () => { throw new Error('boom') } } as unknown as Db
    expect(await loadForwardPlans(NOW, syncThrow)).toEqual({ state: 'error' })
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'gte', 'order']) q[m] = () => q
    q.range = () => Promise.reject(new Error('network'))
    expect(await loadForwardPlans(NOW, { from: () => q } as unknown as Db)).toEqual({ state: 'error' })
  })
  it('demo mode (no database) uses the demo day, marked as sample data', async () => {
    const r = await loadForwardPlans(NOW, null)
    expect(r.state).toBe('demo')
  })
})

describe('R numbers in a Hebrew line', () => {
  it('a negative R keeps its minus sign on the left: one LTR isolate, a real minus', async () => {
    const { r2 } = await import('./ForwardTest')
    expect(r2(-0.874)).toBe('⁦−0.87⁩')
    expect(r2(0.5)).toBe('⁦0.50⁩')
  })
})

describe('/forward-test: route and navigation', () => {
  it('stays under Trading independently of the journal', () => {
    const links = WORKSPACE_LINKS['/plan'].map(l => l.to)
    expect(links).toContain('/forward-test')
    expect(links).not.toContain('/journal')
    expect(navSection('/journal')).toBe('/journal')
    expect(navSection('/forward-test')).toBe('/plan')
    expect(src('../App.tsx')).toMatch(/<Route path="forward-test" element={<Lazy><ForwardTest \/><\/Lazy>} \/>/)
    expect(src('../components/Layout.tsx')).toContain("{ path: '/forward-test', title: 'Forward test', ico: 'analytics' }")
  })
})

describe('/forward-test: page', () => {
  const day = '2026-11-20'
  const plan = (i: number, status: string, r: number | null, quality = 'A') =>
    ({ ...planJson(`${day}:gap:S${i}:long:1`, status, r, day), quality, symbol: `S${i}`, seq: 1, lastEntryDay: day, targetKind: 'R', partial: null, risk: 1, armedAt: null, entryUntil: null, exitBy: null, holdSessions: null, sessionsHeld: 0, sessionN: null, refs: {}, checks: [], triggeredAt: null, rNow: null, rMax: null, notes: [], track: null }) as unknown as Plan
  const read: FtRead = { state: 'ok', plans: [plan(1, 'target', 2), plan(2, 'stopped', -1, 'B'), plan(3, 'expired', null), plan(4, 'target', 2, null as unknown as string)] }

  it('the heading says 30 days, the disclaimer and the cost at the risk unit', async () => {
    const { FtView } = await import('./ForwardTest')
    const h = wrap(createElement(FtView, { read }))
    expect(h).toContain('Last 30 days')
    expect(h).toContain('It is not a recommendation')
    // $100 risk, $2.5 commission: (5 + 15) / 100 = 0.20R
    expect(h).toContain('Costs at a risk of $100 a trade: ⁦0.20R⁩ a round trip')
  })

  it('a card per strategy with trades: n, win range, gross and net R, break-even, counts and the A/B split', async () => {
    const { FtView } = await import('./ForwardTest')
    const h = wrap(createElement(FtView, { read }))
    const card = h.slice(h.indexOf('id="ft-gap"'), h.indexOf('</section>', h.indexOf('id="ft-gap"')))
    expect(card).toContain('Gap')
    expect(card).toContain('Win rate 67%')
    expect(card).toContain('range ⁦21%–94%⁩ · n=3 · small sample')
    expect(card).toContain('Average R: gross ⁦1.00⁩ · net ⁦0.80⁩')
    expect(card).toContain('Net total: ⁦+2.40R⁩')
    expect(card).toContain('Break-even win rate by the target: 40%')
    // W̄ 2, L̄ 1, c 0.2: 1.2 ÷ 3
    expect(card).toContain('Break-even win rate by the actual results: 40%')
    expect(card).toContain('Not triggered: 1 · Open: 0')
    expect(card).toContain('A: n=1, 100%')
    expect(card).toContain('B: n=1, 0%')
    expect(card).toContain('No quality: n=1, 100%')
  })

  it('a partial eod win: the two break-even lines differ and each shows its own value', async () => {
    const { FtView } = await import('./ForwardTest')
    // $100 risk → 0.20R cost. Nets 0.6 and −1.2. By the target 2R: 1.2 ÷ 3 = 40%. Actual: 1.2 ÷ 1.8 = 67%.
    const h = wrap(createElement(FtView, { read: { state: 'ok', plans: [plan(1, 'eod', 0.8), plan(2, 'stopped', -1)] } }))
    expect(h).toContain('Break-even win rate by the target: 40%')
    expect(h).toContain('Break-even win rate by the actual results: 67%')
  })

  it('strategies without trades are one line each; a missing cost reads "Not checked"', async () => {
    const { FtView } = await import('./ForwardTest')
    const h = wrap(createElement(FtView, { read }))
    expect(h).toContain('No trades yet: ')
    store.prefs = { riskUnit: 'usd', riskUsd: '' }
    const h2 = wrap(createElement(FtView, { read }))
    expect(h2).toContain('Costs not checked: no risk unit')
    const card = h2.slice(h2.indexOf('id="ft-gap"'), h2.indexOf('</section>', h2.indexOf('id="ft-gap"')))
    expect(card).toContain('Win rate Not checked')
    expect(card).toContain('net Not checked')
    store.prefs = { riskUnit: 'usd', riskUsd: '100' }
  })

  it('an exit R above 20R is left out and shown as not checked, with its count', async () => {
    const { FtView } = await import('./ForwardTest')
    const h = wrap(createElement(FtView, { read: { state: 'ok', plans: [plan(1, 'target', 385), plan(2, 'stopped', -1)] } }))
    expect(h).toContain('R above 20R, not checked: 1')
    expect(h).not.toContain('385')
    expect(wrap(createElement(FtView, { read: { state: 'ok', plans: [plan(3, 'stopped', -1)] } }))).not.toContain('not checked: ')
  })

  it('demo data is marked as sample data; an error says so', async () => {
    const { FtView } = await import('./ForwardTest')
    expect(wrap(createElement(FtView, { read: { state: 'demo', plans: [] } }))).toContain('Demo · sample plans of one day, not saved data')
    expect(wrap(createElement(FtView, { read: { state: 'error' } }))).toContain('Could not load the saved plans.')
    expect(wrap(createElement(FtView, { read: null }))).toContain('Loading…')
  })

  it('every new key has Hebrew', () => {
    for (const k of FT_KEYS) expect(translate('he', k), k).not.toBe(k)
  })
})
