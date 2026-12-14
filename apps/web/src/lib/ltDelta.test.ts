import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LangProvider, translate } from './i18n'
import { DELTA_KEYS, deltaExposure } from './ltDelta'
import DeltaExposure from '../components/longterm/DeltaExposure'

describe('deltaExposure = delta × 100 × contracts × spot (Damodaran F-s9: a call is delta shares plus a loan)', () => {
  it('a long call: 0.6 × 100 × 2 × $50 = 120 shares, $6,000, 6% of a $100,000 portfolio', () => {
    expect(deltaExposure({ kind: 'call', side: 'long', delta: 0.6, contracts: 2, spot: 50, portfolio: 100_000 }))
      .toEqual({ shares: 120, dollars: 6000, pctOfPortfolio: 6 })
  })
  it('no portfolio value: no percent', () => {
    expect(deltaExposure({ kind: 'call', side: 'long', delta: 0.6, contracts: 2, spot: 50, portfolio: 0 })?.pctOfPortfolio).toBeNull()
  })
  it('empty delta: nothing (no default delta)', () => {
    expect(deltaExposure({ kind: 'call', side: 'long', delta: null, contracts: 2, spot: 50, portfolio: 100_000 })).toBeNull()
  })
  it('a delta outside its kind’s range is refused: a call 0…1, a put −1…0', () => {
    expect(deltaExposure({ kind: 'call', side: 'long', delta: 1.5, contracts: 1, spot: 50, portfolio: 0 })).toBeNull()
    expect(deltaExposure({ kind: 'call', side: 'long', delta: -0.3, contracts: 1, spot: 50, portfolio: 0 })).toBeNull()
    expect(deltaExposure({ kind: 'put', side: 'long', delta: 0.3, contracts: 1, spot: 50, portfolio: 0 })).toBeNull()
    expect(deltaExposure({ kind: 'put', side: 'long', delta: -0.4, contracts: 1, spot: 50, portfolio: 0 })?.shares).toBeCloseTo(-40, 10)
  })
  it('a written option has the opposite exposure', () => {
    expect(deltaExposure({ kind: 'call', side: 'short', delta: 0.5, contracts: 1, spot: 20, portfolio: 0 })?.dollars).toBeCloseTo(-1000, 10)
  })
  it('no spot or no contracts: nothing', () => {
    expect(deltaExposure({ kind: 'call', side: 'long', delta: 0.5, contracts: 1, spot: null, portfolio: 0 })).toBeNull()
    expect(deltaExposure({ kind: 'call', side: 'long', delta: 0.5, contracts: 0, spot: 20, portfolio: 0 })).toBeNull()
  })
})

describe('DeltaExposure', () => {
  const html = (x: Parameters<typeof deltaExposure>[0]) => renderToStaticMarkup(createElement(LangProvider, null, createElement(DeltaExposure, { x })))
  it('shows shares, dollars and the portfolio share', () => {
    const h = html({ kind: 'call', side: 'long', delta: 0.6, contracts: 2, spot: 50, portfolio: 100_000 }).replace(/[⁦-⁩]/g, '')
    expect(h).toContain('lt-delta')
    expect(h).toContain('120')
    expect(h).toContain('$6,000')
    expect(h).toContain('6.0%')
  })
  it('shows nothing when the delta is empty', () => {
    expect(html({ kind: 'call', side: 'long', delta: null, contracts: 2, spot: 50, portfolio: 100_000 })).toBe('')
  })
  it('every new text has Hebrew', () => {
    for (const k of DELTA_KEYS) expect(translate('he', k, { n: '1', d: '$1', p: '1%' })).not.toBe(translate('en', k, { n: '1', d: '$1', p: '1%' }))
  })
})
