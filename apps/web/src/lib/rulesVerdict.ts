import type { ScreenRow } from './ltTypes'

/** One line on the research page: does the company meet the lesson rules for entry? A rules check, never a recommendation. */
export type RulesVerdict = { kind: 'pass' | 'fail' | 'missing'; ids: string[] }

export const VERDICT_TEXT = {
  pass: 'Meets the entry rules',
  fail: 'Does not meet, because: {reasons}',
  missing: 'Missing data: {items}',
} as const
export const VERDICT_NOTE = 'A rules check from the lessons, not investment advice'
export const NOT_COLLECTED = 'the company is not in the collected data yet'

const MAX_REASONS = 3

/** pass, or fail with up to 3 failed rules (gates first), or missing with the gates that have no data. null = not collected. */
export function rulesVerdict(row: ScreenRow | null): RulesVerdict {
  if (!row) return { kind: 'missing', ids: [] }
  if (row.status === 'pass') return { kind: 'pass', ids: [] }
  const gateFails = row.rules.filter(r => r.mode === 'gate' && r.st === 'fail')
  const fails = gateFails.length ? gateFails : row.rules.filter(r => r.mode !== 'off' && r.mode !== 'info' && r.st === 'fail')
  if (fails.length) return { kind: 'fail', ids: fails.slice(0, MAX_REASONS).map(r => r.id) }
  const unknown = row.rules.filter(r => r.mode === 'gate' && (r.st === 'unknown' || r.st === 'na'))
  return { kind: 'missing', ids: unknown.slice(0, MAX_REASONS).map(r => r.id) }
}
