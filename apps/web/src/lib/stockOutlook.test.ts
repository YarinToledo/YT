import { describe, it, expect } from 'vitest'
import { entryCheck } from './stockOutlook'
import { blankDraft, defaultPolicy } from './research/engine'
import type { MarketData } from './market'

const now = Date.parse('2026-12-18T18:00:00Z')
const d = { ...blankDraft(), ticker: 'ACME', company: 'Acme', horizon: 'long', price: '102', asOf: '2026-12-17',
  bear: '100', base: '110', bull: '120', valuationNotes: 'Cash flows', thesis: 'Thesis', counter: 'Counter',
  invalidation: 'Margin', sources: 'https://www.sec.gov/example' }
const market = (close: number, date = '2026-12-17', currency = 'USD') => ({
  symbol: 'ACME', bars: [{ close, date }], profile: { currency },
}) as MarketData

describe('dated, conditional entry check', () => {
  it('does not treat a higher price as eligible; a lower price permits review, not an order', () => {
    expect(entryCheck(d, defaultPolicy(), market(101), now).status).toBe('wait')
    expect(entryCheck(d, defaultPolicy(), market(99), now).status).toBe('review')
    expect(entryCheck({ ...d, counter: '' }, defaultPolicy(), market(99), now).status).toBe('terms-missing')
  })
  it('rejects stale and foreign currency prices, mismatched and undated data', () => {
    expect(entryCheck(d, defaultPolicy(), market(99, '2026-10-01'), now).status).toBe('missing')
    expect(entryCheck(d, defaultPolicy(), market(99, '2026-12-17', 'EUR'), now).status).toBe('missing')
    expect(entryCheck({ ...d, ticker: 'OTHER' }, defaultPolicy(), market(99), now).status).toBe('missing')
    expect(entryCheck({ ...d, asOf: '2026-09-01' }, defaultPolicy(), market(99), now).status).toBe('missing')
  })
})
