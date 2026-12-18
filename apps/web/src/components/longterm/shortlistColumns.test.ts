import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { translate } from '../../lib/i18n'
import { MISSING, shortlistCells } from './ShortlistTab'

const src = readFileSync(new URL('./ShortlistTab.tsx', import.meta.url), 'utf8')

describe('shortlist columns from lt_metrics (18.12)', () => {
  it('shows a null value as Missing, never as 0', () => {
    const c = shortlistCells({ sector: null, price: null, day: null, revY: null, epsY: null, nm: null, roe: null, debtCap: null })
    for (const k of ['sector', 'price', 'revY', 'epsY', 'nm', 'roe', 'debtCap'] as const) expect(c[k]).toBe(MISSING)
    expect(translate('he', MISSING)).toBe('חסר')
  })

  it('shows a real 0 as 0, not as Missing', () => {
    const c = shortlistCells({ sector: 'Energy', price: 12.5, day: '2026-12-17', revY: 0, epsY: -0.123, nm: 0.25, roe: 0, debtCap: 0.4 })
    expect(c.sector).toBe('Energy')
    expect(c.price).toContain('12.50')
    expect(c.day).toBe('2026-12-17')
    expect(c.revY).toContain('0.0%')
    expect(c.epsY).toContain('-12.3%')
    expect(c.nm).toContain('25.0%')
    expect(c.roe).toContain('0.0%')
    expect(c.debtCap).toContain('40.0%')
  })

  it('has a column for every field, and the extra ones fold away on a phone', () => {
    for (const h of ['Sector', 'Price', 'Revenue growth (yr)', 'EPS growth (yr)', 'Net margin', 'ROE', 'Debt ÷ market cap']) {
      expect(src).toContain(`'${h}'`)
      expect(translate('he', h)).not.toBe(h)
    }
    expect(src).toMatch(/lt-more/)
    expect(src).toMatch(/aria-expanded=\{open\}/)
  })
})

describe('setup buttons stay (Yarin, 18.12)', () => {
  it('keeps "Check the setup" and "Build a batch now" with the setup card', () => {
    expect(src).toContain('runSetupCheck')
    expect(src).toContain('runBuild')
    expect(src).toContain("t('Check the setup')")
    expect(src).toContain("t('Build a batch now')")
    expect(src).toMatch(/function Setup\(/)
  })
})
