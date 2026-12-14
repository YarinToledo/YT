import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { LT_CRITERIA_V2 } from '../lib/ltCriteria'
import { demoInputs, demoMetrics } from '../lib/ltDemo'
import { screenAll } from '../lib/ltRules'
import { courseValue, type ValueOutcome } from '../lib/ltValue'
import ImpliedHeadline, { IMPLIED_KEYS } from './longterm/ImpliedHeadline'

const wrap = (outcome: ValueOutcome | null) => renderToStaticMarkup(createElement(LangProvider, null, createElement(ImpliedHeadline, { outcome })))
const strip = (h: string) => h.replace(/[\u2066-\u2069]/g, '')
const today = '2026-12-21'
const orbitl = () => { const m = demoMetrics(today).ORBITL; return courseValue({ price: m.price, eps: m.eps, inputs: demoInputs(today).ORBITL }) }

describe('ImpliedHeadline (site goal 3)', () => {
  it('leads with the middle implied %/year at today’s price, the same number as the calculator tile', () => {
    const o = orbitl()
    if (!o.ok) throw new Error('demo ORBITL should compute')
    const h = strip(wrap(o))
    expect(h).toContain('Implied %/year at today’s price')
    expect(h).toContain(`<b class="lt-implied-num" dir="ltr">+${o.value.annualPct.mid.toFixed(1)}%</b>`)
  })
  it('shows the range across the exit multiples, low to high', () => {
    const o = orbitl()
    if (!o.ok) throw new Error('demo ORBITL should compute')
    const [a, b] = [o.value.annualPct.low, o.value.annualPct.high].sort((x, y) => x - y)
    const fmt = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)}%`
    expect(strip(wrap(o))).toContain(`${fmt(a)} to ${fmt(b)} across the exit multiples`)
  })
  it('says what it is: a price return from the calculator, not a forecast, no dividends', () => {
    expect(wrap(orbitl())).toContain('not a forecast')
    expect(wrap(orbitl())).toContain('no dividends')
  })
  it('when the calculator cannot run, it says not computed and shows no number', () => {
    const h = wrap({ ok: false, missing: ['price'] } as ValueOutcome)
    expect(h).toContain('Not computed')
    expect(h).not.toContain('lt-implied-num')
    expect(wrap(null)).toContain('Not computed')
  })
  it('every text has Hebrew', () => {
    for (const k of IMPLIED_KEYS) expect(translate('he', k), k).not.toBe(translate('en', k))
  })
})

describe('information only: the rule screen matches main', () => {
  it('RuleResult[] for every demo stock (snapshot written on origin/main e8dda17 before this change)', () => {
    const today = '2026-12-21'
    expect(screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today }).map(r => [r.s, r.rules])).toMatchSnapshot()
  })
})
