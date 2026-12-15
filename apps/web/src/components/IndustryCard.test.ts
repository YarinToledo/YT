import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { LT_CRITERIA_V2 } from '../lib/ltCriteria'
import { demoInputs, demoMetrics } from '../lib/ltDemo'
import { FIN_RULE_IDS, INDUSTRY_KEYS, industryView } from '../lib/ltIndustryView'
import { screenAll } from '../lib/ltRules'
import type { LtIndustry } from '../lib/ltTypes'
import { courseValue, fairValue } from '../lib/ltValue'
import IndustryCard from './longterm/IndustryCard'
import { RuleEvidence } from './longterm/StockTab'

describe('industry tags change no rule (damodaran-additions-spec §ב: information only)', () => {
  it('RuleResult[] for every demo stock (snapshot written on origin/main 3bfc7c2 before this change)', () => {
    const today = '2026-12-21'
    expect(screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today }).map(r => [r.s, r.rules])).toMatchSnapshot()
  })
})

const today = '2026-12-21'
const ind = (o: Partial<LtIndustry> = {}): LtIndustry => ({
  v: 1, fin: null, cycAuto: false, roe: null, roeAvg: null, roeAvgN: 0, equity: null,
  epsNorm: null, nmAvg: null, epsNormN: 0, epsNormWhy: 'no_data', ...o,
})
const bank = ind({ fin: 'bank', roe: 0.12, roeAvg: 0.11, roeAvgN: 2, equity: 20e9 })
const cyc = ind({ cycAuto: true, epsNorm: 2, nmAvg: 0.2, epsNormN: 3, epsNormWhy: null })
const strip = (h: string) => h.replace(/[⁦-⁩]/g, '')
type Props = Parameters<typeof IndustryCard>[0]
const html = (p: Partial<Props>) =>
  strip(renderToStaticMarkup(createElement(LangProvider, null, createElement(IndustryCard, { ind: null, manualCyclical: undefined, cap: null, value: null, ...p }))))

describe('industryView (spec §ב.1, §ב.3 v5)', () => {
  it('cyclical: the manual mark wins and says so; else the automatic tag, "by industry"', () => {
    expect(industryView(cyc, undefined, 1e9).cyc).toEqual({ cyclical: true, src: 'auto' })
    expect(industryView(cyc, false, 1e9).cyc).toEqual({ cyclical: false, src: 'manual' })
    expect(industryView(ind(), true, 1e9).cyc).toEqual({ cyclical: true, src: 'manual' })
  })
  it('EPSnorm only under the cyclical tag: no tag → not shown; manual false with auto → not shown; manual true without auto → shown', () => {
    const quiet = ind({ epsNorm: 2, nmAvg: 0.2, epsNormN: 3, epsNormWhy: null })
    expect(industryView(quiet, undefined, 1e9).norm).toBeNull()
    expect(industryView(cyc, false, 1e9).norm).toBeNull()
    expect(industryView(quiet, true, 1e9).norm).toEqual({ shown: true, eps: 2, nmAvg: 0.2, n: 3 })
  })
  it('EPSnorm not shown: not profitable on average, fewer than 3 years, no data', () => {
    expect(industryView(ind({ cycAuto: true, nmAvg: -0.04, epsNormN: 3, epsNormWhy: 'not_profitable' }), undefined, 1e9).norm).toEqual({ shown: false, why: 'not_profitable' })
    expect(industryView(ind({ cycAuto: true, epsNormN: 1, epsNormWhy: 'few_years' }), undefined, 1e9).norm).toEqual({ shown: false, why: 'few_years' })
    expect(industryView(ind({ cycAuto: true }), undefined, 1e9).norm).toEqual({ shown: false, why: 'no_data' })
  })
  it('P/BV = cap ÷ equity, only for bank and insurance; null when either is missing', () => {
    expect(industryView(bank, undefined, 30e9).pbv).toBeCloseTo(1.5, 9)
    expect(industryView(bank, undefined, null).pbv).toBeNull()
    expect(industryView(ind({ fin: 'financial-other', equity: 20e9 }), undefined, 30e9).bankLike).toBe(false)
  })
  it('the note next to S9–S12 covers debt, OCF/NI, current and quick', () => {
    expect([...FIN_RULE_IDS].sort()).toEqual(['current', 'debt', 'ocfNi', 'quick'])
  })
})

describe('IndustryCard (spec §ב, information only)', () => {
  it('shows nothing for a stock with no tag', () => {
    expect(html({ ind: ind() })).toBe('')
    expect(html({ ind: null })).toBe('')
  })
  it('bank: the tag, ROE, the 2-year average marked "Damodaran: 5", P/BV, the justified P/BV only with a ke, Tier 1 not available', () => {
    const h = html({ ind: bank, cap: 30e9 })
    expect(h).toContain('Bank')
    expect(h).toContain('+12.0%')
    expect(h).toContain('+11.0%')
    expect(h).toContain('2 years; Damodaran: 5')
    expect(h).toContain('1.50×')
    expect(h).toContain('Justified P/BV')
    expect(h).toContain('Type a ke to compute it: there is no default.')
    expect(h).toContain('Tier 1')
    expect(h).toContain('Not available in the SEC data we read')
  })
  it('insurance and financial-other tags; financial-other shows no bank measures', () => {
    expect(html({ ind: ind({ fin: 'insurance', roe: 0.1, equity: 5e9 }), cap: 6e9 })).toContain('Insurance')
    const o = html({ ind: ind({ fin: 'financial-other' }) })
    expect(o).toContain('Financial, not a bank or an insurer')
    expect(o).not.toContain('P/BV')
  })
  it('cyclical by industry: the source, EPSnorm with its average net margin and years, and the value at EPSnorm (not in G2)', () => {
    const m = demoMetrics(today).ORBITL
    const o = courseValue({ price: m.price, eps: m.eps, inputs: demoInputs(today).ORBITL })
    if (!o.ok) throw new Error('demo ORBITL should compute')
    const v = o.value
    const h = html({ ind: cyc, value: v })
    expect(h).toContain('Cyclical')
    expect(h).toContain('by industry')
    expect(h).toContain('$2.00')
    expect(h).toContain('+20.0%')
    expect(h).toContain('3 fiscal years')
    expect(h).toContain(`$${fairValue(2, v.g, v.wacc, v.multiple.mid, v.years).toFixed(2)}`)
    expect(h).toContain('No rule reads it, and it is not part of G2.')
  })
  it('manual "not cyclical" over the automatic tag: says so and hides EPSnorm', () => {
    const h = html({ ind: cyc, manualCyclical: false })
    expect(h).toContain('Marked by hand: not cyclical')
    expect(h).not.toContain('$2.00')
  })
  it('the texts when EPSnorm is not shown', () => {
    expect(html({ ind: ind({ cycAuto: true, nmAvg: -0.04, epsNormN: 3, epsNormWhy: 'not_profitable' }) })).toContain('Not defined: the company is not profitable on average across the cycle.')
    expect(html({ ind: ind({ cycAuto: true, epsNormN: 1, epsNormWhy: 'few_years' }) })).toContain('Fewer than 3 years with material revenue.')
  })
  it('every text has Hebrew', () => {
    for (const k of INDUSTRY_KEYS) expect(translate('he', k), k).not.toBe(translate('en', k))
  })
})

describe('RuleEvidence: S9–S12 for banks and insurers (spec §ב.2)', () => {
  const row = screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today }).find(r => r.s === 'MERIDP')!
  const ev = (fin: LtIndustry['fin']) => renderToStaticMarkup(createElement(LangProvider, null, createElement(RuleEvidence, { row, draft: false, fin })))
  const NOTE = 'Not relevant for banks and insurers: debt is their raw material (Damodaran, LB-10).'
  it('a bank or an insurer gets the note on each of S9–S12; the result is unchanged', () => {
    const n = row.rules.filter(r => FIN_RULE_IDS.includes(r.id)).length
    expect(n).toBe(4)
    expect(ev('bank').split(NOTE).length - 1).toBe(n)
    expect(ev('insurance').split(NOTE).length - 1).toBe(n)
  })
  it('no note for financial-other or no tag', () => {
    expect(ev('financial-other')).not.toContain(NOTE)
    expect(ev(null)).not.toContain(NOTE)
  })
})

describe('StockTab shows IndustryCard and passes fin to RuleEvidence', () => {
  it('wired in the stock tab', () => {
    const src = readFileSync(new URL('./longterm/StockTab.tsx', import.meta.url), 'utf8')
    expect(src).toContain('<IndustryCard ind={m?.ind ?? null} manualCyclical={inputs?.checklist?.cyclical} cap={m?.cap ?? null} value={outcome.ok ? outcome.value : null} />')
    expect(src).toContain('fin={m?.ind?.fin ?? null}')
  })
})
