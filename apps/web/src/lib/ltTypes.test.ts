import { describe, expect, it } from 'vitest'
import {
  emptyPins, GRADES, gradeRank, inputEstimates, isEst, isEstimateList, isGrade, isLtChecklist, isLtEtfReturn, isLtExtras, isLtInputs, isLtPins,
  isLtSectorMed, LT_CHECKLIST_TEXT_MAX, type Est, type ForwardPath, type LtInputs, type OptionCheck, type SecondWayResult, type ValueWarning,
} from './ltTypes'

const est = (patch: Partial<Est> = {}): Est => ({ label: 'FY2027', periodEnd: '2027-01-31', low: 20, avg: 25.4, high: 30, analysts: 40, basis: 'adjusted', ...patch })
const inputs = (patch: Partial<LtInputs> = {}): LtInputs => ({ asOf: '2026-11-30', ltgPct: 35.14, waccPct: 10.17, fy1: est(), urls: { growth: 'https://seekingalpha.com/symbol/NVDA/growth' }, ...patch })

describe('long-term contracts', () => {
  it('grades run from F to A+', () => {
    expect(GRADES[0]).toBe('F')
    expect(GRADES[12]).toBe('A+')
    expect(gradeRank('A-')).toBeGreaterThan(gradeRank('B+'))
    expect(gradeRank(null)).toBe(-1)
    expect(isGrade('B+')).toBe(true)
    expect(isGrade('E')).toBe(false)
  })

  it('validates estimates and calculator inputs', () => {
    expect(isEst(est())).toBe(true)
    expect(isEst(est({ low: 26 }))).toBe(false)               // low > avg
    expect(isEst(est({ analysts: 2.5 }))).toBe(false)
    expect(isLtInputs(inputs())).toBe(true)
    expect(isLtInputs(inputs({ waccPct: 0 }))).toBe(false)
    expect(isLtInputs(inputs({ ltgPct: -100 }))).toBe(false)
    expect(isLtInputs(inputs({ urls: { a: 'http://example.com' } }))).toBe(false)   // https only
    expect(isLtInputs(inputs({ fy2: est({ high: 1 }) }))).toBe(false)
    expect(isLtInputs({ asOf: '2026-11-30' })).toBe(false)                            // urls required
  })

  it('validates the planner preferences', () => {
    expect(isLtPins(emptyPins())).toBe(true)
    expect(isLtPins({ include: ['NVDA'], exclude: [], conviction: ['NVDA'] })).toBe(true)
    expect(isLtPins({ include: ['nvda'], exclude: [], conviction: [] })).toBe(false)
    expect(isLtPins({ include: [], exclude: [] })).toBe(false)
    expect(isLtExtras(['OPRA', 'BRK.B'])).toBe(true)
    expect(isLtExtras(Array.from({ length: 51 }, (_, i) => `A${i}`))).toBe(false)
    expect(isLtEtfReturn({ QQQ: 12, SPY: 9.5 })).toBe(true)
    expect(isLtEtfReturn({ QQQ: 250 })).toBe(false)
    expect(isLtEtfReturn([12])).toBe(false)
  })

  it('validates estimate years, sector medians and the checklist (invest3 §7 item 4)', () => {
    const years = [est({ label: 'FY2026', periodEnd: '2026-08-31', analysts: 16 }), est({ label: 'FY2027', periodEnd: '2027-08-31', analysts: 1 })]
    expect(isEstimateList(years)).toBe(true)                                   // a 1-analyst year is kept; the rules flag it
    expect(isEstimateList([years[1], years[0]])).toBe(false)                   // fiscal order
    expect(isEstimateList([years[0], years[0]])).toBe(false)
    expect(isEstimateList(Array.from({ length: 7 }, (_, i) => est({ periodEnd: `20${30 + i}-01-31` })))).toBe(false)
    expect(isLtInputs(inputs({ estimates: years }))).toBe(true)
    expect(isLtInputs(inputs({ estimates: [est({ low: 99 })] }))).toBe(false)
    expect(inputEstimates(inputs({ estimates: years }))).toEqual(years)
    expect(inputEstimates(inputs({ fy2: est({ periodEnd: '2028-01-31' }) })).map(e => e.periodEnd)).toEqual(['2027-01-31', '2028-01-31'])
    expect(inputEstimates({})).toEqual([])

    const med = { asOf: '2023-12-08', peTtm: 13.5, peFwd: 14.97, pegFwd: 1.53, ltgPct: 10.88, nmPct: 3.21 }
    expect(isLtSectorMed(med)).toBe(true)
    expect(isLtSectorMed({ asOf: '2023-12-08' })).toBe(true)
    expect(isLtSectorMed({ ...med, pegFwd: 0 })).toBe(false)
    expect(isLtSectorMed({ ...med, asOf: '8 Dec' })).toBe(false)
    expect(isLtSectorMed({ ...med, extra: 1 })).toBe(false)
    expect(isLtInputs(inputs({ sectorMed: med }))).toBe(true)
    expect(isLtInputs(inputs({ sectorMed: { ...med, nmPct: 101 } }))).toBe(false)

    const list = { thesis: 'Data-centre demand', risks: 'Export rules', articlesBull: 2, articlesBear: 2, countryRisk: false, cyclical: true, chartViewed: true }
    expect(isLtChecklist(list)).toBe(true)
    expect(isLtChecklist({})).toBe(true)
    expect(isLtChecklist({ thesis: 'x'.repeat(LT_CHECKLIST_TEXT_MAX + 1) })).toBe(false)
    expect(isLtChecklist({ articlesBull: 1.5 })).toBe(false)
    expect(isLtChecklist({ cyclical: 'yes' })).toBe(false)
    expect(isLtChecklist({ verdict: 'ok' })).toBe(false)
    expect(isLtInputs(inputs({ checklist: list }))).toBe(true)
    expect(isLtInputs(inputs({ checklist: { articlesBear: -1 } }))).toBe(false)
  })

  it('declares the value v2 and options result shapes', () => {
    const codes: ValueWarning[] = ['multiple_default', 'year_too_near', 'few_analysts', 'wacc_fallback']
    // MU sheet, lesson5-options fr 1-19-30 (invest3 §3.4).
    const mu: SecondWayResult = {
      method: 'fy_eps_pe_disc', label: 'FY2026', epsFY: 12.74, periodEnd: '2026-08-31', analysts: 16, years: 2.2, exitPe: 35, r: 0.12,
      futureValue: 445.9, valueToday: 347.5024, marginPct: 164.2001, buyBelow: 248.216, pass: true, warnings: [],
    }
    const path: ForwardPath = {
      kept: [{ label: 'FY1', pe: 7.97, analysts: 32 }], dropped: [{ label: 'FY4', pe: 7.2602, analysts: 1 }], sectorFwdPe: 15.25,
      withinFocus: true, firstAtOrBelow: 'FY1', yearsToSector: 1, falling: true,
    }
    const check: OptionCheck = { id: 'potential', mode: 'score', st: 'pass', v: { potentialPct: 141.08, min: 100 }, src: 'options-example@03:24–03:30' }
    expect([codes.length, mu.pass, path.yearsToSector, check.st]).toEqual([4, true, 1, 'pass'])
  })
})
