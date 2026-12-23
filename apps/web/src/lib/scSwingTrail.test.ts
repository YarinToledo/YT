import { plannerHref, originalSwingStop } from '../components/PlanRow'
import { expect, it } from 'vitest'
import { makePlan } from './planTypes'
import { advanceDailyPlan, trackPlan } from './planTrack'
import { sizePlan } from './planSizing'
import { stopLimitPrice } from './entryCalc'

it('keeps original sizing when the stop trails above the trigger, then exits on the next session low', () => {
  const plan = makePlan({
    symbol: 'YAAS', strategy: 'scSwing', side: 'long', entryDay: '2026-12-17', lastEntryDay: '2026-12-21',
    order: { type: 'STP LMT', entry: 4.28, limit: stopLimitPrice(4.28, 0.02), tif: 'GTC' },
    stop: 3.49, target: 6.65, targetR: 3, risk: 0.79,
  })
  const held = advanceDailyPlan(plan, [
    { date:'2026-12-17', open:4.35, high:5.0484, low:3.7001, close:4.92, volume:412091 },
    { date:'2026-12-18', open:4.95, high:5.7, low:4.51, close:4.51, volume:243389 },
  ])
  expect(held).toMatchObject({ status:'triggered', fill:{ price:4.35 }, stop:4.50, risk:0.79, target:6.65 })
  expect(originalSwingStop(plan)).toBeNull()
  expect(originalSwingStop(held)).toBe(3.49)
  expect(new URL(plannerHref(held),'https://example.invalid').searchParams.get('stop')).toBe('3.49')
  const size = sizePlan(held,15.01,{ equity:10000 })
  expect(size).toMatchObject({ ok:true, shares:19 })
  if (size.ok) expect(size.riskAmount).toBeCloseTo(15.01)
  const next = trackPlan(held, [
    { time:'09:30', min:570, open:4.65, high:4.741, low:4.6, close:4.6, volume:5772 },
    { time:'09:35', min:575, open:4.5597, high:4.73, low:4.53, close:4.73, volume:1617 },
    { time:'09:40', min:580, open:4.71, high:4.72, low:4.71, close:4.72, volume:1068 },
    { time:'09:45', min:585, open:4.71, high:4.71, low:4.71, close:4.71, volume:120 },
    { time:'09:50', min:590, open:4.655, high:4.655, low:4.06, close:4.4, volume:44616 },
  ],{ day:'2026-12-21', barMin:5 })
  expect(next).toMatchObject({ status:'stopped', exit:{ price:4.50, time:'09:50' } })
})
