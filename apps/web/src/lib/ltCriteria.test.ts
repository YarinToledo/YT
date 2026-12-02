import { describe, expect, it } from 'vitest'
import {
  activeCriteria, CHECKLIST_ORDER, CITATION_RE, criteriaDiff, criteriaErrors, CRITERIA_SOURCES, CRITERIA_SOURCES_V2, getPath, isAssumption,
  isAssumptionSource, isLtCriteria, isLtCriteriaV1, leafPaths, LT_CRITERIA_V1, LT_CRITERIA_V2, normalizeCriteria, upgradeV1,
  type LtCriteria, type LtCriteriaV1,
} from './ltCriteria'

const clone = (): LtCriteriaV1 => JSON.parse(JSON.stringify(LT_CRITERIA_V1))
const clone2 = (): LtCriteria => JSON.parse(JSON.stringify(LT_CRITERIA_V2))
const withLeaf = (path: string, value: unknown, base: object = clone()): unknown => {
  const c = base as Record<string, unknown>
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
    expect(isLtCriteriaV1(clone())).toBe(true)
    expect(isLtCriteria(clone())).toBe(false)   // a v1 config is not the V2 shape
    const bad: [string, unknown][] = [
      ['v', 3], ['cap.mode', 'must'], ['cap.min', -1], ['prof.minGrade', 'E'], ['prof.keys', ['gm', 'pe']], ['growth.keys', []],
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
    const mine = withLeaf('value.minMarginPct', 50) as LtCriteriaV1
    const r = activeCriteria([{ version: 1, config: clone() }, { version: 3, config: { v: 1 } }, { version: 2, config: mine }])
    expect(r.version).toBe(2)
    expect(r.sourceFormat).toBe(1)
    expect(r.skipped).toEqual([3])
    expect(r.criteria.value.minMarginPct).toBe(50)
    expect(r.criteria).toEqual(upgradeV1(mine))
    expect(criteriaDiff(LT_CRITERIA_V1, mine)).toEqual([{ path: 'value.minMarginPct', from: 40, to: 50 }])
    expect(getPath(LT_CRITERIA_V1, 'review.topTen.count')).toBe(10)
  })
})

/** invest3-merged §2.4: every leaf version 2 changes or adds. */
const V2_DIFF = [
  'v', 'signals.epsRevisions', 'signals.chart', 'netMargin.mode', 'ltg.mode', 'peg.mode', 'peg.basis',
  'fwdPath.mode', 'fwdPath.focusYears', 'fwdPath.ignoreYearUnder', 'peVsSector.goodAbsolutePe', 'gaapGap.mode', 'gaapGap.flagPct',
  'debt.basis', 'debt.maxDebtToCap', 'debt.flagDebtAboveCash',
  'value.method', 'value.secondWay.mode', 'value.secondWay.epsYear', 'value.secondWay.roundYears',
  'thesis.requireRisks', 'riskFlags.mode', 'riskFlags.country', 'riskFlags.cyclical',
  'portfolio.requireNonTech', 'portfolio.riskBands', 'portfolio.maxDrawdownPct',
  'options.longDated.mode', 'options.longDated.buyOnly', 'options.longDated.requireLongTermPass', 'options.longDated.minDaysToExpiry',
  'options.longDated.expiry', 'options.longDated.minStrikeAbovePct', 'options.longDated.maxStrikeAbovePct', 'options.longDated.minPotentialPct',
  'options.exit.mode', 'options.exit.lossAlertPct', 'options.exit.sellOnlyOnFundamentalChange', 'options.exit.expiryReminderDays', 'options.exit.profitTargetPct',
  'options.sizing.contractsDefault', 'options.sizing.maxPremiumPctOfPortfolio',
  'review.topTen.maxPe', 'review.topTen.reequalize', 'review.trim.mode', 'review.trim.peAbove', 'review.trim.minGainPct',
  'review.addOnDrop.mode', 'review.addOnDrop.index', 'review.addOnDrop.stepPctMin', 'review.addOnDrop.stepPctMax', 'review.evaluationPeriod',
]
const NEW_MODES = ['netMargin.mode', 'ltg.mode', 'peg.mode', 'fwdPath.mode', 'gaapGap.mode', 'riskFlags.mode', 'value.secondWay.mode',
  'options.longDated.mode', 'options.exit.mode', 'review.trim.mode', 'review.addOnDrop.mode']

describe('long-term rule set v2', () => {
  it('every V2 leaf cited or A', () => {
    const leaves = leafPaths(LT_CRITERIA_V2).sort()
    expect(Object.keys(CRITERIA_SOURCES_V2).sort()).toEqual(leaves)
    for (const p of leaves) {
      const src = CRITERIA_SOURCES_V2[p]
      expect(isAssumptionSource(src) || CITATION_RE.test(src), `${p}: ${src}`).toBe(true)
    }
    // V1 sources stay as they were; §2.5 appends to them.
    expect(CRITERIA_SOURCES_V2['quick.min']).toBe(CRITERIA_SOURCES['quick.min'])
    expect(CRITERIA_SOURCES_V2['articles.minTotal']).toMatch(/^invest-summary@13:37–13:44.*invest-workshop-2@1:29:04–1:29:06/)
    expect(CRITERIA_SOURCES_V2['debt.maxDebtToCap']).toMatch(/^A; growth@04:17–04:32/)
    expect(isAssumption('debt.maxDebtToCap')).toBe(true)
    expect(isAssumption('debt.maxDebtToCap', CRITERIA_SOURCES)).toBe(false)
    expect(isAssumption('options.longDated.minPotentialPct')).toBe(false)
    expect(CHECKLIST_ORDER.indexOf('chart')).toBe(CHECKLIST_ORDER.indexOf('articles') + 1)
  })

  it('V2 diff from V1 equals §2.4', () => {
    const diff = criteriaDiff(LT_CRITERIA_V1, LT_CRITERIA_V2)
    expect(diff.map(d => d.path).sort()).toEqual([...V2_DIFF].sort())
    // Exactly 2 V1 leaves change value, plus v; every other path is new.
    const v1Leaves = new Set(leafPaths(LT_CRITERIA_V1))
    expect(diff.filter(d => v1Leaves.has(d.path))).toEqual([
      { path: 'v', from: 1, to: 2 },
      { path: 'signals.epsRevisions', from: false, to: true },
      { path: 'debt.maxDebtToCap', from: 0.04, to: 0.10 },
    ])
    // The Rules tab diffs against the lifted V1: only values differ, no leaf is missing on either side.
    const lifted = criteriaDiff(upgradeV1(LT_CRITERIA_V1), LT_CRITERIA_V2)
    expect(lifted.every(d => d.from !== undefined && d.to !== undefined)).toBe(true)
    expect(lifted.map(d => d.path)).toContain('debt.basis')
    expect(lifted.map(d => d.path)).not.toContain('v')
  })

  it('upgradeV1 changes no V1 outcome', () => {
    const up = upgradeV1(LT_CRITERIA_V1)
    expect(criteriaErrors(up)).toEqual([])
    expect(isLtCriteria(up)).toBe(true)
    expect(leafPaths(up).sort()).toEqual(leafPaths(LT_CRITERIA_V2).sort())
    for (const p of leafPaths(LT_CRITERIA_V1)) if (p !== 'v') expect(getPath(up, p), p).toEqual(getPath(LT_CRITERIA_V1, p))
    for (const p of NEW_MODES) expect(getPath(up, p), p).toBe('off')
    expect(up.debt).toEqual({ mode: 'score', basis: 'gross', maxDebtToCap: 0.04, flagNetDebtAboveCap: true, flagDebtAboveCash: false })
    expect(up.value.method).toBe('eps5y_pe_wacc')
    expect(up.signals).toEqual({ momentum: false, epsRevisions: false, chart: false })
    expect([up.thesis.requireRisks, up.portfolio.requireNonTech, up.portfolio.riskBands, up.portfolio.maxDrawdownPct]).toEqual([false, false, null, null])
    expect([up.peVsSector.goodAbsolutePe, up.review.topTen.maxPe, up.review.topTen.reequalize, up.review.evaluationPeriod]).toEqual([null, null, 'optional', 'day'])
    expect(up.options.sizing).toEqual(LT_CRITERIA_V2.options.sizing)
    // A copy: the source stays untouched.
    up.portfolio.etfs[0].pct = 1
    expect(LT_CRITERIA_V1.portfolio.etfs[0].pct).toBe(15)
    expect(normalizeCriteria(LT_CRITERIA_V1)).toEqual(upgradeV1(LT_CRITERIA_V1))
    expect(normalizeCriteria(LT_CRITERIA_V2)).toBe(LT_CRITERIA_V2)
    expect(normalizeCriteria({ v: 3 })).toBeNull()
  })

  it('rejects bad V2 ranges', () => {
    expect(criteriaErrors(LT_CRITERIA_V2)).toEqual([])
    const bad: [string, unknown][] = [
      ['v', 3], ['signals.chart', 'yes'], ['netMargin.mode', 'must'], ['peg.basis', 'gaap'], ['fwdPath.focusYears', 0], ['fwdPath.focusYears', 1.5],
      ['fwdPath.ignoreYearUnder', -1], ['peVsSector.goodAbsolutePe', 0], ['gaapGap.flagPct', 0], ['debt.basis', 'total'], ['debt.flagDebtAboveCash', 1],
      ['value.method', 'dcf'], ['value.secondWay.epsYear', 'fy4'], ['value.secondWay.roundYears', 2], ['value.secondWay.mode', 'x'],
      ['thesis.requireRisks', null], ['riskFlags.country', 'y'], ['portfolio.requireNonTech', 0], ['portfolio.riskBands', [30]],
      ['portfolio.riskBands', [30, 150]], ['portfolio.maxDrawdownPct', 0], ['options.longDated.minDaysToExpiry', 2000],
      ['options.longDated.expiry', 'nearest'], ['options.longDated.minStrikeAbovePct', -60], ['options.longDated.maxStrikeAbovePct', 101],
      ['options.longDated.minPotentialPct', -1], ['options.exit.lossAlertPct', 0], ['options.exit.expiryReminderDays', 0.5],
      ['options.exit.profitTargetPct', 0], ['options.sizing.contractsDefault', 0], ['options.sizing.maxPremiumPctOfPortfolio', 101],
      ['review.topTen.maxPe', 0], ['review.topTen.reequalize', 'monthly'], ['review.trim.peAbove', 0], ['review.trim.minGainPct', -1],
      ['review.addOnDrop.index', 'q q'], ['review.addOnDrop.stepPctMin', 0], ['review.addOnDrop.stepPctMax', 60], ['review.evaluationPeriod', 'week'],
      ['debt.maxDebtToCap', -0.1],   // the V1 checks still hold
    ]
    for (const [p, v] of bad) expect(criteriaErrors(withLeaf(p, v, clone2())), p).toContain(p)
    // Cross-field rules.
    expect(criteriaErrors(withLeaf('options.longDated.maxStrikeAbovePct', 5, withLeaf('options.longDated.minStrikeAbovePct', 10, clone2()) as object)))
      .toEqual(['options.longDated.maxStrikeAbovePct'])
    expect(criteriaErrors(withLeaf('options.longDated.maxStrikeAbovePct', null, clone2()))).toEqual([])
    expect(criteriaErrors(withLeaf('review.addOnDrop.stepPctMin', 20, clone2()))).toEqual(['review.addOnDrop.stepPctMin'])
    expect(criteriaErrors(withLeaf('portfolio.riskBands', [50, 30], clone2()))).toEqual(['portfolio.riskBands'])
    expect(criteriaErrors(withLeaf('portfolio.riskBands', null, clone2()))).toEqual([])
    expect(criteriaErrors(withLeaf('cap.preferredMin', 1e8, clone2()))).toEqual(['cap.preferredMin'])
    // A v2 config missing a new group, and a v1 config carrying one.
    const { gaapGap: _g, ...noGap } = clone2()
    expect(criteriaErrors(noGap)).toEqual(expect.arrayContaining(['gaapGap.mode', 'gaapGap.flagPct']))
    expect(criteriaErrors({ ...clone(), ltg: { mode: 'score' } })).toEqual(['ltg.mode'])
    expect(criteriaErrors({ ...clone2(), v: 1 })).toContain('signals.chart')
  })

  it('a stored v1 row stays v1 after a v2 row is invalid', () => {
    const badV2 = withLeaf('fwdPath.focusYears', 9, clone2())
    const r = activeCriteria([{ version: 1, config: clone() }, { version: 2, config: badV2 }])
    expect(r).toEqual({ version: 1, builtIn: 2, sourceFormat: 1, criteria: upgradeV1(LT_CRITERIA_V1), skipped: [2] })
    expect(r.criteria.debt.maxDebtToCap).toBe(0.04)
    // A valid v2 row wins over a lower v1 row; no rows → the built-in V2.
    const mine = withLeaf('gaapGap.flagPct', 25, clone2())
    expect(activeCriteria([{ version: 1, config: clone() }, { version: 2, config: mine }])).toMatchObject({ version: 2, sourceFormat: 2, criteria: mine, skipped: [] })
    expect(activeCriteria([])).toEqual({ version: null, builtIn: 2, sourceFormat: 2, criteria: LT_CRITERIA_V2, skipped: [] })
    expect(activeCriteria([{ version: 1, config: { v: 2 } }])).toEqual({ version: null, builtIn: 2, sourceFormat: 2, criteria: LT_CRITERIA_V2, skipped: [1] })
  })
})
