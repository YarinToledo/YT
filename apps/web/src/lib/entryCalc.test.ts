import { describe, expect, it } from 'vitest'
import { triggerLevels } from './entryCalc'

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
