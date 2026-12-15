import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { GLOSSARY, GLOSSARY_KEYS, TERM_IDS } from '../lib/glossary'
import { LT_CRITERIA_V2 } from '../lib/ltCriteria'
import { demoInputs, demoMetrics } from '../lib/ltDemo'
import { screenAll } from '../lib/ltRules'
import { courseValue } from '../lib/ltValue'
import Term, { nextOpen } from './Term'
import { readFileSync } from 'node:fs'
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
    expect(GLOSSARY.fair_value.formula).toBe('EPS × (1 + g)^n × exit P/E ÷ (1 + r)^n; n = forecast years in the criteria (default 5)')
    expect(GLOSSARY.margin.formula).toBe('fair value ÷ price − 1')
    expect(GLOSSARY.implied_return.formula).toBe('(EPS × (1 + g)^n × exit P/E ÷ price)^(1/n) − 1; n = forecast years in the criteria (default 5)')
    expect(GLOSSARY.roe.formula).toBe('net income ÷ shareholders’ equity')
    // ltValue: the typed multiple, else the midpoint of the trailing and the forward P/E.
    expect(GLOSSARY.exit_pe.formula).toBe("Exit P/E = typed, else (trailing P/E + forward P/E) ÷ 2; trailing = price ÷ TTM EPS; forward = price ÷ next fiscal year's average analyst EPS estimate")
    expect(TERM_IDS.slice(0, 7).filter(id => GLOSSARY[id].formula)).toEqual(['fair_value', 'margin', 'implied_return', 'exit_pe', 'roe'])
  })
  it('the r text names the calculator’s own fallback WACC', () => {
    expect(GLOSSARY.wacc.def).toContain(`uses ${LT_CRITERIA_V2.value.fallbackWaccPct}%.`)
  })
  it('a formula is never inside the translated text, so a Hebrew line cannot reorder it', () => {
    // "2×" (a size, as in "2× the move") is text; an operator between two terms (" × ") is a formula.
    // A term's own name ("OCF ÷ net income", in SBC's text) is a name, not a formula.
    for (const id of TERM_IDS) expect(GLOSSARY[id].def.replace('OCF ÷ net income', ''), id).not.toMatch(/[÷^]| × /)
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
  it('closed: the definition is in the page but hidden, and the button controls it by id', () => {
    const id = html.match(/aria-controls="([^"]+)"/)![1]
    expect(html).toMatch(new RegExp(`<span id="${id}" role="note" class="term-def" hidden="">`))
  })
  it('open: the button says so, the definition is shown, and the formula is its own left-to-right line', () => {
    const open = wrap(createElement(Term, { id: 'fair_value', defaultOpen: true }, 'Fair value'))
    expect(open).toMatch(/aria-expanded="true"/)
    expect(open).not.toContain('hidden=""')
    expect(open).toContain(GLOSSARY.fair_value.def)
    expect(open).toContain(`<span class="term-f" dir="ltr">${GLOSSARY.fair_value.formula}</span>`)
  })
  it('a term without a formula shows no formula line', () => {
    expect(wrap(createElement(Term, { id: 'g', defaultOpen: true }, 'g'))).not.toContain('term-f')
  })
})

describe('Term open and close (nextOpen)', () => {
  it('the button toggles', () => {
    expect(nextOpen(false, { type: 'toggle' })).toBe(true)
    expect(nextOpen(true, { type: 'toggle' })).toBe(false)
  })
  it('Escape closes; other keys do nothing', () => {
    expect(nextOpen(true, { type: 'key', key: 'Escape' })).toBe(false)
    expect(nextOpen(true, { type: 'key', key: 'Enter' })).toBe(true)
    expect(nextOpen(false, { type: 'key', key: 'Escape' })).toBe(false)
  })
  it('a press outside the term closes; inside (the button, the definition) does not', () => {
    expect(nextOpen(true, { type: 'pointer', inside: false })).toBe(false)
    expect(nextOpen(true, { type: 'pointer', inside: true })).toBe(true)
    expect(nextOpen(false, { type: 'pointer', inside: false })).toBe(false)
  })
})

describe('Term hit area (WCAG 2.5.8)', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')
  it('the circle stays 18px and the press area is 24×24 (padding box 16 + 2 × 4)', () => {
    expect(css).toMatch(/\.term-q\{[^}]*position:relative[^}]*width:18px;height:18px/)
    expect(css).toMatch(/\.term-q::after\{content:"";position:absolute;inset:-4px\}/)
    expect(css).toMatch(/\.term-q\{[^}]*border:1px solid/)
  })
  it('a closed definition is not shown: without this rule its display:block would show every one open', () => {
    expect(css).toMatch(/\.term-def\[hidden\]\{display:none\}/)
  })
})

describe('ValueCard marks its terms', () => {
  it('r (WACC), exit P/E, margin, fair value and implied return each get a button', () => {
    const today = '2026-12-21'
    const m = demoMetrics(today).ORBITL, inputs = demoInputs(today).ORBITL
    const outcome = courseValue({ price: m.price, eps: m.eps, inputs })
    const h = wrap(createElement(ValueCard, { outcome, criteria: LT_CRITERIA_V2, price: m.price, epsNote: null }))
    for (const x of ['r (WACC)', 'Exit P/E', 'Margin', 'Fair value (middle)', 'Implied %/year', 'Growth (g)']) expect(h, x).toContain(`aria-label="What is ${x}?"`)
    expect(h).toMatch(/Growth \(g\)<button[^]*?<\/span><\/span>: <b dir="ltr">[^<]*22\.00%/)
  })
})

describe('information only: the rule screen matches main', () => {
  it('RuleResult[] for every demo stock (snapshot written on origin/main c6d723e before this change)', () => {
    const today = '2026-12-21'
    expect(screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today }).map(r => [r.s, r.rules])).toMatchSnapshot()
  })
})
