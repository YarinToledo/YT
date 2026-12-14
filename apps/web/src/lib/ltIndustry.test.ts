import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { cyclicalAuto, cyclicalShown, epsNormalized, finTag, industry, pbv, pbvJustified, toIndustry } from './ltIndustry'
import { toSeries } from './ltFacts'
import { computeMetrics } from './ltMetrics'
import { screenAll } from './ltRules'
import { LT_CRITERIA_V2 } from './ltCriteria'
import { demoInputs, demoMetrics } from './ltDemo'
import type { LtMetrics, Series, Vals } from './ltTypes'

const TODAY = '2026-12-14'

describe('finTag: bank / insurance / financial-other (sub_industry first, else SIC; LB-10)', () => {
  it('sub_industry: exact match against closed lists (spec fix after #58)', () => {
    expect(finTag('Financials', 'Diversified Banks', null)).toBe('bank')
    expect(finTag('Financials', 'Regional Banks', null)).toBe('bank')
    expect(finTag('Financials', 'Commercial & Residential Mortgage Finance', null)).toBe('bank')
    expect(finTag('Financials', 'Thrifts & Mortgage Finance', null)).toBe('bank')
    expect(finTag('Financials', 'Consumer Finance', null)).toBe('bank')
    expect(finTag('Financials', 'Life & Health Insurance', null)).toBe('insurance')
    expect(finTag('Financials', 'Multi-line Insurance', null)).toBe('insurance')
    expect(finTag('Financials', 'Property & Casualty Insurance', null)).toBe('insurance')
    expect(finTag('Financials', 'Reinsurance', null)).toBe('insurance')
  })
  it('the three cases research named → financial-other (no "contains" match)', () => {
    expect(finTag('Financials', 'Asset Management & Custody Banks', null)).toBe('financial-other')
    expect(finTag('Financials', 'Insurance Brokers', null)).toBe('financial-other')
    expect(finTag('Financials', 'Transaction & Payment Processing Services', null)).toBe('financial-other')
    expect(finTag('Financials', 'Investment Banking & Brokerage', null)).toBe('financial-other')
  })
  it('SIC only when there is no sub_industry; insurance 6300–6399', () => {
    expect(finTag(null, null, 6021)).toBe('bank')
    expect(finTag(null, null, 6311)).toBe('insurance')
    expect(finTag(null, null, 6399)).toBe('insurance')
    expect(finTag(null, null, 6411)).toBe('financial-other') // insurance agents and brokers
    expect(finTag(null, null, 6211)).toBe('financial-other')
    expect(finTag(null, null, 6798)).toBeNull() // REIT: not financial, as today
    expect(finTag('Financials', 'Financial Exchanges & Data', 6021)).toBe('financial-other') // sub_industry set: SIC not read
  })
  it('not financial → null', () => {
    expect(finTag('Information Technology', 'Semiconductors', 3674)).toBeNull()
    expect(finTag(null, null, null)).toBeNull()
  })
})

describe('cyclicalAuto (LB-11): Energy / Materials, listed sub-industries, else SIC ranges', () => {
  it('sector and sub_industry', () => {
    expect(cyclicalAuto('Energy', 'Oil & Gas Exploration & Production', null)).toBe(true)
    expect(cyclicalAuto('Materials', 'Specialty Chemicals', null)).toBe(true)
    expect(cyclicalAuto('Information Technology', 'Semiconductors', null)).toBe(true)
    expect(cyclicalAuto('Industrials', 'Passenger Airlines', null)).toBe(true)
    expect(cyclicalAuto('Consumer Discretionary', 'Automobile Manufacturers', null)).toBe(true)
    expect(cyclicalAuto('Consumer Discretionary', 'Homebuilding', null)).toBe(true)
    expect(cyclicalAuto('Consumer Staples', 'Soft Drinks & Non-alcoholic Beverages', 2086)).toBe(false) // sub_industry wins over SIC
  })
  it('SIC when there is no sub_industry', () => {
    expect(cyclicalAuto(null, null, 3674)).toBe(true)
    expect(cyclicalAuto(null, null, 1311)).toBe(true)
    expect(cyclicalAuto(null, null, 2911)).toBe(true)
    expect(cyclicalAuto(null, null, 3711)).toBe(true)
    expect(cyclicalAuto(null, null, 4512)).toBe(true)
    expect(cyclicalAuto(null, null, 1531)).toBe(true)
    expect(cyclicalAuto(null, null, 7372)).toBe(false)
    expect(cyclicalAuto(null, null, null)).toBe(false)
  })
  it('the manual mark wins and keeps its source; auto shows only without one', () => {
    expect(cyclicalShown(false, true)).toEqual({ cyclical: false, src: 'manual' })
    expect(cyclicalShown(true, false)).toEqual({ cyclical: true, src: 'manual' })
    expect(cyclicalShown(undefined, true)).toEqual({ cyclical: true, src: 'auto' })
    expect(cyclicalShown(undefined, false)).toEqual({ cyclical: false, src: 'auto' })
  })
})

function series(fy: [number, number, number][], t: Partial<Vals>, shares = 100): Series {
  const v = (rev: number, op: number, ni: number): Vals => ({ rev, gp: null, op, ni, eps: null, ocf: null, capex: null, buyback: null })
  return {
    v: 1, cik: '0000000001', taxonomy: 'us-gaap', currency: 'USD',
    ttm: { ...v(1000, 200, 150), ...t, end: '2026-09-30', basis: 'ttm' } as Series['ttm'],
    ttmPrev: v(900, 150, 90),
    fy: fy.map(([r, o, n], k) => ({ ...v(r, o, n), start: `${2025 - k}-01-01`, end: `${2025 - k}-12-31` })),
    q: null,
    bal: { end: '2026-09-30', cash: 1, sti: 0, debt: 1, assets: 1, liab: 1, assetsCur: 1, liabCur: 1, inventory: 0, equity: 1000 },
    balPrev: { end: '2025-09-30', assets: 1, liab: 1, debt: 1, equity: 900 },
    shares: { val: shares, end: '2026-09-30', src: 'dei' }, src: {}, flags: [],
  }
}

describe('epsNormalized (cyclicals): average FY operating margin × TTM revenue × current NI/OP ÷ shares', () => {
  it('spec case: margins 10%, 20%, 30%; revenue 1000; NI/OP 0.75; 100 shares → 1.5', () => {
    const s = series([[1000, 100, 80], [1000, 200, 150], [1000, 300, 200]], { rev: 1000, op: 200, ni: 150 })
    const e = epsNormalized(s)!
    expect(e.omAvg).toBeCloseTo(0.2, 9)
    expect(e.eps).toBeCloseTo(1.5, 9)
    expect(e.basis).toBe('om')
    expect(e.n).toBe(3)
  })
  it('an operating loss now → average net margin × revenue ÷ shares', () => {
    const s = series([[1000, 100, 50], [1000, 200, 100], [1000, 300, 150]], { rev: 1000, op: -20, ni: -30 })
    const e = epsNormalized(s)!
    expect(e.basis).toBe('nm')
    expect(e.eps).toBeCloseTo(0.1 * 1000 / 100, 9)
  })
  it('no shares, no TTM revenue or no fiscal years → null', () => {
    expect(epsNormalized({ ...series([[1000, 100, 80]], {}), shares: null })).toBeNull()
    expect(epsNormalized(series([], {}))).toBeNull()
    expect(epsNormalized(null)).toBeNull()
  })
})

describe('bank metrics: ROE on start equity, 2-year average ROE, P/BV, justified P/BV', () => {
  it('industry(): ROE and its average over the two balance sheets kept', () => {
    const s = series([[1000, 100, 80]], { ni: 150 })
    const ind = industry(s, { sector: 'Financials', subIndustry: 'Diversified Banks', sic: null })!
    expect(ind.fin).toBe('bank')
    expect(ind.roe).toBeCloseTo(150 / 900, 9)             // TTM NI ÷ equity a year earlier
    expect(ind.roeAvg).toBeCloseTo((150 / 1000 + 90 / 900) / 2, 9) // TTM / equity now, TTM a year earlier / equity then
    expect(ind.roeAvgN).toBe(2)
    expect(ind.equity).toBe(1000)
  })
  it('P/BV = cap ÷ book equity (USD price only, via the metrics cap); justified P/BV needs ke above g', () => {
    expect(pbv({ cap: 2000, ind: { equity: 1000 } } as never)).toBe(2)
    expect(pbv({ cap: null, ind: { equity: 1000 } } as never)).toBeNull()
    expect(pbv({ cap: 2000, ind: { equity: -5 } } as never)).toBeNull()
    expect(pbvJustified(0.15, 0.03, 0.09)).toBeCloseTo(2, 9)
    expect(pbvJustified(0.15, 0.09, 0.09)).toBeNull()
    expect(pbvJustified(0.15, 0.03, null)).toBeNull()
  })
  it('toIndustry keeps a stored value and rejects junk', () => {
    const ind = industry(series([[1000, 100, 80], [1000, 200, 150]], {}), { sector: 'Energy', subIndustry: null, sic: null })!
    expect(toIndustry(JSON.parse(JSON.stringify(ind)))).toEqual(ind)
    expect(toIndustry({ v: 2 })).toBeUndefined()
    expect(toIndustry({ ...ind, fin: 'x', cycAuto: 'yes' })).toEqual({ ...ind, fin: null, cycAuto: false })
  })
})

describe('computeMetrics carries ind; the rules read nothing of it', () => {
  it('JPM fixture with GICS Diversified Banks → bank; INTC (SIC 3674) → cyclical', () => {
    const load = (t: string) => toSeries(JSON.parse(readFileSync(new URL(`./__fixtures__/lt/${t}_facts.json`, import.meta.url), 'utf8')), TODAY)
    const jpm = computeMetrics({ s: 'JPM', name: 'JPM', series: load('jpm'), price: 300, day: TODAY, sector: 'Financials', subIndustry: 'Diversified Banks', sectorSrc: 'gics' })
    expect(jpm.ind?.fin).toBe('bank')
    expect(jpm.ind?.roe).toBeGreaterThan(0)
    const intc = computeMetrics({ s: 'INTC', name: 'INTC', series: load('intc'), price: 30, day: TODAY, sector: null, sectorSrc: 'sic', sic: 3674 })
    expect(intc.ind?.cycAuto).toBe(true)
    expect(intc.ind?.epsNorm).not.toBeNull()
  })
  it('snapshot: RuleResult[] identical with and without ind (SEC fixtures and the demo)', () => {
    const metrics: LtMetrics[] = Object.values(demoMetrics(TODAY))
    const cases = [['ko', 'Consumer Staples', 'Soft Drinks & Non-alcoholic Beverages'], ['wmt', 'Consumer Staples', 'Consumer Staples Merchandise Retail'],
      ['nvda', 'Information Technology', 'Semiconductors'], ['intc', 'Information Technology', 'Semiconductors'], ['jpm', 'Financials', 'Diversified Banks'],
      ['googl', 'Communication Services', 'Interactive Media & Services'], ['aapl', 'Information Technology', 'Technology Hardware, Storage & Peripherals']] as const
    for (const [t, sector, sub] of cases) {
      const raw = JSON.parse(readFileSync(new URL(`./__fixtures__/lt/${t}_facts.json`, import.meta.url), 'utf8'))
      metrics.push(computeMetrics({ s: t.toUpperCase(), name: t, series: toSeries(raw, TODAY), price: 100, day: TODAY, sector, subIndustry: sub, sectorSrc: 'gics' }))
    }
    const strip = (m: LtMetrics): LtMetrics => { const { ind: _i, ...r } = m; return r as LtMetrics }
    const run = (ms: LtMetrics[]) => screenAll(ms, LT_CRITERIA_V2, demoInputs(TODAY), { today: TODAY, sessionAge: () => 0 })
    expect(metrics.filter(m => m.ind?.cycAuto || m.ind?.fin).length).toBeGreaterThanOrEqual(3)
    expect(run(metrics).map(r => r.rules)).toEqual(run(metrics.map(strip)).map(r => r.rules))
  })
})
