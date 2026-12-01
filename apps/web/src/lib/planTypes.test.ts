import { describe, expect, it } from 'vitest'
import { isClosedStatus, makePlan, PLAN_STRATEGIES, PLAN_STRATEGY_IDS, planKey, r2, sideSign } from './planTypes'

describe('plan types', () => {
  it('lists the course strategies plus spring and the two IPO strategies', () => {
    expect(PLAN_STRATEGY_IDS).toEqual(['scSwing', 'dayAfter', 'boll1', 'boll2', 'gap', 'scm', 'scr', 'reversal', 'spring', 'ipoDay2', 'ipoSwing'])
    expect(PLAN_STRATEGIES.spring.sides).toEqual(['long', 'short'])
    expect(PLAN_STRATEGIES.ipoDay2.bars).toBe('15m')
    expect(PLAN_STRATEGIES.ipoSwing.horizon).toBe('multi')
  })
  it('plan key and defaults', () => {
    expect(planKey('2026-12-02', 'gap', 'ABC', 'long', 1)).toBe('2026-12-02:gap:ABC:long:1')
    const p = makePlan({ symbol: 'ABC', strategy: 'gap', side: 'short', entryDay: '2026-12-02', order: { type: 'STP', entry: 9.99, limit: null, tif: 'DAY' }, stop: 10.5, target: 8.97, risk: 0.51, seq: 2 })
    expect(p).toMatchObject({ key: '2026-12-02:gap:ABC:short:2', status: 'waiting', lastEntryDay: '2026-12-02', targetKind: 'R', fill: null, track: null, sessionsHeld: 0, notes: [], checks: [] })
    expect(makePlan({ ...p, lastEntryDay: null, target: null }).lastEntryDay).toBeNull()
    expect(makePlan({ symbol: 'X', strategy: 'scm', side: 'long', entryDay: '2026-12-02', order: p.order, stop: 1, target: null, risk: 1 }).targetKind).toBe('none')
  })
  it('helpers', () => {
    expect([sideSign('long'), sideSign('short')]).toEqual([1, -1])
    expect(r2(1.005 + 1e-9)).toBe(1.01)
    expect(isClosedStatus('stopped')).toBe(true)
    expect(isClosedStatus('triggered')).toBe(false)
  })
})
