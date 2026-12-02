import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { toSeries } from './ltFacts'
import { computeMetrics, isFinancial, PE_TOLERANCE, repriceMetrics, type MetricsInput } from './ltMetrics'
import type { Series } from './ltTypes'

const series = (name: string): Series =>
  toSeries(JSON.parse(readFileSync(new URL(`./__fixtures__/lt/${name}_facts.json`, import.meta.url), 'utf8')), '2026-12-01')!
const input = (over: Partial<MetricsInput>): MetricsInput =>
  ({ s: 'X', name: 'X', series: null, price: null, day: null, sector: 'Information Technology', sectorSrc: 'gics', ...over })
const withTtm = (s: Series, ttm: Partial<NonNullable<Series['ttm']>>): Series => ({ ...s, ttm: { ...s.ttm!, ...ttm } })

describe('ltMetrics.computeMetrics', () => {
  const aapl = computeMetrics(input({ s: 'AAPL', name: 'Apple Inc.', series: series('aapl'), price: 270, day: '2026-11-30' }))

  it('computes the AAPL ratios from the filings', () => {
    expect(aapl.cap).toBeCloseTo(270 * 14_532_182_000, -3)
    expect(aapl.gm).toBeCloseTo(233_602 / 478_834, 6)
    expect(aapl.nm).toBeCloseTo(132_175 / 478_834, 6)
    expect(aapl.revY).toBeCloseTo(478_834 / 416_161 - 1, 6)
    expect(aapl.revQ).toBeCloseTo(114_477 / 102_466 - 1, 6)
    expect(aapl.pe).toBeCloseTo(270 / 8.98, 6)
    expect(aapl.fcf).toBe(145_097_000_000 - 9_041_000_000)
    expect(aapl.debtCap).toBeCloseTo(80_111_000_000 / aapl.cap!, 6)
    expect(aapl.curRatio).toBeCloseTo(173_857 / 169_915, 6)
    expect(aapl.profYears).toBe(4)
    expect(aapl.gmTrend).not.toBeNull()
    expect(aapl).toMatchObject({ basis: 'fy', end: '2026-09-26', filed: '2026-11-03', fin: false, cur: 'USD', flags: [] })
  })

  it('P/E null when EPS ≤ 0', () => {
    const s = series('aapl')
    for (const eps of [0, -1.5]) {
      const m = computeMetrics(input({ series: withTtm(s, { eps, ni: -5e9 }), price: 270 }))
      expect(m.pe).toBeNull()
      expect(m.ocfNi).toBeNull()
      expect(m.flags).not.toContain('pe_inconsistent')
    }
    expect(computeMetrics(input({ series: s, price: null })).pe).toBeNull()
    expect(computeMetrics(input({ series: s, price: null })).cap).toBeNull()
  })

  it('pe_inconsistent on BRK-like shares', () => {
    // Class B price against class A EPS: price/EPS 0.0006 vs cap/NI ≈ 21 → both P/E and P/S are withheld.
    const s = series('aapl')
    const m = computeMetrics(input({ series: withTtm(s, { eps: 8.98 * 1500 }), price: 270 }))
    expect(m.pe).toBeNull()
    expect(m.ps).toBeNull()
    expect(m.flags).toContain('pe_inconsistent')
    // Within the tolerance it stays.
    const close = computeMetrics(input({ series: withTtm(s, { eps: 8.98 * (1 + PE_TOLERANCE / 2) }), price: 270 }))
    expect(close.pe).not.toBeNull()
  })

  it('financials have no GM', () => {
    const m = computeMetrics(input({ s: 'JPM', series: series('jpm'), price: 300, sector: 'Financials' }))
    expect(m.fin).toBe(true)
    expect(m.gm).toBeNull()
    expect(m.gmTrend).toBeNull()
    expect(m.curRatio).toBeNull()
    expect(m.nm).toBeCloseTo(65_979 / 203_153, 6)
    expect(m.pe).toBeCloseTo(300 / 23.84, 6)
    expect(isFinancial(null, 6022)).toBe(true)
    expect(isFinancial(null, 6798)).toBe(false)
    expect(isFinancial('Real Estate', 6798)).toBe(false)
  })

  it('IFRS and missing facts stay unknown', () => {
    const o = computeMetrics(input({ s: 'OPRA', series: series('opra'), price: 18.8, sector: 'Communication Services' }))
    expect(o.revQ).toBeNull()
    expect(o.gm).toBeNull()
    expect(o.debtCap).toBeNull()
    expect(o.cashDebt).toBeNull()
    // A 20-F filer: the ADS ratio is unknown, so no cap, P/E or P/S from the USD price (price/EPS and cap/NI would agree).
    expect([o.cap, o.pe, o.ps]).toEqual([null, null, null])
    expect(o.flags).toEqual(['adr_ratio_unknown', 'annual_only', 'debt_unknown', 'foreign_filer'])
    expect(repriceMetrics(o, 20, '2026-12-01', 1e8)).toMatchObject({ price: 20, cap: null, pe: null, ps: null })
    const none = computeMetrics(input({ series: null, price: 10 }))
    expect(none.flags).toEqual(['no_facts'])
    expect([none.cap, none.rev, none.pe, none.profYears]).toEqual([null, null, null, null])
    const eur = computeMetrics(input({ series: { ...series('aapl'), currency: 'EUR' }, price: 270 }))
    expect([eur.cap, eur.pe, eur.ps]).toEqual([null, null, null])
  })

  it('reprice touches price fields only', () => {
    const r = repriceMetrics(aapl, 297, '2026-12-01')
    const changed = Object.keys(r).filter(k => JSON.stringify(r[k as keyof typeof r]) !== JSON.stringify(aapl[k as keyof typeof aapl])).sort()
    expect(changed).toEqual(['cap', 'day', 'debtCap', 'pe', 'price', 'ps'])
    expect(r.cap).toBeCloseTo(aapl.cap! * 1.1, 0)
    expect(r.debtCap).toBeCloseTo(aapl.debtCap! / 1.1, 9)
    expect(r.pe).toBeCloseTo(297 / 8.98, 6)
    const fresh = computeMetrics(input({ s: 'AAPL', name: 'Apple Inc.', series: series('aapl'), price: 297, day: '2026-12-01' }))
    expect(r.ps).toBeCloseTo(fresh.ps!, 9)
    const noPrice = computeMetrics(input({ series: series('aapl'), price: null }))
    expect(repriceMetrics(noPrice, 297, '2026-12-01', 14_532_182_000).cap).toBeCloseTo(fresh.cap!, 0)
    expect(repriceMetrics(aapl, 0, '2026-12-01')).toBe(aapl)
  })

  it('reprice rebuilds debt ÷ cap when the metrics were first built without a price', () => {
    const noPrice = computeMetrics(input({ s: 'AAPL', series: series('aapl'), price: null }))
    expect([noPrice.cap, noPrice.debtCap, noPrice.debt]).toEqual([null, null, 80_111_000_000])
    const fresh = computeMetrics(input({ s: 'AAPL', series: series('aapl'), price: 280, day: '2026-12-01' }))
    expect(repriceMetrics(noPrice, 280, '2026-12-01', 14_532_182_000).debtCap).toBeCloseTo(fresh.debtCap!, 12)
    // Metrics stored before m.debt existed: the debt comes from lt_facts (Series.bal.debt).
    const { debt: _drop, ...old } = noPrice
    expect(repriceMetrics(old, 280, '2026-12-01', 14_532_182_000).debtCap).toBeNull()
    expect(repriceMetrics(old, 280, '2026-12-01', 14_532_182_000, 80_111_000_000).debtCap).toBeCloseTo(fresh.debtCap!, 12)
  })
})
