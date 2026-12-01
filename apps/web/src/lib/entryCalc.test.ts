import { describe, expect, it } from 'vitest'
import { stopLimitPrice, triggerLevels, triggerLevelsFor, triggerLevelsShort } from './entryCalc'

describe('trigger levels', () => {
  it('buy-stop a cent above the high, stop a cent below the low, target at R', () => {
    expect(triggerLevels(13.5, 12.8, 1.7)).toEqual({ entry: 13.51, stop: 12.79, target: 14.73, risk: 0.72, rr: 1.7 })
  })
  it('widens the stop to a minimum distance and rejects bad input', () => {
    expect(triggerLevels(4.0, 3.98, 2, 0.01, 0.06)).toMatchObject({ entry: 4.01, stop: 3.95, risk: 0.06 })
    expect(triggerLevels(3, 4, 2)).toBeNull()
    expect(triggerLevels(0, 0, 2)).toBeNull()
  })
})

describe('short trigger levels', () => {
  it('sell-stop a cent below the low, stop a cent above the high, target R below the entry', () => {
    // PGR gap-down short from lesson3 fr 1-32-45: sell below 119.75, stop above 124.32
    expect(triggerLevelsShort(124.31, 119.76, 2)).toEqual({ entry: 119.75, stop: 124.32, target: 110.61, risk: 4.57, rr: 2 })
  })
  it('mirrors the long levels around the candle', () => {
    const l = triggerLevels(13.5, 12.8, 2)!, s = triggerLevelsShort(13.5, 12.8, 2)!
    expect(s.risk).toBe(l.risk)
    expect(r2(s.entry - s.target)).toBe(r2(l.target - l.entry))
  })
  it('widens the stop to a minimum distance and rejects bad input or a target at or below $0', () => {
    expect(triggerLevelsShort(4.0, 3.98, 2, 0.01, 0.06)).toMatchObject({ entry: 3.97, stop: 4.03, risk: 0.06 })
    expect(triggerLevelsShort(3, 4, 2)).toBeNull()
    expect(triggerLevelsShort(2, 0.5, 2)).toBeNull()
  })
  it('picks the side', () => {
    expect(triggerLevelsFor('long', 13.5, 12.8, 2)).toEqual(triggerLevels(13.5, 12.8, 2))
    expect(triggerLevelsFor('short', 13.5, 12.8, 2)).toEqual(triggerLevelsShort(13.5, 12.8, 2))
  })
})

describe('stop-limit price', () => {
  it('is the entry × (1 ± pct) to the cent', () => {
    expect(stopLimitPrice(3.38, 0.02)).toBe(3.45)
    expect(stopLimitPrice(10, 0.02)).toBe(10.2)
    expect(stopLimitPrice(10, 0.02, 'short')).toBe(9.8)
    expect(stopLimitPrice(3.37, 0.02, 'short')).toBe(3.3)
  })
})

const r2 = (n: number) => Math.round(n * 100) / 100
