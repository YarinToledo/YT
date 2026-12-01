import { describe, expect, it } from 'vitest'
import { emptyPins, GRADES, gradeRank, isEst, isGrade, isLtEtfReturn, isLtExtras, isLtInputs, isLtPins, type Est, type LtInputs } from './ltTypes'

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
})
