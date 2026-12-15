import { describe, expect, it } from 'vitest'
import { LT_CRITERIA_V2 } from '../lib/ltCriteria'
import { demoInputs, demoMetrics } from '../lib/ltDemo'
import { screenAll } from '../lib/ltRules'

describe('industry tags change no rule (damodaran-additions-spec §ב: information only)', () => {
  it('RuleResult[] for every demo stock (snapshot written on origin/main 3bfc7c2 before this change)', () => {
    const today = '2026-12-21'
    expect(screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today }).map(r => [r.s, r.rules])).toMatchSnapshot()
  })
})
