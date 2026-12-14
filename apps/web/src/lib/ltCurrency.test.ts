import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LangProvider, translate } from './i18n'
import { LT_CRITERIA_V2 } from './ltCriteria'
import { CURRENCY_KEYS, gCurrencyWarning, gUsd } from './ltCurrency'
import { demoInputs, demoMetrics } from './ltDemo'
import { screenAll } from './ltRules'
import type { LtInputs } from './ltTypes'
import { courseValue } from './ltValue'
import ValueCard from '../components/longterm/ValueCard'

const TODAY = '2026-12-21'
const inputs: LtInputs = { asOf: '2024-04-20', ltgPct: 20, waccPct: 10, multiple: 20, urls: {} }

describe('gCurrencyWarning (Damodaran V-s8: g and r in one currency)', () => {
  it('shows for filings in another currency or a foreign filer, not for a US filer in USD', () => {
    expect(gCurrencyWarning({ cur: 'TWD', flags: ['non_usd'] })).toEqual({ cur: 'TWD' })
    expect(gCurrencyWarning({ cur: 'USD', flags: ['foreign_filer', 'adr_ratio_unknown'] })).toEqual({ cur: 'USD' })
    expect(gCurrencyWarning({ cur: 'USD', flags: [] })).toBeNull()
    expect(gCurrencyWarning(null)).toBeNull()
  })
})

describe('gUsd = (1 + g_local) × (1 + π_US) ÷ (1 + π_local) − 1', () => {
  it('g 20%, π_US 2%, π_local 5% → 16.57%', () => {
    expect(gUsd(0.2, 0.02, 0.05)).toBeCloseTo(0.165714, 6)
  })
  it('null without both inflation rates (no defaults)', () => {
    expect(gUsd(0.2, null, 0.05)).toBeNull()
    expect(gUsd(0.2, 0.02, null)).toBeNull()
    expect(gUsd(null, 0.02, 0.05)).toBeNull()
    expect(gUsd(0.2, 0.02, -1)).toBeNull()
  })
})

describe('ValueCard: the currency warning, information only', () => {
  const outcome = courseValue({ price: 100, eps: 5, inputs })
  const html = (cur: string, flags: string[]) => renderToStaticMarkup(createElement(LangProvider, null,
    createElement(ValueCard, { outcome, criteria: LT_CRITERIA_V2, price: 100, epsNote: null, inputs, currency: { cur, flags } })))

  it('shows for TWD and not for a US filer', () => {
    expect(html('TWD', ['non_usd'])).toContain('lt-cur')
    expect(html('USD', [])).not.toContain('lt-cur')
  })

  it('the inflation fields start empty, with no default: the "enter both" line shows, not a g in dollars', () => {
    const h = html('TWD', ['non_usd'])
    const fields = [...h.matchAll(/<input[^>]*>/g)].map(m => m[0]).filter(x => x.includes('inputMode') || x.includes('inputmode'))
    expect(fields).toHaveLength(2)
    for (const f of fields) expect(f).toMatch(/value=""/)
    expect(h).toContain('No inflation rate is filled in for you')
    expect(h).not.toContain('Information only: the calculator uses the g entered')
  })

  it('a foreign filer reporting in dollars gets its own wording', () => {
    const usd = html('USD', ['foreign_filer'])
    expect(usd).toContain('Foreign filer: the filings are in dollars, but the business may grow in a local currency.')
    expect(usd).not.toContain('The filings are in USD')
    expect(html('TWD', ['non_usd', 'foreign_filer'])).toContain('The filings are in TWD')
  })

  it('courseValue is the same with the warning and without it', () => {
    html('TWD', ['non_usd'])
    expect(courseValue({ price: 100, eps: 5, inputs })).toEqual(outcome)
  })

  it('RuleResult[] for every demo stock is the same before and after (snapshot)', () => {
    const ms = Object.values(demoMetrics(TODAY)), ins = demoInputs(TODAY)
    const before = structuredClone(screenAll(ms, LT_CRITERIA_V2, ins, { today: TODAY }).map(r => r.rules))
    for (const m of ms) html(m.cur === 'USD' ? 'TWD' : m.cur, [...m.flags, 'non_usd'])
    const after = screenAll(ms, LT_CRITERIA_V2, ins, { today: TODAY }).map(r => r.rules)
    expect(after).toEqual(before)
    expect(after).toMatchSnapshot()
  })

  it('every new text has Hebrew', () => {
    for (const k of CURRENCY_KEYS) expect(translate('he', k, { cur: 'TWD', g: '1%' })).not.toBe(translate('en', k, { cur: 'TWD', g: '1%' }))
  })
})
