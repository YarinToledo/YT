import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { analystCounts, analystLine } from './analystCounts'
import { translate } from './i18n'

const he = (s: string, v?: Record<string, string | number>) => translate('he', s, v)

describe('analyst rating as plain counts (Yarin, 18.12)', () => {
  it('merges strong buy into buyers and strong sell into sellers', () => {
    expect(analystCounts({ strongBuy: 4, buy: 8, hold: 5, sell: 1, strongSell: 0 }))
      .toEqual({ buyers: 12, holders: 5, sellers: 1 })
  })
  it('a missing count stays missing, never 0', () => {
    const c = analystCounts({ strongBuy: 2, buy: null, hold: 3, sell: undefined, strongSell: 1 } as never)
    expect(c).toEqual({ buyers: null, holders: 3, sellers: null })
  })
  it('reads as one Hebrew line of counts', () => {
    expect(analystLine({ buyers: 12, holders: 5, sellers: 1 }, he)).toBe('12 קונים, 5 מחזיקים, 1 מוכר')
    expect(analystLine({ buyers: 1, holders: 0, sellers: 3 }, he)).toBe('1 קונה, 0 מחזיקים, 3 מוכרים')
    expect(analystLine({ buyers: null, holders: 2, sellers: null }, he)).toBe('קונים: חסר, 2 מחזיקים, מוכרים: חסר')
    expect(he('Analyst rating')).toBe('דירוג אנליסטים')
    expect(he('Missing')).toBe('חסר')
  })
  it('the screen has no consensus line and nothing bold about the rating', () => {
    const src = readFileSync(new URL('../components/analyze/StockOutlook.tsx', import.meta.url), 'utf8')
    const block = src.slice(src.indexOf("t('Analyst rating')"), src.indexOf("t('Company outlook from filings')"))
    expect(block).not.toBe('')
    expect(block).not.toContain('<strong>')
    expect(block).not.toContain('consensus')
    expect(block).not.toContain('GRADE_LABEL')
    expect(src).not.toContain("t('Analyst consensus')")
  })
})
