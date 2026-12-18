// UI cleanup 18.12, items 3 and 4: the long-term page drops the review conditions, the risk profile and bad year and the
// portfolio target cards, and every options screen. The pure libraries (ltOptions, ltDelta, ltPlan) stay with their tests.
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ALLOCATION_HE } from '../../lib/allocation-he'

const src = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8')
const planTab = src('./PlanTab.tsx')
const Q = "'" // a quote kept apart, so the Hebrew-key scan in ltApi.test does not read these templates as keys

describe('item 3: three long-term cards are gone', () => {
  for (const title of ['Portfolio target', 'Risk profile and a bad year', 'Review conditions']) {
    it(`PlanTab has no "${title}" card`, () => expect(planTab).not.toContain(`t(${Q}${title}${Q})`))
  }
  it('the components are gone too', () => {
    for (const c of ['function TargetCard', 'function RiskCard', 'function ReviewCard']) expect(planTab).not.toContain(c)
  })
})

describe('item 4: no options on the screens', () => {
  it('PlanTab has no options tile, card, chart or field', () => {
    for (const s of ["t('Options sleeve')", 'LongCallCard', 'PayoffChart', 'DeltaExposure', 'lt-opts', "from '../../lib/ltOptions'"]) expect(planTab).not.toContain(s)
  })
  it('the model form is slots and conviction only', () => {
    expect(planTab).toContain("t('Slots and conviction')")
    expect(planTab).not.toContain('Slots, conviction and options')
  })
  it('the options-only components are deleted', () => {
    expect(existsSync(fileURLToPath(new URL('./DeltaExposure.tsx', import.meta.url)))).toBe(false)
    expect(existsSync(fileURLToPath(new URL('./LongCallCard.test.ts', import.meta.url)))).toBe(false)
  })
  it('the rules tab shows no options group or options rows', () => {
    const rules = src('./RulesTab.tsx')
    expect(rules).toMatch(/isVisibleRule = \(path: string\) => !path\.startsWith\('options\.'\)/)
    for (const s of ["options: 'Options'", 'optionsPctMin', 'optionsPctMax', "'exit.mode'"]) expect(rules).not.toContain(s)
  })
  it('the portfolio builder hint no longer mentions options, in either language', () => {
    expect(src('../PortfolioBuilder.tsx')).not.toMatch(/for options/)
    for (const [en, he] of Object.entries(ALLOCATION_HE)) {
      expect(en).not.toMatch(/options/i)
      expect(he).not.toContain('אופציות')
    }
  })
})
