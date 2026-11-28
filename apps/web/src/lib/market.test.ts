import { describe, expect, it } from 'vitest'
import { annualRevenueGrowth, hasMarketFacts, normalize, researchOnlyData, type MarketRaw } from './market'
const raw = (): MarketRaw => ({ symbol: 'EXAMPLE', fetchedAt: '2026-11-28T12:00:00Z', profile: {}, history: { error: '403' }, income: {}, ratios: {}, metrics: {}, peers: {} })
describe('partial company data', () => {
  it('normalizes annual data without any quote or price history', () => {
    const data = normalize({ ...raw(), income: { source: 'SEC', data: [{ fiscalYear: '2024', revenue: 100, netIncome: 0, epsDiluted: null, currency: 'EUR', periodEnd: '2024-12-31' }] } })
    expect(hasMarketFacts(data)).toBe(true)
    expect(data.bars).toEqual([])
    expect(data.years[0]).toMatchObject({ currency: 'EUR', periodEnd: '2024-12-31', netIncome: 0, eps: null })
    expect(data.dataSources?.income).toBe('SEC')
  })
  it('keeps missing numeric strings unavailable rather than converting them to zero', () => {
    expect(normalize({ ...raw(), ratios: { data: [{ priceToEarningsRatioTTM: '' }] } }).fundamentals?.pe).toBeNull()
  })
  it('supports a research-only shell without inventing data', () => {
    expect(hasMarketFacts(researchOnlyData('PRIVATE'))).toBe(false)
    expect(researchOnlyData('PRIVATE').profile).toBeNull()
  })
  it('calculates growth only for consecutive comparable currencies', () => {
    const years = [{ year: '2023', revenue: 100, netIncome: null, eps: null, currency: 'USD' }, { year: '2024', revenue: 120, netIncome: null, eps: null, currency: 'USD' }]
    expect(annualRevenueGrowth(years)).toBeCloseTo(.2)
    expect(annualRevenueGrowth([years[0], { ...years[1], currency: 'EUR' }])).toBeNull()
    expect(annualRevenueGrowth([years[0], { ...years[1], year: '2025' }])).toBeNull()
  })
})
