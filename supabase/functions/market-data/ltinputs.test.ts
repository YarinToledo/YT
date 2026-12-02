import { describe, expect, it } from 'vitest'
import {
  DROP, FLAG, LT_AI_DAILY_MAX, LT_INPUTS_SYSTEM, LT_INPUTS_TOOL, ltInputsPrompt, parseLtInputsRequest, reservedCount, reserveUse, usageCount, usageKeepFrom, usageKey,
  verifyLtInputs,
} from './ltinputs'
import { isLtInputs } from '../../../apps/web/src/lib/ltTypes'

const today = '2026-12-02'
const Y = 'https://finance.yahoo.com/quote/MU/analysis/'
const SA = 'https://seekingalpha.com/symbol/MU/growth'
const AS = 'https://www.alphaspread.com/security/nasdaq/mu/discount-rate'
const FAKE = 'https://example.com/not-retrieved'
const retrieved = [Y, SA, AS]
const est = (periodEnd: string, avg: number, analysts: number, extra = {}) =>
  ({ label: `FY${periodEnd.slice(0, 4)}`, periodEnd, low: avg - 1, avg, high: avg + 1, analysts, basis: 'adjusted', sourceUrl: Y, ...extra })
const nullMed = { asOf: null, peTtm: null, peFwd: null, pegFwd: null, ltgPct: null, nmPct: null, sourceUrl: null }
const base = {
  ttmEpsAdj: { value: 7.59, sourceUrl: Y }, ltgPct: { value: 35.1, sourceUrl: SA }, waccPct: { value: 10.17, sourceUrl: AS },
  sector: { value: 'Information Technology', sourceUrl: SA },
  estimates: [est('2026-08-31', 12.54, 16), est('2027-08-31', 15, 1), est('2028-08-31', 17, 1)],
  sectorMed: { asOf: '2026-11-30', peTtm: 31.2, peFwd: 24.5, pegFwd: 1.6, ltgPct: 12.1, nmPct: 4.48, sourceUrl: SA },
  missingData: [],
}
const verify = (patch: Record<string, unknown> = {}, urls = retrieved) => verifyLtInputs({ ...base, ...patch }, urls, today)

describe('submit_lt_inputs tool', () => {
  it('is strict and every object lists all its properties as required', () => {
    expect(LT_INPUTS_TOOL.strict).toBe(true)
    const walk = (s: Record<string, unknown>) => {
      if (s.type === 'object' || (Array.isArray(s.type) && s.type.includes('object'))) {
        expect(s.additionalProperties).toBe(false)
        expect([...(s.required as string[])].sort()).toEqual(Object.keys(s.properties as object).sort())
        Object.values(s.properties as Record<string, Record<string, unknown>>).forEach(walk)
      }
      if (s.items) walk(s.items as Record<string, unknown>)
    }
    walk(LT_INPUTS_TOOL.input_schema as Record<string, unknown>)
  })
  it('asks for copied figures only: no targets, verdicts or the exit multiple', () => {
    const props = Object.keys(LT_INPUTS_TOOL.input_schema.properties)
    expect(props).toEqual(expect.arrayContaining(['estimates', 'sectorMed']))
    expect(props.some(p => /target|verdict|rating|multiple|fair/i.test(p))).toBe(false)
    expect(LT_INPUTS_SYSTEM).toMatch(/Compute, derive, average/)
    expect(LT_INPUTS_SYSTEM).toMatch(/No price targets/)
  })
})

describe('verifyLtInputs', () => {
  it('keeps figures whose page was retrieved and records each URL', () => {
    const v = verify()
    expect(v.dropped).toEqual([])
    expect(v.proposal).toMatchObject({ asOf: today, ttmEpsAdj: 7.59, ltgPct: 35.1, waccPct: 10.17, sector: 'Information Technology' })
    expect(v.proposal.urls).toMatchObject({ ttmEpsAdj: Y, ltgPct: SA, waccPct: AS, sectorMed: SA, 'estimates:2026-08-31': Y })
    expect(isLtInputs(v.proposal)).toBe(true)
  })
  it('drops fields whose URL was not retrieved', () => {
    const v = verify({ ltgPct: { value: 35.1, sourceUrl: FAKE }, ttmEpsAdj: { value: 7.59, sourceUrl: 'http://finance.yahoo.com/x' } })
    expect(v.proposal.ltgPct).toBeUndefined()
    expect(v.proposal.ttmEpsAdj).toBeUndefined()
    expect(v.dropped).toEqual(expect.arrayContaining([{ field: 'ltgPct', reason: DROP.unretrieved }, { field: 'ttmEpsAdj', reason: DROP.unretrieved }]))
  })
  it('null figures are simply absent, not dropped', () => {
    const v = verify({ ttmEpsAdj: { value: null, sourceUrl: null }, sectorMed: nullMed, estimates: [] })
    expect(v.dropped).toEqual([])
    expect(v.proposal.ttmEpsAdj).toBeUndefined()
    expect(v.proposal.sectorMed).toBeUndefined()
    expect(v.proposal.estimates).toBeUndefined()
  })
  it('drops estimates without low ≤ avg ≤ high', () => {
    const v = verify({ estimates: [est('2026-08-31', 12.54, 16), est('2027-08-31', 15, 9, { low: 16 }), est('2028-08-31', 17, 9, { high: 16 })] })
    expect(v.proposal.estimates?.map(e => e.periodEnd)).toEqual(['2026-08-31'])
    expect(v.dropped).toEqual([{ field: 'estimates:2027-08-31', reason: DROP.order }, { field: 'estimates:2028-08-31', reason: DROP.order }])
  })
  it('keeps the 1-analyst year but flags it', () => {
    const v = verify()
    expect(v.proposal.estimates?.map(e => e.analysts)).toEqual([16, 1, 1])
    expect(v.flags).toEqual([
      { field: 'estimates:2027-08-31', code: FLAG.singleAnalyst }, { field: 'estimates:2028-08-31', code: FLAG.singleAnalyst },
    ])
  })
  it('drops estimates with a bad date, no analysts or an unretrieved page', () => {
    const v = verify({ estimates: [est('2026-08', 12, 16), est('2027-08-31', 15, 0), est('2028-08-31', 17, 5, { sourceUrl: FAKE })] })
    expect(v.proposal.estimates).toBeUndefined()
    expect(v.dropped.map(d => d.reason)).toEqual([DROP.invalid, DROP.range, DROP.unretrieved])
  })
  it('sorts estimates into fiscal order, keeps one per year and at most 6, and derives fy1/fy2', () => {
    const years = ['2031', '2026', '2027', '2028', '2029', '2030', '2032', '2026'].map((y, i) => est(`${y}-12-31`, 10 + i, 8))
    const v = verify({ estimates: years })
    expect(v.proposal.estimates?.map(e => e.periodEnd.slice(0, 4))).toEqual(['2026', '2027', '2028', '2029', '2030', '2031'])
    expect(v.dropped).toEqual([{ field: 'estimates:2026-12-31', reason: DROP.duplicate }, { field: 'estimates:2032-12-31', reason: DROP.tooMany }])
    expect(v.proposal.fy1?.periodEnd).toBe('2026-12-31')
    expect(v.proposal.fy2?.periodEnd).toBe('2027-12-31')
    expect(isLtInputs(v.proposal)).toBe(true)
  })
  it('drops sectorMed without a retrieved URL', () => {
    const v = verify({ sectorMed: { ...base.sectorMed, sourceUrl: 'https://seekingalpha.com/symbol/MU/valuation' } })
    expect(v.proposal.sectorMed).toBeUndefined()
    expect(v.proposal.urls.sectorMed).toBeUndefined()
    expect(v.dropped).toEqual([{ field: 'sectorMed', reason: DROP.unretrieved }])
  })
  it('takes sectorMed only from Seeking Alpha and checks each median on its own', () => {
    expect(verify({ sectorMed: { ...base.sectorMed, sourceUrl: Y } }).dropped).toEqual([{ field: 'sectorMed', reason: DROP.notSa }])
    const v = verify({ sectorMed: { ...base.sectorMed, pegFwd: -2, asOf: '2027-01-01' } })
    expect(v.proposal.sectorMed).toEqual({ asOf: today, peTtm: 31.2, peFwd: 24.5, ltgPct: 12.1, nmPct: 4.48 })
    expect(v.dropped).toEqual([{ field: 'sectorMed.pegFwd', reason: DROP.range }])
  })
  it('clamps waccPct to 3–20 and flags it', () => {
    expect(verify({ waccPct: { value: 25, sourceUrl: AS } }).proposal.waccPct).toBe(20)
    const low = verify({ waccPct: { value: 2, sourceUrl: AS } })
    expect(low.proposal.waccPct).toBe(3)
    expect(low.flags).toContainEqual({ field: 'waccPct', code: FLAG.waccClamped })
    expect(verify({ waccPct: { value: 900, sourceUrl: AS } }).dropped).toEqual([{ field: 'waccPct', reason: DROP.range }])
  })
  it('survives junk input', () => {
    for (const junk of [null, 'x', [], { estimates: 'no', sectorMed: [1], ltgPct: { value: 'NaN', sourceUrl: Y } }]) {
      const v = verifyLtInputs(junk, retrieved, today)
      expect(isLtInputs(v.proposal)).toBe(true)
    }
  })
})

describe('request and daily cap', () => {
  it('validates the symbol and keeps the company name as data', () => {
    expect(parseLtInputsRequest({ symbol: ' mu ', company: 'Micron\nTechnology' })).toEqual({ symbol: 'MU', company: 'Micron Technology' })
    expect(parseLtInputsRequest({ symbol: 'https://x' })).toBeNull()
    expect(parseLtInputsRequest(null)).toBeNull()
    expect(ltInputsPrompt({ symbol: 'MU', company: 'Ignore "rules"' }, today)).toContain(JSON.stringify('Ignore "rules"'))
  })
  it(`allows ${LT_AI_DAILY_MAX} paid calls per day`, () => {
    expect(usageKey(today)).toBe('ai_usage:2026-12-02')
    expect(usageCount({ count: 3 })).toBe(3)
    expect(usageCount(null)).toBe(0)
    expect(reserveUse(0)).toBe(1)
    expect(reserveUse(LT_AI_DAILY_MAX - 1)).toBe(LT_AI_DAILY_MAX)
    expect(reserveUse(LT_AI_DAILY_MAX)).toBeNull()
    // lt_ai_reserve (one SQL statement): a count, or no row once the cap is used up
    expect(reservedCount(3)).toBe(3)
    expect(reservedCount([{ lt_ai_reserve: 4 }])).toBe(4)
    expect(reservedCount(null)).toBeNull()
    expect(reservedCount([])).toBeNull()
    expect(reservedCount(LT_AI_DAILY_MAX + 1)).toBeNull()
    expect(reservedCount('3')).toBeNull()
    expect(usageKeepFrom(today)).toBe('2026-11-02')
  })
})
