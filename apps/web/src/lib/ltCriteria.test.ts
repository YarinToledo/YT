import { describe, expect, it } from 'vitest'
import {
  activeCriteria, CITATION_RE, criteriaDiff, criteriaErrors, CRITERIA_SOURCES, getPath, isAssumption, isAssumptionSource, isLtCriteria,
  leafPaths, LT_CRITERIA_V1, type LtCriteria,
} from './ltCriteria'

const clone = (): LtCriteria => JSON.parse(JSON.stringify(LT_CRITERIA_V1))
const withLeaf = (path: string, value: unknown): unknown => {
  const c = clone() as unknown as Record<string, unknown>
  const keys = path.split('.'), last = keys.pop()!
  let o = c
  for (const k of keys) o = o[k] as Record<string, unknown>
  o[last] = value
  return c
}

describe('long-term rule set v1', () => {
  it('every leaf cited or A', () => {
    const leaves = leafPaths(LT_CRITERIA_V1).sort()
    expect(Object.keys(CRITERIA_SOURCES).sort()).toEqual(leaves)
    for (const p of leaves) {
      const src = CRITERIA_SOURCES[p]
      expect(isAssumptionSource(src) || CITATION_RE.test(src), `${p}: ${src}`).toBe(true)
    }
    expect(isAssumption('stats.scale')).toBe(true)
    expect(isAssumption('value.minMarginPct')).toBe(false)
  })

  it('holds the merged course values', () => {
    const c = LT_CRITERIA_V1
    expect([c.cap.mode, c.cap.min, c.cap.preferredMin, c.cap.preferredMode, c.cap.smallUnder]).toEqual(['gate', 3e8, 2e9, 'score', 1e9])
    expect([c.value.mode, c.value.years, c.value.minMarginPct, c.value.preferredMarginPct, c.value.checkAt]).toEqual(['gate', 5, 40, 50, 'mid'])
    expect([c.analysts.mode, c.analysts.warnUnder, c.analysts.cautionUnder]).toEqual(['gate', 5, 10])
    expect([c.prof.mode, c.growth.mode, c.val.mode]).toEqual(['info', 'info', 'info'])   // grades are not gates
    expect(c.debt).toEqual({ mode: 'score', maxDebtToCap: 0.04, flagNetDebtAboveCap: true })
    expect(c.signals).toEqual({ momentum: false, epsRevisions: false })
    expect(c.portfolio.etfs.reduce((s, e) => s + e.pct, 0) + c.portfolio.slots * c.portfolio.stockPct).toBe(100)
    expect(c.review.topTen).toMatchObject({ monthDay: '01-01', sourceEtf: 'QQQ', count: 10, weighting: 'equal' })
  })

  it('accepts v1 and rejects bad ranges', () => {
    expect(criteriaErrors(LT_CRITERIA_V1)).toEqual([])
    expect(isLtCriteria(clone())).toBe(true)
    const bad: [string, unknown][] = [
      ['v', 2], ['cap.mode', 'must'], ['cap.min', -1], ['prof.minGrade', 'E'], ['prof.keys', ['gm', 'pe']], ['growth.keys', []],
      ['val.weights', [2, 0]], ['quant.min', 6], ['sector.minShareAboveMedian', 1.5], ['debt.maxDebtToCap', -0.1],
      ['value.years', 0], ['value.years', 2.5], ['value.checkAt', 'avg'], ['value.fallbackWaccPct', 0], ['analysts.warnUnder', -1],
      ['stats.scale', 'sa'], ['portfolio.etfs', [{ symbol: 'qqq', pct: 15 }]], ['portfolio.maxSectorPct', 0],
      ['review.topTen.monthDay', '02-30'], ['review.topTen.sourceEtf', 'q q'], ['review.stopLossPct', 0],
    ]
    for (const [p, v] of bad) expect(criteriaErrors(withLeaf(p, v)), p).toContain(p)
    // Cross-field ranges.
    expect(criteriaErrors(withLeaf('cap.preferredMin', 1e8))).toEqual(['cap.preferredMin'])
    expect(criteriaErrors(withLeaf('value.preferredMarginPct', 30))).toEqual(['value.preferredMarginPct'])
    expect(criteriaErrors(withLeaf('analysts.cautionUnder', 4))).toEqual(['analysts.cautionUnder'])
    expect(criteriaErrors(withLeaf('val.weights', [1]))).toEqual(['val.weights'])
    expect(criteriaErrors(withLeaf('portfolio.stockPct', 6))).toEqual(['portfolio.stockPct'])   // 50 + 10 × 6 > 100
    expect(criteriaErrors(withLeaf('articles.minBullish', 3))).toEqual(['articles.minTotal'])
    // Unknown and missing leaves.
    expect(criteriaErrors({ ...clone(), extra: 1 })).toContain('extra')
    const { quick: _q, ...noQuick } = clone()
    expect(criteriaErrors(noQuick)).toEqual(expect.arrayContaining(['quick.mode', 'quick.min']))
    expect(criteriaErrors(null)).toEqual(['config'])
  })

  it('picks the highest valid stored version and diffs against v1', () => {
    const v2 = withLeaf('value.minMarginPct', 50) as LtCriteria
    const r = activeCriteria([{ version: 1, config: clone() }, { version: 3, config: { v: 1 } }, { version: 2, config: v2 }])
    expect(r.version).toBe(2)
    expect(r.skipped).toEqual([3])
    expect(r.criteria.value.minMarginPct).toBe(50)
    expect(activeCriteria([])).toEqual({ version: null, criteria: LT_CRITERIA_V1, skipped: [] })
    expect(criteriaDiff(LT_CRITERIA_V1, v2)).toEqual([{ path: 'value.minMarginPct', from: 40, to: 50 }])
    expect(getPath(LT_CRITERIA_V1, 'review.topTen.count')).toBe(10)
  })
})
