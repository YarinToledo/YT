import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { courseValue, type ValueOutcome } from '../lib/ltValue'
import type { LtInputs, LtSustain } from '../lib/ltTypes'
import type { RevenueHistory } from '../lib/ltScenarios'
import ReverseDcf, { REVERSE_KEYS, gText } from './longterm/ReverseDcf'

const strip = (h: string) => h.replace(/[⁦-⁩]/g, '')
const nvda = (inputs: Partial<LtInputs> = {}): ValueOutcome =>
  courseValue({ price: 762, eps: 11.93, inputs: { ltgPct: 35.14, waccPct: 10.17, multiple: 45, ...inputs } as LtInputs })
const html = (outcome: ValueOutcome | null, price: number | null = 762, x: { sust?: LtSustain | null; hist?: RevenueHistory | null } = {}) =>
  strip(renderToStaticMarkup(createElement(LangProvider, null, createElement(ReverseDcf, { outcome, price, minMarginPct: 40, checkAt: 'mid', ...x }))))

describe('ReverseDcf: the growth today’s price implies (research’s spec, feature #7)', () => {
  it('the main line: g₀ per year for five years, next to the analysts’ g', () => {
    const h = html(nvda())
    expect(h).toContain('Growth implied by today’s price')
    expect(h).toContain('<b class="lt-implied-num" dir="ltr">+18.2%</b>')
    expect(h).toContain('a year for 5 years · analysts: +35.1%')
  })
  it('the second line: the growth needed for the 40% margin', () => {
    expect(html(nvda())).toContain('Growth needed for a 40% margin: +26.4%')
  })
  it('marked information only, with what it is and what it is not', () => {
    const h = html(nvda())
    expect(h).toContain('<span class="lt-info-chip">Information only</span>')
    expect(h).toContain('One input solved, the rest held fixed (Damodaran)')
    expect(h).toContain('not from the lessons, not a forecast')
  })
  it('no exit P/E line (it waits for decision B2)', () => {
    expect(html(nvda())).not.toMatch(/exit P\/E implied|implied exit/i)
  })
  it('the range across the exit multiples, only when they differ', () => {
    expect(html(nvda())).not.toContain('across the exit multiples')
    const range = courseValue({ price: 762, eps: 762 / 58, inputs: { ltgPct: 35.14, waccPct: 10.17, fy1: { avg: 762 / 30, analysts: 20, basis: 'gaap' } } as LtInputs })
    expect(html(range)).toContain('+10.2% to +25.7% across the exit multiples')
  })
  it('not shown when the calculator cannot run (no analysts’ g, no price): ImpliedHeadline already says what is missing', () => {
    expect(html(nvda({ ltgPct: undefined }))).toBe('')
    expect(html(null)).toBe('')
    expect(html(nvda(), null)).toBe('')
    expect(html(nvda(), 0)).toBe('')
  })
  it('the marks use only the thresholds that exist: what the company can fund, the revenue history, a fall', () => {
    const s = { gSust: 0.15, gSustMax: null } as LtSustain
    expect(html(nvda(), 762, { sust: s })).toContain('The price already assumes growth above what the company can fund (+15.0%).')
    expect(html(nvda(), 762, { sust: { gSust: null, gSustMax: 0.12 } as LtSustain })).toContain('above the upper bound of what the company can fund (+12.0%)')
    expect(html(nvda(), 762, { hist: { gUse: 0.10, gBasis: '5y' } })).toContain('The price assumes growth above the revenue history (+10.0%, by revenue growth over 5 fiscal years).')
    const fall = courseValue({ price: 15, eps: 2, inputs: { ltgPct: 5, waccPct: 10, multiple: 15 } as LtInputs })
    expect(html(fall, 15)).toContain('The price assumes falling earnings.')
    expect(html(nvda())).not.toContain('lt-reverse-flags')
  })
  it('no green or red on g₀ and no cheap or expensive', () => {
    const h = html(nvda(), 762, { sust: { gSust: 0.15 } as LtSustain })
    expect(h).not.toMatch(/positive|negative|cheap|expensive/i)
  })
  it('above 100% and below −100% are words, not numbers; 100% itself is still a number', () => {
    const en = (k: string) => k
    expect(strip(gText(1.0001, en))).toBe('above 100%')
    expect(strip(gText(1, en))).toBe('+100.0%')
    expect(strip(gText(-1, en))).toBe('not defined')
    expect(strip(gText(-0.9999, en))).toBe('−100.0%')
    expect(strip(gText(0.1816, en))).toBe('+18.2%')
  })
  it('the word forms sit in a first-strong isolate, so a Hebrew word keeps its order inside the left-to-right number', () => {
    const he = (k: string) => translate('he', k)
    expect(gText(1.0001, he)).toBe('\u2068מעל 100%\u2069')
    expect(gText(-1, he)).toBe('\u2068לא מוגדר\u2069')
  })
  it('years from the calculator: the line says 7 when it uses 7', () => {
    const v7 = courseValue({ price: 762, eps: 11.93, inputs: { ltgPct: 35.14, waccPct: 10.17, multiple: 45 } as LtInputs }, { years: 7 })
    expect(html(v7)).toContain('a year for 7 years')
  })
  it('checkAt picks the main number: low shows the low multiple’s g₀, high the high one’s', () => {
    const range = courseValue({ price: 762, eps: 762 / 58, inputs: { ltgPct: 35.14, waccPct: 10.17, fy1: { avg: 762 / 30, analysts: 20, basis: 'gaap' } } as LtInputs })
    const at = (checkAt: 'low' | 'high') => strip(renderToStaticMarkup(createElement(LangProvider, null, createElement(ReverseDcf, { outcome: range, price: 762, minMarginPct: 40, checkAt, hist: { gUse: 0.15, gBasis: '5y' } }))))
    expect(at('low')).toContain('<b class="lt-implied-num" dir="ltr">+25.7%</b>')
    expect(at('low')).toContain('above the revenue history')
    expect(at('high')).toContain('<b class="lt-implied-num" dir="ltr">+10.2%</b>')
    expect(at('high')).not.toContain('above the revenue history')
  })
  it('every text has Hebrew', () => {
    for (const k of REVERSE_KEYS) expect(translate('he', k), k).not.toBe(k)
    for (const k of REVERSE_KEYS) expect(translate('he', k), k).toMatch(/[֐-׿]/)
  })
  it('StockTab shows it right under the implied %/year, from the calculator’s own result and price', () => {
    const src = readFileSync(new URL('./longterm/StockTab.tsx', import.meta.url), 'utf8')
    expect(src).toContain("import ReverseDcf from './ReverseDcf'")
    expect(src).toContain('<ImpliedHeadline outcome={outcome} />\n        <ReverseDcf outcome={outcome} price={px} minMarginPct={ctx.criteria.value.minMarginPct} checkAt={ctx.criteria.value.checkAt} sust={sustainProp(m?.gs)?.gs ?? null} hist={m?.lc ?? null} />')
  })
})

// Rendered in Hebrew (the language is read when i18n loads, so fresh modules with a stubbed localStorage).
describe('ReverseDcf in Hebrew: every number and word form in its own isolate (qa on #117)', () => {
  const renderHe = async (o: { e: number; p: number; ltg: number; m: number }) => {
    vi.stubGlobal('localStorage', { getItem: () => 'he', setItem: () => {} })
    vi.resetModules()
    const i18n = await import('../lib/i18n')
    const lv = await import('../lib/ltValue')
    const { default: R } = await import('./longterm/ReverseDcf')
    const out = renderToStaticMarkup(createElement(i18n.LangProvider, null, createElement(R, {
      outcome: lv.courseValue({ price: o.p, eps: o.e, inputs: { ltgPct: o.ltg, waccPct: 10, multiple: o.m } as LtInputs }), price: o.p, minMarginPct: 40, checkAt: 'mid' })))
    vi.unstubAllGlobals()
    return out
  }
  it('NVDA: the numbers are isolated left to right', async () => {
    const h = await renderHe({ e: 11.93, p: 762, ltg: 35.14, m: 45 })
    expect(h).toContain('צמיחה גלומה במחיר של היום')
    expect(h).toContain('<b class="lt-implied-num" dir="ltr">\u2066+18.0%\u2069</b>')
    expect(h).toContain('הצמיחה הנדרשת למרווח \u206640%\u2069: \u2066+26.2%\u2069')
    expect(h).toContain('האנליסטים: \u2066+35.1%\u2069')
    // The years carry their own isolate too (qa on #117: this mutation survived).
    expect(h).toContain('ל־\u20665\u2069 שנים')
    // The label is a Term: its "?" opens the implied growth definition, in Hebrew.
    expect(h).toContain('<span class="term">צמיחה גלומה במחיר של היום<button type="button" class="term-q" aria-expanded="false"')
    expect(h).toContain('aria-label="מה זה צמיחה גלומה במחיר של היום?"')
  })
  it('above 100%: the Hebrew words keep their order inside the number and in the g₄₀ line', async () => {
    // E 0.05, P 100, M 20, r 10%: g₀ 176%.
    const h = await renderHe({ e: 0.05, p: 100, ltg: 10, m: 20 })
    expect(h).toContain('<b class="lt-implied-num" dir="ltr">\u2068מעל 100%\u2069</b>')
    expect(h).toContain('הצמיחה הנדרשת למרווח \u206640%\u2069: \u2068מעל 100%\u2069')
  })
})
