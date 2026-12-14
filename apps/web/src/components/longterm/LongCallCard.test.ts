import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../../lib/i18n'
import { LT_CRITERIA_V2 } from '../../lib/ltCriteria'
import { DELTA_KEYS, type DeltaInput } from '../../lib/ltDelta'
import DeltaExposure from './DeltaExposure'
import { LongCallCard } from './PlanTab'

const wrap = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(LangProvider, null, el))

describe('LongCallCard opens with an empty delta (qa on #60)', () => {
  const ctx = { criteria: LT_CRITERIA_V2, today: '2026-12-21', screen: [], data: { metrics: [] }, facts: {}, inputs: [] } as never
  const html = wrap(createElement(LongCallCard, { ctx, px: {}, portfolio: 100_000, optionsPct: 20 }))
  it('the delta field is there and empty', () => {
    expect(html).toMatch(/<input[^>]*id="lt-call-delta"[^>]*value=""/)
  })
  it('no exposure is shown', () => {
    expect(html).not.toContain('lt-delta')
  })
})

describe('DeltaExposure wording and direction', () => {
  const html = (x: DeltaInput, premium: number | null = null) => wrap(createElement(DeltaExposure, { x, premium }))
  it('a written call shows a minus sign before the shares, inside one left-to-right isolate', () => {
    const h = html({ kind: 'call', side: 'short', delta: 0.5, contracts: 1, spot: 20, portfolio: 0 })
    expect(h).toContain('\u2066\u2212\u206050\u2069')
    // the word joiner keeps the sign on the same line as the amount on a narrow screen
    expect(h).toContain('\u2066\u2212\u2060$1,000.00\u2069')
    expect(h).not.toMatch(/50-/)
  })
  it('the exposure names the portfolio base, beside the premium’s share of the same base', () => {
    const h = html({ kind: 'call', side: 'long', delta: 0.6, contracts: 2, spot: 50, portfolio: 100_000 }, 4).replace(/[\u2066-\u2069]/g, '')
    expect(h).toContain('Exposure = 6.0% of the portfolio base ($100,000.00)')
    expect(h).toContain('Premium paid = 0.8% of the base') // 4 × 100 × 2 = $800
  })
  it('no premium: no premium line', () => {
    const h = html({ kind: 'call', side: 'long', delta: 0.6, contracts: 2, spot: 50, portfolio: 100_000 })
    expect(h).not.toContain('Premium paid')
  })
  it('every text has Hebrew', () => {
    const v = { n: '1', d: '$1', p: '1%', base: '$1', q: '1%' }
    for (const k of DELTA_KEYS) expect(translate('he', k, v)).not.toBe(translate('en', k, v))
  })
})
