import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LangProvider, translate } from './i18n'
import { LT_CRITERIA_V2 } from './ltCriteria'
import type { LtInputs } from './ltTypes'
import { SENSITIVITY_KEYS, waccSensitivity } from './ltSensitivity'
import { courseValue } from './ltValue'
import { demoInputs, demoMetrics } from './ltDemo'
import { screenAll } from './ltRules'
import ValueCard from '../components/longterm/ValueCard'

/** invest-summary frame 01-50: NVDA, EPS 11.93, g 35.14%, WACC 10.17%, exit P/E 45, price 762 → 1490.92, +95.66%. */
const NVDA = { price: 762, eps: 11.93, inputs: { asOf: '2024-04-20', ltgPct: 35.14, waccPct: 10.17, multiple: 45, urls: {} } as LtInputs }

describe('waccSensitivity: r ± 1 point, the exit P/E held', () => {
  const out = courseValue(NVDA)
  if (!out.ok) throw new Error('NVDA should compute')
  const v = out.value

  it('gives r − 1, r and r + 1 with the fair value and the margin of each (NVDA frame 01-50)', () => {
    const rows = waccSensitivity(v, 762, 30)
    expect(rows.map(r => r.waccPct)).toEqual([expect.closeTo(9.17, 6), expect.closeTo(10.17, 6), expect.closeTo(11.17, 6)])
    expect(rows.map(r => r.fair)).toEqual([expect.closeTo(1560.47, 1), expect.closeTo(1490.92, 1), expect.closeTo(1425.06, 1)])
    expect(rows.map(r => r.marginPct)).toEqual([expect.closeTo(104.79, 1), expect.closeTo(95.66, 1), expect.closeTo(87.02, 1)])
    expect(rows.map(r => r.base)).toEqual([false, true, false])
  })

  it('the middle row is the calculator’s own result, so the default does not change', () => {
    const mid = waccSensitivity(v, 762, 30)[1]
    expect(mid.fair).toBe(v.fair.mid)
    expect(mid.marginPct).toBe(v.marginPct.mid)
    expect(v.wacc).toBeCloseTo(0.1017, 10)
  })

  it('marks each row against the minimum margin', () => {
    expect(waccSensitivity(v, 762, 90).map(r => r.pass)).toEqual([true, true, false])
  })

  it('drops r − 1 when it would not be above zero', () => {
    const low = courseValue({ ...NVDA, inputs: { ...NVDA.inputs, waccPct: 0.5 } })
    if (!low.ok) throw new Error('should compute')
    expect(waccSensitivity(low.value, 762, 30).map(r => r.base)).toEqual([true, false])
  })
})

describe('ValueCard shows the r sensitivity', () => {
  it('a table with three rows next to the calculator, the middle one marked', () => {
    const outcome = courseValue(NVDA)
    const html = renderToStaticMarkup(createElement(LangProvider, null,
      createElement(ValueCard, { outcome, criteria: LT_CRITERIA_V2, price: 762, epsNote: null })))
    const table = html.slice(html.indexOf('lt-sens'))
    expect(html).toContain('lt-sens')
    expect([...table.matchAll(/<tr class="(base|)"/g)].map(m => m[1])).toEqual(['', 'base', ''])
  })

  it('every new text has Hebrew', () => {
    for (const k of SENSITIVITY_KEYS) expect(translate('he', k, { n: 1 })).not.toBe(translate('en', k, { n: 1 }))
  })
})

describe('information only: the rule screen does not change', () => {
  it('RuleResult[] for every demo stock is the same before and after the sensitivity is computed', () => {
    const today = '2026-12-21'
    const ms = Object.values(demoMetrics(today)), inputs = demoInputs(today)
    const before = structuredClone(screenAll(ms, LT_CRITERIA_V2, inputs, { today }).map(r => r.rules))
    for (const m of ms) {
      const out = courseValue({ price: m.price, eps: m.eps, inputs: inputs[m.s] })
      if (out.ok) waccSensitivity(out.value, m.price!, LT_CRITERIA_V2.value.minMarginPct)
    }
    const after = screenAll(ms, LT_CRITERIA_V2, inputs, { today }).map(r => r.rules)
    expect(after).toEqual(before)
    expect(after).toMatchSnapshot()
  })
})
