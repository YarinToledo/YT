import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LangProvider } from '../../lib/i18n'
import { LT_CRITERIA_V2 } from '../../lib/ltCriteria'
import { demoInputs, demoMetrics } from '../../lib/ltDemo'
import { screenAll } from '../../lib/ltRules'
import type { LtInputs, RuleResult, RuleStatus } from '../../lib/ltTypes'
import { courseValue } from '../../lib/ltValue'
import ValueCard from './ValueCard'

const TODAY = '2026-12-21'
const m = demoMetrics(TODAY).ORBITL

/** The statuses of the "Against the sector" card's peg, ltg and gaapGap rows, in that order. */
function relative(inputs: LtInputs, rules: RuleResult[] | null, asOf = TODAY): RuleStatus[] {
  const outcome = courseValue({ price: m.price, eps: m.eps, inputs })
  const html = renderToStaticMarkup(createElement(LangProvider, null,
    createElement(ValueCard, { outcome, criteria: LT_CRITERIA_V2, price: m.price, epsNote: null, inputs, eps: m.eps, asOf, rules })))
  const card = html.slice(html.indexOf('lt-relative'))
  return [...card.matchAll(/<li class="lt-rule (\w+)"/g)].slice(0, 3).map(x => x[1] as RuleStatus)
}
const screen = (inputs: LtInputs) => screenAll([m], LT_CRITERIA_V2, { ORBITL: inputs }, { today: TODAY })[0]
const st = (rules: RuleResult[], id: string) => rules.find(r => r.id === id)!.st

describe('ValueCard: the relative card agrees with the rule screen', () => {
  const base = demoInputs(TODAY).ORBITL

  it('stale SA medians count as missing in the card as in the screen', () => {
    const stale: LtInputs = { ...base, sectorMed: { ...base.sectorMed!, asOf: '2026-01-02' } }
    const row = screen(stale)
    expect([st(row.rules, 'peg'), st(row.rules, 'ltg')]).toEqual(['unknown', 'unknown'])
    expect(relative(stale, null).slice(0, 2)).toEqual(['unknown', 'unknown'])
    expect(relative(stale, row.rules).slice(0, 2)).toEqual(['unknown', 'unknown'])
  })

  it('a single-analyst FY1 gives no PEG, not the next year’s', () => {
    const one: LtInputs = { ...base, estimates: base.estimates!.map((e, i) => (i === 0 ? { ...e, analysts: 1 } : e)), fy1: { ...base.fy1!, analysts: 1 } }
    const row = screen(one)
    expect(st(row.rules, 'peg')).toBe('unknown')
    expect(relative(one, null)[0]).toBe('unknown')
  })

  it('with fresh medians the card shows the screen’s statuses', () => {
    const row = screen(base)
    expect(relative(base, row.rules)).toEqual(['peg', 'ltg', 'gaapGap'].map(id => st(row.rules, id)))
    expect(relative(base, null).slice(0, 2)).toEqual(['peg', 'ltg'].map(id => st(row.rules, id)))
  })
})
