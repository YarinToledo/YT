import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { LT_CRITERIA_V2 } from '../lib/ltCriteria'
import { demoInputs, demoMetrics } from '../lib/ltDemo'
import { FIN_RULE_IDS, INDUSTRY_KEYS, industryView, justifiedView } from '../lib/ltIndustryView'
import { screenAll } from '../lib/ltRules'
import type { LtIndustry } from '../lib/ltTypes'
import { courseValue, fairValue } from '../lib/ltValue'
import IndustryCard, { JustifiedCell } from './longterm/IndustryCard'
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
  strip(renderToStaticMarkup(createElement(LangProvider, null, createElement(IndustryCard, { ind: null, manualCyclical: undefined, cap: null, cur: 'USD', value: null, ...p }))))

describe('industryView (spec §ב.1, §ב.3 v5)', () => {
  it('cyclical: the manual mark wins and says so; else the automatic tag, "by industry"', () => {
    expect(industryView(cyc, undefined, 1e9, 'USD').cyc).toEqual({ cyclical: true, src: 'auto' })
    expect(industryView(cyc, false, 1e9, 'USD').cyc).toEqual({ cyclical: false, src: 'manual' })
    expect(industryView(ind(), true, 1e9, 'USD').cyc).toEqual({ cyclical: true, src: 'manual' })
  })
  it('EPSnorm only under the cyclical tag: no tag → not shown; manual false with auto → not shown; manual true without auto → shown', () => {
    const quiet = ind({ epsNorm: 2, nmAvg: 0.2, epsNormN: 3, epsNormWhy: null })
    expect(industryView(quiet, undefined, 1e9, 'USD').norm).toBeNull()
    expect(industryView(cyc, false, 1e9, 'USD').norm).toBeNull()
    expect(industryView(quiet, true, 1e9, 'USD').norm).toEqual({ shown: true, eps: 2, nmAvg: 0.2, n: 3 })
  })
  it('EPSnorm not shown: not profitable on average, fewer than 3 years, no data', () => {
    expect(industryView(ind({ cycAuto: true, nmAvg: -0.04, epsNormN: 3, epsNormWhy: 'not_profitable' }), undefined, 1e9, 'USD').norm).toEqual({ shown: false, why: 'not_profitable' })
    expect(industryView(ind({ cycAuto: true, epsNormN: 1, epsNormWhy: 'few_years' }), undefined, 1e9, 'USD').norm).toEqual({ shown: false, why: 'few_years' })
    expect(industryView(ind({ cycAuto: true }), undefined, 1e9, 'USD').norm).toEqual({ shown: false, why: 'no_data' })
  })
  it('P/BV = cap ÷ equity, only for bank and insurance; null when either is missing', () => {
    expect(industryView(bank, undefined, 30e9, 'USD').pbv).toBeCloseTo(1.5, 9)
    expect(industryView(bank, undefined, null, 'USD').pbv).toBeNull()
    expect(industryView(ind({ fin: 'financial-other', equity: 20e9 }), undefined, 30e9, 'USD').bankLike).toBe(false)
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

describe('justified P/BV: no default ke, ke above g, USD only (qa on #86)', () => {
  const m = demoMetrics(today).ORBITL
  const o = courseValue({ price: m.price, eps: m.eps, inputs: demoInputs(today).ORBITL })
  if (!o.ok) throw new Error('demo ORBITL should compute')
  const v5 = { ...o.value, g: 0.05 }
  const justDd = (h: string) => /Justified P\/BV.*?<dd>(.*?)<\/dd>/.exec(h)?.[1] ?? ''
  it('a bank with g 5% and an empty ke field: "Type a ke", no ×; the field starts empty (catches a default ke of 10%)', () => {
    const h = html({ ind: bank, cap: 30e9, value: v5 })
    expect(justDd(h)).toContain('Type a ke to compute it: there is no default.')
    expect(justDd(h)).not.toContain('×')
    expect(h).toMatch(/<input id="lt-ind-ke"[^>]*value=""/)
  })
  it('justifiedView: empty → no value; ke ≤ g → "ke must be above g"; ke above g → (ROE − g) ÷ (ke − g)', () => {
    expect(justifiedView(0.12, 0.05, '')).toEqual({ kind: 'empty' })
    expect(justifiedView(0.12, 0.05, '   ')).toEqual({ kind: 'empty' })
    expect(justifiedView(0.12, 0.05, '5')).toEqual({ kind: 'low' })
    expect(justifiedView(0.12, 0.05, '4')).toEqual({ kind: 'low' })
    const r = justifiedView(0.12, 0.05, '10')
    expect(r.kind).toBe('value')
    if (r.kind === 'value') expect(r.x).toBeCloseTo((0.12 - 0.05) / (0.10 - 0.05), 9)
    expect(justifiedView(0.12, 0.05, '9,5').kind).toBe('value')
    expect(justifiedView(0.12, 0.05, 'abc')).toEqual({ kind: 'bad' })
    expect(justifiedView(0.12, null, '10')).toEqual({ kind: 'empty' })
  })
  it('the card computes the justified P/BV through justifiedView', () => {
    const src = readFileSync(new URL('./longterm/IndustryCard.tsx', import.meta.url), 'utf8')
    expect(src).toContain('justifiedView(v.roe, g, ke)')
  })
  it('P/BV only when the filings are in USD; otherwise "not available (different reporting currency)"', () => {
    expect(industryView(bank, undefined, 30e9, 'USD').pbv).toBeCloseTo(1.5, 9)
    const eur = industryView(bank, undefined, 30e9, 'EUR')
    expect(eur.pbv).toBeNull()
    expect(eur.pbvWhy).toBe('currency')
    const h = html({ ind: bank, cap: 30e9, cur: 'EUR' })
    expect(h).toContain('Not available (different reporting currency)')
    expect(h).not.toContain('1.50×')
  })
  it('the ke field is dir="ltr"', () => {
    expect(html({ ind: bank, cap: 30e9 })).toMatch(/<input id="lt-ind-ke"[^>]*dir="ltr"/)
  })
})

describe('IndustryCard notes (qa on #87)', () => {
  const cell = (j: Parameters<typeof JustifiedCell>[0]['just']) => strip(renderToStaticMarkup(createElement(LangProvider, null, createElement(JustifiedCell, { just: j }))))
  it('the justified P/BV cell renders each state: the keLow text, the number hint, the ke hint, the value', () => {
    expect(cell({ kind: 'low' })).toBe('<span class="subtle">ke must be above g.</span>')
    expect(cell({ kind: 'bad' })).toContain('Type ke as a number, in percent.')
    expect(cell({ kind: 'empty' })).toContain('Type a ke to compute it: there is no default.')
    expect(cell({ kind: 'value', x: 1.4 })).toBe('1.40×')
  })
  it('the card renders the justified P/BV through JustifiedCell', () => {
    const src = readFileSync(new URL('./longterm/IndustryCard.tsx', import.meta.url), 'utf8')
    expect(src).toContain('<JustifiedCell just={just} />')
  })
  it('ke typed with a % sign: "10%" and "10 %" are 10%', () => {
    const r = justifiedView(0.12, 0.05, '10%')
    expect(r.kind).toBe('value')
    if (r.kind === 'value') expect(r.x).toBeCloseTo((0.12 - 0.05) / (0.10 - 0.05), 9)
    expect(justifiedView(0.12, 0.05, '10 %')).toEqual(r)
    expect(justifiedView(0.12, 0.05, '5%')).toEqual({ kind: 'low' })
    expect(justifiedView(0.12, 0.05, '%')).toEqual({ kind: 'bad' })
  })
  it('a foreign filer (20-F / 40-F) reporting in USD: P/BV is not computed, with the reason instead of "—"', () => {
    const v = industryView(bank, undefined, null, 'USD', ['foreign_filer', 'adr_ratio_unknown'])
    expect(v.pbv).toBeNull()
    expect(v.pbvWhy).toBe('adr')
    expect(industryView(bank, undefined, 30e9, 'EUR', ['foreign_filer']).pbvWhy).toBe('currency')
    expect(industryView(bank, undefined, 30e9, 'USD', []).pbvWhy).toBeNull()
    const h = html({ ind: bank, cap: null, flags: ['foreign_filer'] })
    expect(h).toContain('Not available: a foreign filer (20-F or 40-F) whose ADS ratio is not known, so there is no market cap')
    expect(h).not.toMatch(/P\/BV<\/dt><dd>—/)
  })
  it('StockTab passes the flags', () => {
    const src = readFileSync(new URL('./longterm/StockTab.tsx', import.meta.url), 'utf8')
    expect(src).toContain('flags={m?.flags ?? []}')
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
    expect(src).toContain('<IndustryCard ind={m?.ind ?? null} manualCyclical={inputs?.checklist?.cyclical} cap={m?.cap ?? null} cur={m?.cur ?? null} flags={m?.flags ?? []} value={outcome.ok ? outcome.value : null} />')
    expect(src).toContain('fin={m?.ind?.fin ?? null}')
  })
})
