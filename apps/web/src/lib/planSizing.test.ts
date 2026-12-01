import { describe, expect, it } from 'vitest'
import { riskBudget, sizePlan } from './planSizing'
import { makePlan } from './planTypes'

const gap = makePlan({ symbol: 'ABC', strategy: 'gap', side: 'long', entryDay: '2026-12-02', order: { type: 'STP', entry: 13.51, limit: null, tif: 'DAY' },
  stop: 12.99, target: 14.55, targetR: 2, risk: 0.52, exitBy: '15:55' })

describe('risk budget', () => {
  it('uses the dollar unit when riskUnit is usd, else equity × risk %', () => {
    expect(riskBudget({ riskUnit: 'usd', riskUsd: '10' }, 1000, 1.5)).toEqual({ unit: 'usd', riskUsd: 10, fromPct: 15, suggestedUsd: 10 })
    expect(riskBudget({ riskUnit: 'usd', riskUsd: 25 }, 1000, 1.5).riskUsd).toBe(25)
    expect(riskBudget({ riskUnit: 'pct', riskUsd: '10' }, 1000, 1.5)).toMatchObject({ unit: 'pct', riskUsd: 15 })
    expect(riskBudget({}, 2000, 1)).toMatchObject({ unit: 'pct', riskUsd: 20 })
    expect(riskBudget({ riskUnit: 'usd', riskUsd: '' }, 1000, 1.5).riskUsd).toBeNull()
    expect(riskBudget({ riskUnit: 'usd', riskUsd: 'abc' }, 1000, 1.5).riskUsd).toBeNull()
    expect(riskBudget({}, 0, 1.5).riskUsd).toBeNull()
  })
})

describe('sizePlan', () => {
  it('$ vs % sizing gives different share counts for the same plan', () => {
    const usd = sizePlan(gap, riskBudget({ riskUnit: 'usd', riskUsd: '10' }, 1000, 1.5).riskUsd, { equity: 1000 })
    const pct = sizePlan(gap, riskBudget({ riskUnit: 'pct' }, 1000, 1.5).riskUsd, { equity: 1000 })
    expect(usd).toMatchObject({ ok: true, shares: 19, targetR: 2, provisional: false })
    expect(pct).toMatchObject({ ok: true, shares: 28 })
    if (!usd.ok) throw new Error('unreachable')
    expect(usd.riskAmount).toBeCloseTo(19 * 0.52)
    expect(usd.positionValue).toBeCloseTo(19 * 13.51)
    expect(usd.costR).toBeCloseTo(0.65)
    expect(usd.netTargetR).toBeCloseTo(1.35)
    expect(usd.warnings).toEqual([])
  })
  it('errors are English keys; option 2 sizes on its provisional risk', () => {
    expect(sizePlan(gap, null, { equity: 1000 })).toEqual({ ok: false, error: 'Set a risk unit in dollars or a risk percent to see share counts.' })
    expect(sizePlan(gap, 0.3, { equity: 1000 })).toMatchObject({ ok: false, vars: { usd: '$0.30' } })
    const b2 = makePlan({ symbol: 'SPY', strategy: 'boll2', side: 'long', entryDay: '2026-12-02', order: { type: 'LMT', entry: 196, limit: 196, tif: 'DAY' },
      stop: null, target: 200, targetKind: 'mid', risk: 1.96 })
    expect(sizePlan(b2, 100, { equity: 100_000 })).toMatchObject({ ok: true, shares: 51, provisional: true })
  })
  it('warns when the position is large for the account', () => {
    const s = sizePlan(gap, 100, { equity: 300 })
    expect(s.ok && s.warnings.length).toBe(1)
  })
})
