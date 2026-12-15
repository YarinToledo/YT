import { describe, expect, it } from 'vitest'
import { LT_CRITERIA_V2 } from '../lib/ltCriteria'
import { demoInputs, demoMetrics } from '../lib/ltDemo'
import { screenAll } from '../lib/ltRules'

const today = '2026-12-21'

describe('interest coverage next to S11 and S12 changes no rule (in-product.md gap 8: display only)', () => {
  it('RuleResult[] for every demo stock (snapshot written on origin/main fbd526d before this change)', () => {
    expect(screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today }).map(r => [r.s, r.rules])).toMatchSnapshot()
  })
})
