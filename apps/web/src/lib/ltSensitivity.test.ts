import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LangProvider, translate } from './i18n'
import { LT_CRITERIA_V2 } from './ltCriteria'
import type { LtInputs } from './ltTypes'
import { SENSITIVITY_KEYS, waccSensitivity } from './ltSensitivity'
import { courseValue, fairValue } from './ltValue'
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
    for (const m of ms) {
      const out = courseValue({ price: m.price, eps: m.eps, inputs: inputs[m.s] })
      if (out.ok) waccSensitivity(out.value, m.price!, LT_CRITERIA_V2.value.minMarginPct)
    }
    // Compared with the snapshot committed on main (#55), not with a "before" taken in the same code: run with CI=true
    // so a missing or changed snapshot fails instead of being written.
    expect(screenAll(ms, LT_CRITERIA_V2, inputs, { today }).map(r => r.rules)).toMatchSnapshot()
  })
})

describe('the table follows value.checkAt (the multiple the calculator’s chip checks)', () => {
  // trailing 762 ÷ 11.93 = 63.9 and forward 762 ÷ 20 = 38.1, so low, middle and high differ.
  const est = { label: 'FY1', periodEnd: '2025-01-31', low: 19, avg: 20, high: 21, analysts: 30, basis: 'gaap' as const }
  const out = courseValue({ price: 762, eps: 11.93, inputs: { asOf: '2024-04-20', ltgPct: 35.14, waccPct: 10.17, urls: {}, fy1: est } as LtInputs })
  if (!out.ok) throw new Error('should compute')
  const v = out.value

  it('the fixture has three different multiples', () => {
    expect(new Set([v.multiple.low, v.multiple.mid, v.multiple.high]).size).toBe(3)
  })

  it.each(['low', 'mid', 'high'] as const)('checkAt %s: the middle row is that column, the others move r at that multiple', at => {
    const rows = waccSensitivity(v, 762, 40, at)
    expect(rows[1]).toMatchObject({ fair: v.fair[at], marginPct: v.marginPct[at], base: true })
    expect(rows[0].fair).toBeCloseTo(fairValue(v.eps, v.g, v.wacc - 0.01, v.multiple[at], v.years), 8)
    expect(rows[2].fair).toBeCloseTo(fairValue(v.eps, v.g, v.wacc + 0.01, v.multiple[at], v.years), 8)
  })

  it('the default is the middle, and it is not the high column', () => {
    expect(waccSensitivity(v, 762, 40)[1].fair).toBe(v.fair.mid)
    expect(waccSensitivity(v, 762, 40)[1].fair).not.toBe(v.fair.high)
  })

  it('a margin exactly at the minimum passes, a hair above it does not (middle and side rows)', () => {
    const m = v.marginPct.mid
    expect(waccSensitivity(v, 762, m)[1].pass).toBe(true)
    expect(waccSensitivity(v, 762, m + 0.001)[1].pass).toBe(false)
    const side = waccSensitivity(v, 762, 40)[2].marginPct
    expect(waccSensitivity(v, 762, side)[2].pass).toBe(true)
    expect(waccSensitivity(v, 762, side + 0.001)[2].pass).toBe(false)
  })

  it('ValueCard names the exit P/E the table uses', () => {
    const crit = { ...LT_CRITERIA_V2, value: { ...LT_CRITERIA_V2.value, checkAt: 'high' as const } }
    const html = renderToStaticMarkup(createElement(LangProvider, null,
      createElement(ValueCard, { outcome: out, criteria: crit, price: 762, epsNote: null })))
    const cap = html.slice(html.indexOf('<caption>'), html.indexOf('</caption>'))
    expect(cap).toContain(v.multiple.high.toFixed(1))
    const base = html.slice(html.indexOf('<tr class="base">'))
    expect(base.slice(0, base.indexOf('</tr>'))).toContain(Math.round(v.fair.high).toLocaleString('en-US'))
  })
})
