import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { LT_CRITERIA_V2 } from '../lib/ltCriteria'
import { demoInputs, demoMetrics } from '../lib/ltDemo'
import { screenAll } from '../lib/ltRules'
import { courseValue } from '../lib/ltValue'
import { SEVERITY_KEYS, WARN_SEVERITY, severityOf } from '../lib/warnSeverity'
import WarnList from './WarnList'
import ValueCard from './longterm/ValueCard'

const wrap = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(LangProvider, null, el))

describe('warning severity (display only)', () => {
  it('below the lesson’s analyst minimum and falling estimates are high; thin coverage is medium; an ignored single estimate is low', () => {
    expect(WARN_SEVERITY.few_analysts).toBe('high')
    expect(WARN_SEVERITY.earnings_down).toBe('high')
    expect(WARN_SEVERITY.low_coverage).toBe('medium')
    expect(WARN_SEVERITY.single_analyst).toBe('low')
  })
  it('an unknown code (a newer server) counts as medium', () => {
    expect(severityOf('new_code')).toBe('medium')
  })
})

describe('WarnList', () => {
  const html = wrap(createElement(WarnList, { items: [{ sev: 'low', text: 'item-low' }, { sev: 'high', text: 'item-high' }, { sev: 'medium', text: 'item-medium' }] }))
  it('each item carries its level as a class and as a visible word, not by color alone', () => {
    expect(html).toContain('class="warn-item sev-high"')
    expect(html).toContain('>Important<')
    expect(html).toContain('>Caution<')
    expect(html).toContain('>Info<')
  })
  it('the order on screen is high, medium, low, keeping the order within a level', () => {
    const two = wrap(createElement(WarnList, { items: [{ sev: 'medium', text: 'first-medium' }, { sev: 'high', text: 'only-high' }, { sev: 'medium', text: 'second-medium' }] }))
    expect(two.indexOf('only-high')).toBeLessThan(two.indexOf('first-medium'))
    expect(two.indexOf('first-medium')).toBeLessThan(two.indexOf('second-medium'))
    expect(html.indexOf('item-high')).toBeLessThan(html.indexOf('item-medium'))
    expect(html.indexOf('item-medium')).toBeLessThan(html.indexOf('item-low'))
  })
  it('nothing for an empty list', () => {
    expect(wrap(createElement(WarnList, { items: [] }))).toBe('')
  })
  it('every text has Hebrew', () => {
    for (const k of SEVERITY_KEYS) expect(translate('he', k), k).not.toBe(translate('en', k))
  })
})

describe('ValueCard uses it', () => {
  it('ORBITL’s basis-mix warning is a medium item', () => {
    const today = '2026-12-21'
    const m = demoMetrics(today).ORBITL
    const h = wrap(createElement(ValueCard, { outcome: courseValue({ price: m.price, eps: m.eps, inputs: demoInputs(today).ORBITL }), criteria: LT_CRITERIA_V2, price: m.price, epsNote: null }))
    expect(h).toMatch(/<li class="warn-item sev-medium"><span class="sev-tag">Caution<\/span>[^<]*The EPS and the forward estimate use different bases/)
  })
})

describe('information only: the rule screen matches main', () => {
  it('RuleResult[] for every demo stock (snapshot written on origin/main c6d723e before this change)', () => {
    const today = '2026-12-21'
    expect(screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today }).map(r => [r.s, r.rules])).toMatchSnapshot()
  })
})
