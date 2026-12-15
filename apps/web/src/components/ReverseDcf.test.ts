import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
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
  it('above 100% and below −100% are words, not numbers', () => {
    const en = (k: string) => k
    expect(strip(gText(1.7631, en))).toBe('above 100%')
    expect(strip(gText(-1, en))).toBe('not defined')
    expect(strip(gText(0.1816, en))).toBe('+18.2%')
  })
  it('every text has Hebrew', () => {
    for (const k of REVERSE_KEYS) expect(translate('he', k), k).not.toBe(k)
    for (const k of REVERSE_KEYS) expect(translate('he', k), k).toMatch(/[֐-׿]/)
  })
  it('in Hebrew every number sits in a left-to-right isolate', () => {
    const he = renderToStaticMarkup(createElement(LangProvider, null, createElement(ReverseDcf, { outcome: nvda(), price: 762, minMarginPct: 40, checkAt: 'mid' })))
    // The test renders in English (signedPct isolates only in Hebrew, which the browser check covers); "40%" and the
    // years carry their own isolate, so a Hebrew line cannot split "40" from "%".
    expect(he).toContain('Growth needed for a ⁦40%⁩ margin: +26.4%')
    expect(he).toContain('a year for ⁦5⁩ years · analysts: +35.1%')
    expect(translate('he', 'Growth needed for a {m} margin: {g}', { m: '⁦40%⁩', g: '⁦+26.4%⁩' })).toBe('הצמיחה הנדרשת למרווח ⁦40%⁩: ⁦+26.4%⁩')
  })
  it('StockTab shows it right under the implied %/year, from the calculator’s own result and price', () => {
    const src = readFileSync(new URL('./longterm/StockTab.tsx', import.meta.url), 'utf8')
    expect(src).toContain("import ReverseDcf from './ReverseDcf'")
    expect(src).toContain('<ImpliedHeadline outcome={outcome} />\n        <ReverseDcf outcome={outcome} price={px} minMarginPct={ctx.criteria.value.minMarginPct} checkAt={ctx.criteria.value.checkAt} sust={sustainProp(m?.gs)?.gs ?? null} hist={m?.lc ?? null} />')
  })
})
