import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { LT_CRITERIA_V2 } from '../lib/ltCriteria'
import { demoInputs, demoMetrics } from '../lib/ltDemo'
import { screenAll } from '../lib/ltRules'
import type { LtLifeCycle } from '../lib/ltTypes'
import { INTCOV_NOTE, INTCOV_RULE_IDS } from '../lib/ltValidity'
import { RuleEvidence } from './longterm/StockTab'

const today = '2026-12-21'

describe('interest coverage next to S11 and S12 changes no rule (in-product.md gap 8: display only)', () => {
  it('RuleResult[] for every demo stock (snapshot written on origin/main fbd526d before this change)', () => {
    expect(screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today }).map(r => [r.s, r.rules])).toMatchSnapshot()
  })
})

describe('RuleEvidence: interest coverage next to S11 (current) and S12 (quick), like "without stock-based pay" next to S10', () => {
  const rows = screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today })
  const row = rows.find(r => r.s === 'ORBITL')!
  const lc = demoMetrics(today).ORBITL.lc!
  const ev = (l: LtLifeCycle | null | undefined) => renderToStaticMarkup(createElement(LangProvider, null, createElement(RuleEvidence, { row, draft: false, lc: l })))
  const count = (h: string, s: string) => h.split(s).length - 1
  it('the note sits on the current and quick rules only', () => {
    expect([...INTCOV_RULE_IDS].sort()).toEqual(['current', 'quick'])
    expect(row.rules.filter(r => INTCOV_RULE_IDS.includes(r.id)).length).toBe(2)
  })
  it('shows "Interest coverage (operating income ÷ interest expense): 12.0×" on each of the two', () => {
    const h = ev({ ...lc, intCov: 12 })
    expect(count(h, 'Interest coverage (operating income ÷ interest expense): <span dir="ltr">12.0×</span>')).toBe(2)
  })
  it('it sits inside the current and the quick rule rows', () => {
    const h = ev({ ...lc, intCov: 3.25 })
    for (const id of ['current', 'quick']) {
      const li = new RegExp(`<li class="lt-rule [a-z]+">(?:(?!</li>).)*?${id === 'current' ? 'Current ratio' : 'Quick ratio'}(?:(?!</li>).)*?</li>`).exec(h)?.[0] ?? ''
      expect(li, id).toContain('3.3×')
    }
  })
  it('no note when intCov is unknown (null: no interest expense or no operating income) or the life cycle is missing', () => {
    expect(ev({ ...lc, intCov: null })).not.toContain('Interest coverage')
    expect(ev(undefined)).not.toContain('Interest coverage')
  })
  it('the text has Hebrew', () => {
    expect(translate('he', INTCOV_NOTE)).not.toBe(INTCOV_NOTE)
  })
})
