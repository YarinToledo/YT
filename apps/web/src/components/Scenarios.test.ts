import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { LT_CRITERIA_V2 } from '../lib/ltCriteria'
import { demoInputs, demoMetrics } from '../lib/ltDemo'
import { screenAll } from '../lib/ltRules'
import { annualPctOf, courseValue, fairValue } from '../lib/ltValue'
import { G_GAP_PTS, SCENARIO_KEYS, scenarios } from '../lib/ltScenarios'
import type { LtSustain } from '../lib/ltTypes'
import Scenarios from './longterm/Scenarios'

const today = '2026-12-21'
const m = demoMetrics(today).ORBITL
const o = courseValue({ price: m.price, eps: m.eps, inputs: demoInputs(today).ORBITL })
if (!o.ok) throw new Error('demo ORBITL should compute')
const v = o.value
const price = m.price as number
const base = (g: number) => ({ ...v, g })
const hist = (g: number | null, basis: '5y' | '3y' | '1y' | null = '5y') => ({ gUse: g, gBasis: basis })
const gs = (gSust: number) => ({ gSust } as unknown as LtSustain)
const wrap = (h: { gUse: number | null; gBasis: '5y' | '3y' | '1y' | null } | null, extra: Partial<{ g: number; sust: LtSustain | null }> = {}) =>
  renderToStaticMarkup(createElement(LangProvider, null, createElement(Scenarios, { value: extra.g == null ? v : base(extra.g), price, hist: h, bearDelta: 5, sust: extra.sust ?? null })))
const gsOf = (g: number, h: number | null) => scenarios(base(g), price, hist(h), { bearDelta: 5 }).rows.map(r => +r.g.toFixed(6))

describe('scenarios (site goal 4, research spec: information only)', () => {
  it('research’s cases: g 20 / history 20 → bear 15, bull 25', () => {
    expect(gsOf(0.20, 0.20)).toEqual([0.15, 0.20, 0.25])
  })
  it('g 10 / history 40 → bull capped at g + 10 = 20', () => {
    expect(gsOf(0.10, 0.40)[2]).toBe(0.20)
  })
  it('g 10 / history −2 → bear −2, and the warning shows', () => {
    expect(gsOf(0.10, -0.02)[0]).toBe(-0.02)
    expect(scenarios(base(0.10), price, hist(-0.02), { bearDelta: 5 }).gAbove).toBe(true)
  })
  it('no history → g ± 5 points, labeled', () => {
    expect(gsOf(0.10, null)).toEqual([0.05, 0.10, 0.15])
    expect(wrap(null)).toContain('No revenue history')
  })
  it('each row says where its g comes from', () => {
    const from = (g: number, h: number | null) => scenarios(base(g), price, hist(h), { bearDelta: 5 }).rows.map(r => r.gFrom)
    expect(from(0.20, 0.20)).toEqual(['down', 'entered', 'up'])
    expect(from(0.20, 0.10)).toEqual(['history', 'entered', 'up'])
    expect(from(0.10, 0.17)).toEqual(['down', 'entered', 'history'])
    expect(from(0.10, 0.40)).toEqual(['down', 'entered', 'cap'])
  })
  it('bull between g + 5 and g + 10 takes the history; below g + 5 takes g + 5', () => {
    expect(gsOf(0.10, 0.17)[2]).toBe(0.17)
    expect(gsOf(0.10, 0.12)[2]).toBe(0.15)
  })
  it('bear takes the history only when it is below g − 5', () => {
    expect(gsOf(0.20, 0.10)[0]).toBe(0.10)
    expect(gsOf(0.20, 0.18)[0]).toBe(0.15)
  })
  it('multiples: bear at the exit P/E − 5 (the first conservative delta), base and bull at the exit P/E; r, EPS, years fixed', () => {
    const s = scenarios(v, price, hist(0.18), { bearDelta: 5 })
    expect(s.rows.map(r => r.multiple)).toEqual([v.multiple.mid - 5, v.multiple.mid, v.multiple.mid])
    const r = s.rows[0]
    expect(r.fair).toBeCloseTo(fairValue(v.eps, r.g, v.wacc, r.multiple, v.years), 9)
    expect(r.annualPct).toBeCloseTo(annualPctOf(v.eps, r.g, r.multiple, price, v.years), 9)
    expect(r.marginPct).toBeCloseTo((r.fair / price - 1) * 100, 9)
  })
  it('base is the calculator itself', () => {
    const b = scenarios(v, price, hist(0.18), { bearDelta: 5 }).rows[1]
    expect(b.g).toBe(v.g)
    expect(b.fair).toBeCloseTo(v.fair.mid, 9)
    expect(b.annualPct).toBeCloseTo(v.annualPct.mid, 9)
  })
  it('the g warning: more than 5 points above the history, not at 5; always when the history is ≤ 0 and g > 0', () => {
    expect(G_GAP_PTS).toBe(5)
    expect(scenarios(base(0.20), price, hist(0.1499), { bearDelta: 5 }).gAbove).toBe(true)
    expect(scenarios(base(0.20), price, hist(0.15), { bearDelta: 5 }).gAbove).toBe(false)
    expect(scenarios(base(0.03), price, hist(0), { bearDelta: 5 }).gAbove).toBe(true)
    expect(scenarios(base(0), price, hist(0), { bearDelta: 5 }).gAbove).toBe(false)
    expect(scenarios(base(0), price, hist(-0.1), { bearDelta: 5 }).gAbove).toBe(true)
    expect(scenarios(base(0.20), price, hist(null), { bearDelta: 5 }).gAbove).toBe(false)
  })
  it('the warning’s wording: points above, the basis, the assumption it makes; never "wrong"', () => {
    const h = wrap(hist(0.10, '5y'), { g: 0.20 })
    expect(h).toContain('The g is 10.0 points above revenue growth (by revenue growth over 5 fiscal years): it assumes margin expansion or buybacks.')
    expect(h.toLowerCase()).not.toContain('wrong')
    expect(wrap(hist(0.10, '1y'), { g: 0.20 })).toContain('(one year, less stable)')
    expect(wrap(hist(0.10, '5y'), { g: 0.20 })).not.toContain('(one year, less stable)')
  })
  it('bull above the growth the company can fund gets a ⚠️; not when within it or when unknown', () => {
    expect(wrap(hist(0.18), { sust: gs(0.20) })).toMatch(/scn-bull[^]*⚠️[^]*Above the growth the company can fund/)
    expect(wrap(hist(0.18), { sust: gs(0.40) })).not.toContain('⚠️')
    expect(wrap(hist(0.18))).not.toContain('⚠️')
  })
  it('bull is compared to gSust like SustainNote: above the bound + LT_SUST_TOL (2 points), through gAboveSustainable', () => {
    // No history: bull = g + 5. gSust 0.20: bull 0.21 is within the tolerance, 0.23 is above it.
    const bullSust = (g: number) => scenarios(base(g), price, hist(null), { bearDelta: 5, sust: gs(0.20) }).rows[2]
    expect(bullSust(0.16).g).toBeCloseTo(0.21, 9)
    expect(bullSust(0.16).aboveSust).toBe(false)
    expect(bullSust(0.18).g).toBeCloseTo(0.23, 9)
    expect(bullSust(0.18).aboveSust).toBe(true)
    expect(wrap(hist(null), { g: 0.16, sust: gs(0.20) })).not.toContain('⚠️')
    expect(wrap(hist(null), { g: 0.18, sust: gs(0.20) })).toMatch(/scn-bull[^]*⚠️/)
  })
  it('exit P/E − 5 not above 0: bear keeps the exit P/E, and the note says so instead of "− 5" (qa on #76)', () => {
    const low = { ...v, multiple: { ...v.multiple, mid: 4 } }
    const s = scenarios(low, price, hist(0.18), { bearDelta: 5 })
    expect(s.rows[0].multiple).toBe(4)
    expect(s.bearPeKept).toBe(true)
    expect(scenarios(v, price, hist(0.18), { bearDelta: 5 }).bearPeKept).toBe(false)
    const h = renderToStaticMarkup(createElement(LangProvider, null, createElement(Scenarios, { value: low, price, hist: hist(0.18), bearDelta: 5, sust: null })))
    expect(h).toContain('Bear keeps the exit P/E: the exit P/E − 5 would not be above 0.')
    expect(h).not.toContain('at the exit P/E − 5')
    expect(wrap(hist(0.18))).toContain('at the exit P/E − 5')
    expect(wrap(hist(0.18))).not.toContain('Bear keeps the exit P/E')
  })
  it('exit P/E exactly 5: P/E − 5 is 0, not above 0, so bear keeps the exit P/E (qa on #85)', () => {
    const at5 = { ...v, multiple: { ...v.multiple, mid: 5 } }
    const s = scenarios(at5, price, hist(0.18), { bearDelta: 5 })
    expect(s.bearPeKept).toBe(true)
    expect(s.rows[0].multiple).toBe(5)
  })
  it('bearDelta 3: bear at the exit P/E − 3, and the note says − 3 (qa on #85)', () => {
    const s = scenarios(v, price, hist(0.18), { bearDelta: 3 })
    expect(s.rows[0].multiple).toBeCloseTo(v.multiple.mid - 3, 9)
    const h = renderToStaticMarkup(createElement(LangProvider, null, createElement(Scenarios, { value: v, price, hist: hist(0.18), bearDelta: 3, sust: null })))
    expect(h).toContain('at the exit P/E − 3.')
    expect(h).not.toContain('at the exit P/E − 5')
  })
  it('renders three rows, bear, base, bull, and says it is information only', () => {
    const h = wrap(hist(0.18))
    expect(h.indexOf('scn-bear')).toBeLessThan(h.indexOf('scn-base'))
    expect(h.indexOf('scn-base')).toBeLessThan(h.indexOf('scn-bull'))
    expect(h).toContain('Information only')
  })
  it('every text has Hebrew', () => {
    for (const k of SCENARIO_KEYS) expect(translate('he', k), k).not.toBe(translate('en', k))
  })
})

describe('StockTab shows the implied %/year headline (qa survivor on #75)', () => {
  it('StockTab renders <ImpliedHeadline outcome={outcome} />', () => {
    const src = readFileSync(new URL('./longterm/StockTab.tsx', import.meta.url), 'utf8')
    expect(src).toMatch(/import ImpliedHeadline from '\.\/ImpliedHeadline'/)
    expect(src).toContain('<ImpliedHeadline outcome={outcome} />')
  })
})

describe('information only: the rule screen matches main', () => {
  it('RuleResult[] for every demo stock (snapshot written on origin/main b1b3212 before this change)', () => {
    const today = '2026-12-21'
    expect(screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today }).map(r => [r.s, r.rules])).toMatchSnapshot()
  })
})
