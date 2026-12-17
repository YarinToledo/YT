import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import type { PlanView } from '../lib/sessionData'
import { Bars, DASH_KEYS, DashHero, inFilter, KpiTiles, PlanTasks, Ring, Spark, WeekBars } from './today/TodayDash'

const wrap = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(LangProvider, null, el)))

describe('the /today dashboard pieces', () => {
  it('has Hebrew for every string it shows', () => {
    for (const k of DASH_KEYS) expect(translate('he', k), k).not.toBe(k)
  })

  it('hero: greeting, the rule-check line, the focus against the daily allowance, and four quick links', () => {
    const h = wrap(createElement(DashHero, { greeting: 'Good evening', focus: { done: 1, max: 2 }, stage: createElement('i', { id: 'stage' }) }))
    expect(h).toContain('Good evening,')
    expect(h).toContain('Rule check from the lessons, not a recommendation')
    expect(h).toContain('style="width:50%"')
    expect(h).toMatch(/<b dir="ltr">1 \/ 2<\/b>/)
    expect(h).toContain('<i id="stage"></i>')
    for (const to of ['/today', '/plan', '/journal', '/risk']) expect(h).toContain(`href="${to}"`)
  })

  it('hero: more trades than the allowance fill the bar, never past it', () => {
    const h = wrap(createElement(DashHero, { greeting: 'Good evening', focus: { done: 3, max: 2 }, stage: null }))
    expect(h).toContain('style="width:100%"')
    expect(h).toMatch(/<b dir="ltr">3 \/ 2<\/b>/)
  })

  it('hero: an account that did not load shows "Not loaded", not a 0 / 2 bar', () => {
    const h = wrap(createElement(DashHero, { greeting: 'Good morning', focus: null, stage: null }))
    expect(h).toContain('Not loaded')
    expect(h).not.toContain('dash-progress')
  })

  it('tiles: missing numbers read "Not loaded" and draw no line or bars', () => {
    const h = wrap(createElement(KpiTiles, { plans: null, tradesToday: null, net: null, winRate: null, wave: null, results: null }))
    expect((h.match(/class="dash-kpi"/g) ?? []).length).toBe(4)
    expect((h.match(/Not loaded/g) ?? []).length).toBe(4) // all four, the plans tile too (qa on #130: one wording)
    expect(h).not.toContain(">—<")
    expect(h).not.toContain('dash-spark')
    expect(h).not.toContain('dash-bars')
  })

  it('tiles: trades per day this week draw bars only when some day had a trade', () => {
    const none = wrap(createElement(KpiTiles, { plans: 1, tradesToday: 0, net: 0, winRate: null, wave: null, results: null, weekTrades: [0, 0, 0, 0, 0] }))
    expect(none).not.toContain('dash-bars')
    const some = wrap(createElement(KpiTiles, { plans: 1, tradesToday: 2, net: 0, winRate: null, wave: null, results: null, weekTrades: [1, 0, 2, 0, 0] }))
    expect(some).toContain('title="Trades per day this week"')
    expect(some).toContain('<i style="height:26px"></i>')
  })

  it('hero: a line of what the team does, above the greeting', () => {
    const h = wrap(createElement(DashHero, { greeting: 'Good morning', focus: null, stage: null }))
    expect(h).toContain('<p class="dash-tagline">Plan · Check · Trade · Learn</p>')
    expect(h.indexOf('Plan · Check · Trade · Learn')).toBeLessThan(h.indexOf('Good morning'))
  })

  it('tiles: a series draws its line and bars, and the P&L is signed and coloured', () => {
    const h = wrap(createElement(KpiTiles, { plans: 11, tradesToday: 0, net: -12.5, winRate: 0.6, wave: [0, 5, -12.5], results: [5, -10] }))
    expect(h).toContain('class="dash-kpi-val down"')
    expect(h).toContain('60%')
    expect(h).toContain('class="dash-spark"')
    expect(h).toContain('<i class="down" style="height:26px"></i>')
    expect(h).toContain('title="Last 2 closed trades"')
  })

  it('Spark and Bars draw nothing from nothing', () => {
    expect(renderToStaticMarkup(createElement(Spark, { values: null }))).toBe('')
    expect(renderToStaticMarkup(createElement(Spark, { values: [1] }))).toBe('')
    expect(renderToStaticMarkup(createElement(Bars, { values: [] }))).toBe('')
  })

  it('Ring draws an arc only for a known share', () => {
    expect(renderToStaticMarkup(createElement(Ring, { share: null, children: 'x' }))).not.toContain('dash-ring-arc')
    expect(renderToStaticMarkup(createElement(Ring, { share: 0, children: 'x' }))).not.toContain('dash-ring-arc')
    const h = renderToStaticMarkup(createElement(Ring, { share: 0.25, children: 'x' }))
    expect(h).toMatch(/stroke-dasharray="65\.97 263\.89"/)
  })

  it('tasks: a triggered plan is checked, each row shows its levels and status, five at most', () => {
    const plan = (i: number, status: string) => ({ plan: { key: `k${i}`, symbol: `S${i}`, side: i % 2 ? 'short' : 'long', status, order: { entry: 10 + i }, stop: 9, target: 12 } })
    const view = { sections: [{ id: 'active', items: [plan(0, 'triggered'), ...[1, 2, 3, 4, 5, 6].map(i => plan(i, 'waiting'))] }] } as unknown as PlanView
    const h = wrap(createElement(PlanTasks, { view, max: 5 }))
    expect((h.match(/<span class="dash-check"/g) ?? []).length).toBe(5)
    expect((h.match(/<li class="done">/g) ?? []).length).toBe(1)
    expect(h).toContain('$10.00 · $9.00 · $12.00')
    expect(h).toContain('Triggered')
    expect(h).toContain('2 more rows in the full plan')
    expect(h).toContain('aria-pressed="true">All</button>')
    // the check mark only on the triggered row, and the side's arrow on each (qa on #130)
    expect((h.match(/✓/g) ?? []).length).toBe(1)
    expect(h).toMatch(/<li class="done"><span class="dash-check" aria-hidden="true">✓<\/span><span class="dash-ico tile" aria-hidden="true">↗<\/span>/)
    expect(h).toMatch(/↘<\/span><span class="dash-task-copy"><b><span class="ticker">S1</)
  })

  it('task filters: Triggered is a plan that filled, Waiting one still waiting or forming, All is every row', () => {
    for (const st of ['triggered', 'target', 'stopped', 'eod']) { expect(inFilter(st, 'triggered')).toBe(true); expect(inFilter(st, 'waiting')).toBe(false) }
    for (const st of ['waiting', 'forming']) { expect(inFilter(st, 'waiting')).toBe(true); expect(inFilter(st, 'triggered')).toBe(false) }
    expect(inFilter('expired', 'waiting')).toBe(false)
    expect(inFilter('expired', 'all')).toBe(true)
  })

  it('week bars: one per session day, a day still ahead is dim, a day with no close is a stub', () => {
    const h = wrap(createElement(WeekBars, { bars: [
      { day: '2026-12-14', pnl: 20, n: 1, ahead: false }, { day: '2026-12-15', pnl: -10, n: 1, ahead: false },
      { day: '2026-12-16', pnl: 0, n: 0, ahead: false }, { day: '2026-12-17', pnl: 0, n: 0, ahead: true }, { day: '2026-12-18', pnl: 0, n: 0, ahead: true },
    ] }))
    expect((h.match(/<li/g) ?? []).length).toBe(5)
    expect((h.match(/class="ahead"/g) ?? []).length).toBe(2)
    expect(h).toContain('style="height:44px"')
    expect(h).toContain('<i class="down" style="height:22px"></i>')
    expect(h).toContain('Mon')
  })
  it('hero in Hebrew: the allowance in the focus line sits in its own LTR isolate (qa on #130)', async () => {
    vi.stubGlobal('localStorage', { getItem: () => 'he', setItem: () => {} })
    vi.resetModules()
    const i18n = await import('../lib/i18n')
    const { DashHero: Hero } = await import('./today/TodayDash')
    const out = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(i18n.LangProvider, null, createElement(Hero, { greeting: 'Good evening', focus: { done: 1, max: 2 }, stage: null }))))
    vi.unstubAllGlobals()
    expect(out).toMatch(/class="dash-focus-text">[^<]*\u20662\u2069/)
  })
})
