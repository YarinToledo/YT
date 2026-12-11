import { describe, expect, it } from 'vitest'
import { filingLink, parseSections, validTicker } from '../../../../../supabase/functions/_shared/thesis'

describe('sourced theses', () => {
  it('accepts exchange symbols without accepting slashes, whitespace, or a URL', () => {
    expect(['MU', 'BRK.B', 'RDS-A'].every(validTicker)).toBe(true)
    expect(['mu','MU ', 'http://sec.gov', '../MU', ''].some(validTicker)).toBe(false)
  })
  it('constructs official links only from validated filing identity and document', () => {
    expect(filingLink('0000723125','0000723125-26-000023','mu-20260903.htm')).toBe('https://www.sec.gov/Archives/edgar/data/723125/000072312526000023/mu-20260903.htm')
    expect(filingLink('0000723125','0000723125-26-000023','//other.org/1.htm')).toBeNull()
    expect(filingLink('0000723125','invalid','mu.htm')).toBeNull()
    expect(filingLink('invalid','0000723125-26-000023','mu.htm')).toBeNull()
  })
  it('rejects prose in the wrong language while allowing ticker names', () => {
    const he = { text: 'מייקרון מדווחת על צמיחה בהכנסות של מוצרי DRAM.', sources: ['SEC1'] }
    const en = { text: 'Micron reported growth in memory revenue.', sources: ['SEC1'] }
    expect(parseSections({ business: he, valuation: en }, ['SEC1'], 'חסר', 'he').valuation.text).toBe('חסר')
    expect(parseSections({ business: he }, ['SEC1'], 'חסר', 'he').business).toEqual(he)
    expect(parseSections({ business: he, valuation: en }, ['SEC1'], 'Missing', 'en').business.text).toBe('Missing')
    expect(parseSections({ business: en }, ['SEC1'], 'Missing', 'en').business).toEqual(en)
  })
  it('drops unsourced or overlong sections and deduplicates official IDs', () => {
    const out = parseSections({
      business: { text: 'Evidence', sources: ['SEC1','fake','SEC1'] },
      valuation: { text: 'Unsupported', sources: ['fake'] },
      risks: { text: 'x'.repeat(2801), sources: ['SEC1'] },
      change: null,
    }, ['SEC1'], 'Unknown')
    expect(out.business).toEqual({ text: 'Evidence', sources: ['SEC1'] })
    for (const k of ['valuation','risks','change'] as const) expect(out[k]).toEqual({ text: 'Unknown', sources: [] })
  })
})
