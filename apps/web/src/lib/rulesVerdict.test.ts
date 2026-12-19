import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { rulesVerdict, VERDICT_TEXT, VERDICT_NOTE } from './rulesVerdict'
import type { RuleResult, ScreenRow } from './ltTypes'
import { translate } from './i18n'

const rule = (id: string, st: RuleResult['st'], mode: RuleResult['mode'] = 'gate'): RuleResult => ({ id, mode, st, v: {} })
const row = (status: ScreenRow['status'], rules: RuleResult[]): ScreenRow =>
  ({ s: 'ABC', status, score: 0, valFactor: null, grades: { prof: null, growth: null, val: null }, rules, flags: [] }) as unknown as ScreenRow
const he = (s: string, v?: Record<string, string | number>) => translate('he', s, v)

describe('rulesVerdict', () => {
  it('a passing row meets the entry rules', () => {
    expect(rulesVerdict(row('pass', [rule('cap', 'pass')]))).toEqual({ kind: 'pass', ids: [] })
  })
  it('a failing row gives at most 3 failed gates, failed gates first', () => {
    const v = rulesVerdict(row('fail', [rule('cap', 'unknown'), rule('profit', 'fail'), rule('debt', 'fail'), rule('val', 'fail'), rule('peg', 'fail')]))
    expect(v).toEqual({ kind: 'fail', ids: ['profit', 'debt', 'val'] })
  })
  it('a row short of a non-gate rule names that rule', () => {
    expect(rulesVerdict(row('near', [rule('cap', 'pass'), rule('peg', 'fail', 'score' as RuleResult['mode'])]))).toEqual({ kind: 'fail', ids: ['peg'] })
  })
  it('a failed gate hides failed score rules listed before it', () => {
    const score = 'score' as RuleResult['mode']
    const v = rulesVerdict(row('fail', [rule('peg', 'fail', score), rule('growth', 'fail', score), rule('debt', 'fail')]))
    expect(v).toEqual({ kind: 'fail', ids: ['debt'] })
  })
  it('info and off rules are never a reason, even when they fail', () => {
    const v = rulesVerdict(row('near', [rule('note', 'fail', 'info'), rule('old', 'fail', 'off'), rule('peg', 'fail', 'score' as RuleResult['mode'])]))
    expect(v).toEqual({ kind: 'fail', ids: ['peg'] })
    expect(rulesVerdict(row('near', [rule('cap', 'pass'), rule('note', 'fail', 'info')]))).toEqual({ kind: 'missing', ids: [] })
  })
  it('missing gate data, with no failure, is "missing"', () => {
    expect(rulesVerdict(row('data', [rule('cap', 'pass'), rule('debt', 'unknown'), rule('current', 'na')]))).toEqual({ kind: 'missing', ids: ['debt', 'current'] })
  })
  it('a company not collected yet is "missing" with no rule ids', () => {
    expect(rulesVerdict(null)).toEqual({ kind: 'missing', ids: [] })
  })
  it('the Hebrew wording is the one Yarin chose, with no recommendation words', () => {
    expect(he(VERDICT_TEXT.pass)).toBe('עומדת בכללים לכניסה')
    expect(he(VERDICT_TEXT.fail, { reasons: 'x' })).toBe('לא עומדת, כי: x')
    expect(he(VERDICT_TEXT.missing, { items: 'x' })).toBe('חסר נתון: x')
    expect(he(VERDICT_NOTE)).toBe('בדיקת כללים מהשיעורים, לא ייעוץ השקעות')
    for (const s of [...Object.values(VERDICT_TEXT), VERDICT_NOTE]) expect(he(s, { reasons: '', items: '' })).not.toMatch(/המלצה|קנה|מכור/)
  })
  it('the research page shows the verdict line under the stock outlook, and a shorter assessment card', () => {
    const src = readFileSync(new URL('../pages/Research.tsx', import.meta.url), 'utf8')
    const outlook = src.indexOf('<StockOutlook')
    const verdict = src.indexOf('<RulesVerdictLine')
    expect(outlook).toBeGreaterThan(0)
    expect(verdict).toBeGreaterThan(outlook)
    const card = src.slice(src.indexOf('function AssessmentCard('), src.indexOf('function DecisionForm('))
    expect(card).toMatch(/<details[^>]*>\s*<summary>\{t\('More details'\)\}<\/summary>[\s\S]*check-list/)
    expect(src).not.toMatch(/'Recommendation'|המלצה/)
  })
})
