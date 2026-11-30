import { describe, expect, it } from 'vitest'
import { entryGuide } from './entryGuide'
import type { StrategyHit } from './strategyScan'

const hit = (p: Partial<StrategyHit>): StrategyHit => ({ strategy: 'dayAfter', symbol: 'X', name: null, date: '2026-11-27', price: 12.9, pass: true, checks: [], levels: null, refs: {}, ...p })

describe('entry guide', () => {
  it('day after: counts the day and expires after day 4', () => {
    expect(entryGuide(hit({ daysSince: 0 })).steps[0].vars).toEqual({ d: 2 })
    expect(entryGuide(hit({ daysSince: 2 })).mode).toBe('trigger')
    expect(entryGuide(hit({ daysSince: 3 })).mode).toBe('expired')
  })
  it('SC Swing lists the bracket from the computed levels', () => {
    const g = entryGuide(hit({ strategy: 'scSwing', levels: { entry: 8.61, stop: 7.39, target: 12.27, rr: 3 } }))
    expect(g.mode).toBe('plan')
    expect(g.steps[0].vars).toEqual({ e: '$8.61', lim: '$8.78' })
    expect(g.steps[2].vars).toEqual({ t: '$12.27', rr: 3 })
  })
  it('same-day strategies are marked for review with a calculator', () => {
    const g = entryGuide(hit({ strategy: 'scr' }))
    expect(g.mode).toBe('review')
    expect(g.calc).toMatchObject({ rr: 4, minStop: 0.06 })
  })
})
