import { describe, expect, it } from 'vitest'
import { LT_CRITERIA_V2 } from './ltCriteria'
import { demoInputs, demoMetrics } from './ltDemo'
import { screenAll } from './ltRules'

/** The snapshot was written on origin/main (d36522b) before the delta exposure was added, so this test compares the
 * rule screen with main, not before and after in the same code: the exposure is information only. */
describe('the call exposure is information only: the rule screen matches main', () => {
  it('RuleResult[] for every demo stock', () => {
    const today = '2026-12-21'
    const rules = screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today }).map(r => [r.s, r.rules])
    expect(rules).toMatchSnapshot()
  })
})
