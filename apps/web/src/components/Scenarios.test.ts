import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { LT_CRITERIA_V2 } from '../lib/ltCriteria'
import { demoInputs, demoMetrics } from '../lib/ltDemo'
import { screenAll } from '../lib/ltRules'
import { annualPctOf, courseValue, fairValue } from '../lib/ltValue'
import { G_GAP_PTS, SCENARIO_KEYS, scenarios } from '../lib/ltScenarios'
import Scenarios from './longterm/Scenarios'

const today = '2026-12-21'
const m = demoMetrics(today).ORBITL
const o = courseValue({ price: m.price, eps: m.eps, inputs: demoInputs(today).ORBITL })
if (!o.ok) throw new Error('demo ORBITL should compute')
const v = o.value
const price = m.price as number
const hist = (g: number | null, basis: '5y' | '3y' | '1y' | null = '5y') => ({ gUse: g, gBasis: basis })
const wrap = (h: { gUse: number | null; gBasis: '5y' | '3y' | '1y' | null } | null) =>
  renderToStaticMarkup(createElement(LangProvider, null, createElement(Scenarios, { value: v, price, hist: h })))

describe('scenarios (site goal 4: information only)', () => {
  it('base is the calculator itself: entered g, middle multiple, same fair value and %/year', () => {
    const s = scenarios(v, price, hist(v.g - 0.1))
    expect(s.rows[1]).toMatchObject({ key: 'base', g: v.g, multiple: v.multiple.mid })
    expect(s.rows[1].fair).toBeCloseTo(v.fair.mid, 9)
    expect(s.rows[1].annualPct).toBeCloseTo(v.annualPct.mid, 9)
  })
  it('history below the entered g: bear takes the history and the low multiple, bull the entered g and the high one', () => {
    const h = v.g - 0.1
    const s = scenarios(v, price, hist(h))
    const lo = Math.min(v.multiple.low, v.multiple.high), hi = Math.max(v.multiple.low, v.multiple.high)
    expect(s.rows[0]).toMatchObject({ key: 'bear', g: h, gFrom: 'history', multiple: lo })
    expect(s.rows[2]).toMatchObject({ key: 'bull', g: v.g, gFrom: 'entered', multiple: hi })
    expect(s.rows[0].fair).toBeCloseTo(fairValue(v.eps, h, v.wacc, lo, v.years), 9)
    expect(s.rows[0].annualPct).toBeCloseTo(annualPctOf(v.eps, h, lo, price, v.years), 9)
    expect(s.rows[0].marginPct).toBeCloseTo((s.rows[0].fair / price - 1) * 100, 9)
  })
  it('history above the entered g: bull takes the history', () => {
    const s = scenarios(v, price, hist(v.g + 0.05))
    expect(s.rows[0]).toMatchObject({ g: v.g, gFrom: 'entered' })
    expect(s.rows[2]).toMatchObject({ g: v.g + 0.05, gFrom: 'history' })
  })
  it('no history: bear and bull vary only the multiple, and say so', () => {
    const s = scenarios(v, price, hist(null, null))
    expect(s.rows.map(r => r.g)).toEqual([v.g, v.g, v.g])
    expect(s.hist).toBeNull()
    expect(wrap(null)).toContain('No revenue history: only the exit multiple varies.')
  })
  it('warns when the entered g is more than G_GAP_PTS points above the revenue history, not at the edge', () => {
    expect(G_GAP_PTS).toBe(5)
    expect(scenarios(v, price, hist(v.g - 0.0501)).gAbove).toBe(true)
    expect(scenarios(v, price, hist(v.g - 0.05)).gAbove).toBe(false)
    expect(scenarios(v, price, hist(v.g + 0.2)).gAbove).toBe(false)
    expect(scenarios(v, price, hist(null)).gAbove).toBe(false)
  })
  it('names the basis of the history: 5, 3 or 1 year', () => {
    expect(wrap(hist(0.04, '5y'))).toContain('by revenue growth over 5 fiscal years')
    expect(wrap(hist(0.04, '3y'))).toContain('by revenue growth over 3 fiscal years')
    expect(wrap(hist(0.04, '1y'))).toContain('by revenue growth over the last 12 months')
  })
  it('renders three rows, bear, base, bull, with the warning when g is above the history', () => {
    const h = wrap(hist(v.g - 0.1))
    expect(h.indexOf('Bear')).toBeLessThan(h.indexOf('Base'))
    expect(h.indexOf('Base')).toBeLessThan(h.indexOf('Bull'))
    expect(h).toContain('class="warning"')
    expect(wrap(hist(v.g))).not.toContain('class="warning"')
  })
  it('says it is information only, not a forecast and not a rule', () => {
    expect(wrap(hist(0.04))).toContain('Information only')
  })
  it('every text has Hebrew', () => {
    for (const k of SCENARIO_KEYS) expect(translate('he', k), k).not.toBe(translate('en', k))
  })
})

describe('information only: the rule screen matches main', () => {
  it('RuleResult[] for every demo stock (snapshot written on origin/main b1b3212 before this change)', () => {
    const today = '2026-12-21'
    expect(screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today }).map(r => [r.s, r.rules])).toMatchSnapshot()
  })
})
