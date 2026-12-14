import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { GLOSSARY, GLOSSARY_KEYS, TERM_IDS } from '../lib/glossary'
import { LT_CRITERIA_V2 } from '../lib/ltCriteria'
import { demoInputs, demoMetrics } from '../lib/ltDemo'
import { screenAll } from '../lib/ltRules'
import { courseValue } from '../lib/ltValue'
import Term from './Term'
import ValueCard from './longterm/ValueCard'

const wrap = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(LangProvider, null, el))

describe('glossary', () => {
  it('every term has a title and a definition', () => {
    for (const id of TERM_IDS) {
      expect(GLOSSARY[id].title.length, id).toBeGreaterThan(0)
      expect(GLOSSARY[id].def.length, id).toBeGreaterThan(20)
    }
  })
  it('the formulas match the calculator: fair value, margin, implied return', () => {
    expect(GLOSSARY.fair_value.formula).toBe('EPS × (1 + g)^5 × exit P/E ÷ (1 + r)^5')
    expect(GLOSSARY.margin.formula).toBe('fair value ÷ price − 1')
    expect(GLOSSARY.implied_return.formula).toBe('(EPS × (1 + g)^5 × exit P/E ÷ price)^(1/5) − 1')
  })
  it('the r text names the calculator’s own fallback WACC', () => {
    expect(GLOSSARY.wacc.def).toContain(`uses ${LT_CRITERIA_V2.value.fallbackWaccPct}%.`)
  })
  it('a formula is never inside the translated text, so a Hebrew line cannot reorder it', () => {
    for (const id of TERM_IDS) expect(GLOSSARY[id].def, id).not.toMatch(/[×÷^]/)
  })
  it('every text has Hebrew', () => {
    for (const k of GLOSSARY_KEYS) expect(translate('he', k, { x: 'ROE' }), k).not.toBe(translate('en', k, { x: 'ROE' }))
  })
})

describe('Term', () => {
  const html = wrap(createElement(Term, { id: 'roe' }, 'ROE'))
  it('keeps the label and adds a closed "what is it?" button that names the term', () => {
    expect(html).toContain('ROE')
    expect(html).toMatch(/<button[^>]*type="button"[^>]*aria-expanded="false"/)
    expect(html).toContain('aria-label="What is ROE?"')
  })
  it('the definition is not shown until the button is pressed', () => {
    expect(html).not.toContain(GLOSSARY.roe.def)
  })
})

describe('ValueCard marks its terms', () => {
  it('r (WACC), exit P/E, margin, fair value and implied return each get a button', () => {
    const today = '2026-12-21'
    const m = demoMetrics(today).ORBITL, inputs = demoInputs(today).ORBITL
    const outcome = courseValue({ price: m.price, eps: m.eps, inputs })
    const h = wrap(createElement(ValueCard, { outcome, criteria: LT_CRITERIA_V2, price: m.price, epsNote: null }))
    for (const x of ['r (WACC)', 'Exit P/E', 'Margin', 'Fair value (middle)', 'Implied %/year']) expect(h, x).toContain(`aria-label="What is ${x}?"`)
  })
})

describe('information only: the rule screen matches main', () => {
  it('RuleResult[] for every demo stock (snapshot written on origin/main c6d723e before this change)', () => {
    const today = '2026-12-21'
    expect(screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today }).map(r => [r.s, r.rules])).toMatchSnapshot()
  })
})
