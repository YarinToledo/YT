import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { gAboveSustainable, LT_SUST_TOL, sustainableGrowth, toSustain } from './ltSustainable'
import { toSeries } from './ltFacts'
import { computeMetrics } from './ltMetrics'
import { screenAll } from './ltRules'
import { LT_CRITERIA_V2 } from './ltCriteria'
import { demoInputs, demoMetrics } from './ltDemo'
import type { LtMetrics, Series, Vals } from './ltTypes'

const TODAY = '2026-12-14'

/** A series with the TTM values the sustainable growth reads; `equityStart` is balPrev.equity, `equityEnd` bal.equity. */
function series(t: Partial<Vals>, equityStart: number | null, equityEnd = 600): Series {
  const vals: Vals = { rev: 1000, gp: 400, op: 150, ni: 100, eps: 1, ocf: 150, capex: 50, buyback: 0, ...t }
  return {
    v: 1, cik: '0000000001', taxonomy: 'us-gaap', currency: 'USD',
    ttm: { ...vals, end: '2026-09-30', basis: 'ttm' }, ttmPrev: null, fy: [], q: null,
    bal: { end: '2026-09-30', cash: 100, sti: 0, debt: 200, assets: 2000, liab: 900, assetsCur: 500, liabCur: 300, inventory: 0, equity: equityEnd },
    balPrev: equityStart === null ? null : { end: '2025-09-30', assets: 1800, liab: 900, debt: 200, equity: equityStart },
    shares: null, src: {}, flags: [],
  }
}

describe('sustainableGrowth: (1 − payout) × ROE on start-of-period equity (Damodaran V-s8)', () => {
  it('1. ni 100, div 40, equity_start 500 → ROE 20%, payout 40%, gSust 12%', () => {
    const g = sustainableGrowth(series({ div: 40 }, 500))!
    expect(g.roe).toBeCloseTo(0.2, 9)
    expect(g.roeBasis).toBe('start')
    expect(g.payout).toBeCloseTo(0.4, 9)
    expect(g.gSust).toBeCloseTo(0.12, 9)
    expect(g.div).toBe('reported')
    expect(g.why).toBeNull()
  })
  it('1. flag: g 15% is above 12% + 2 points; g 13.9% is not', () => {
    const g = sustainableGrowth(series({ div: 40 }, 500))
    expect(LT_SUST_TOL).toBe(0.02)
    expect(gAboveSustainable(0.15, g)).toBe(true)
    expect(gAboveSustainable(0.139, g)).toBe(false)
    expect(gAboveSustainable(null, g)).toBeNull()
  })
  it('2. equity_start −50 → gSust null, no flag', () => {
    const g = sustainableGrowth(series({ div: 40 }, -50))!
    expect(g.gSust).toBeNull()
    expect(g.why).toBe('non_positive')
    expect(gAboveSustainable(0.5, g)).toBeNull()
  })
  it('3. ni −10 → gSust null', () => {
    const g = sustainableGrowth(series({ ni: -10, div: 40 }, 500))!
    expect(g.gSust).toBeNull()
    expect(g.why).toBe('non_positive')
  })
  it('4. div undefined (series before phase 1b) → null, "missing"; div null (1b, not reported) → computed with 0', () => {
    const missing = sustainableGrowth(series({}, 500))!
    expect(missing.gSust).toBeNull()
    expect(missing.div).toBe('missing')
    expect(missing.why).toBe('missing_div')
    const zero = sustainableGrowth(series({ div: null }, 500))!
    expect(zero.div).toBe('assumed_zero')
    expect(zero.gSust).toBeCloseTo(0.2, 9)
  })
  it('5. buyback 80 on case 1 → gSustBB = (1 − 120/100) × 0.2 = −4%', () => {
    const g = sustainableGrowth(series({ div: 40, buyback: 80 }, 500))!
    expect(g.gSustBB).toBeCloseTo(-0.04, 9)
    expect(g.gSust).toBeCloseTo(0.12, 9)
  })
  it('payout above 1 → negative gSust, the flag follows', () => {
    const g = sustainableGrowth(series({ div: 150 }, 500))!
    expect(g.gSust).toBeCloseTo(-0.1, 9)
    expect(gAboveSustainable(0, g)).toBe(true)
  })
  it('no previous balance sheet → ROE on end-of-period equity, marked "end"', () => {
    const g = sustainableGrowth(series({ div: 40 }, null, 400))!
    expect(g.roeBasis).toBe('end')
    expect(g.roe).toBeCloseTo(0.25, 9)
  })
  it('no series or no TTM → null', () => {
    expect(sustainableGrowth(null)).toBeNull()
    expect(sustainableGrowth({ ...series({ div: 40 }, 500), ttm: null })).toBeNull()
  })
  it('toSustain keeps a stored value and rejects junk', () => {
    const g = sustainableGrowth(series({ div: 40, buyback: 80 }, 500))!
    expect(toSustain(JSON.parse(JSON.stringify(g)))).toEqual(g)
    expect(toSustain(null)).toBeUndefined()
    expect(toSustain({ v: 2 })).toBeUndefined()
    expect(toSustain({ ...g, roeBasis: 'x', div: 'x', why: 7 })).toEqual({ ...g, roeBasis: 'start', div: 'missing', why: null })
  })
})

describe('computeMetrics carries gs; the rules read nothing of it', () => {
  it('KO fixture: gs from SEC facts (dividends reported, ROE on start equity)', () => {
    const raw = JSON.parse(readFileSync(new URL('./__fixtures__/lt/ko_facts.json', import.meta.url), 'utf8'))
    const m = computeMetrics({ s: 'KO', name: 'KO', series: toSeries(raw, TODAY), price: 70, day: TODAY, sector: 'Consumer Staples', sectorSrc: 'gics' })
    expect(m.gs?.div).toBe('reported')
    expect(m.gs?.roeBasis).toBe('start')
    expect(m.gs?.payout).toBeGreaterThan(0.5)
    expect(m.gs?.gSust).not.toBeNull()
  })
  it('snapshot: RuleResult[] identical with and without gs (SEC fixtures and the demo)', () => {
    const metrics: LtMetrics[] = Object.values(demoMetrics(TODAY))
    for (const [t, sector] of [['ko', 'Consumer Staples'], ['wmt', 'Consumer Staples'], ['googl', 'Communication Services'], ['nvda', 'Information Technology'], ['intc', 'Information Technology'], ['jpm', 'Financials'], ['aapl', 'Information Technology']] as const) {
      const raw = JSON.parse(readFileSync(new URL(`./__fixtures__/lt/${t}_facts.json`, import.meta.url), 'utf8'))
      metrics.push(computeMetrics({ s: t.toUpperCase(), name: t, series: toSeries(raw, TODAY), price: 100, day: TODAY, sector, sectorSrc: 'gics' }))
    }
    const strip = (m: LtMetrics): LtMetrics => { const { gs: _gs, ...r } = m; return r as LtMetrics }
    const run = (ms: LtMetrics[]) => screenAll(ms, LT_CRITERIA_V2, demoInputs(TODAY), { today: TODAY, sessionAge: () => 0 })
    const withGs = run(metrics)
    expect(metrics.filter(m => m.gs?.gSust != null).length).toBeGreaterThan(3)
    expect(withGs.map(r => r.rules)).toEqual(run(metrics.map(strip)).map(r => r.rules))
  })
})
