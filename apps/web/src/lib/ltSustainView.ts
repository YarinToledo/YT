/** What the ValueCard says about the sustainable growth (damodaran-additions-spec §א, Damodaran V-s8, LB-3): the notes
 * that explain where gSust comes from or why it is missing. Site only (ltSustainable.ts, synced to Deno, computes it).
 * The fiscal year is passed in when known; without it the text says "the latest fiscal year" and never guesses one. */
import type { LtSustain } from './ltTypes'

export interface SustainNoteText { key: string; vars?: Record<string, string> }

export function sustainNotes(gs: LtSustain, fyYear: string | null): SustainNoteText[] {
  const out: SustainNoteText[] = []
  const fy = (withYear: string, without: string): SustainNoteText => (fyYear ? { key: withYear, vars: { y: fyYear } } : { key: without })
  if (gs.why === 'missing_equity') out.push({ key: 'No equity on the balance sheet: not computed.' })
  else if (gs.why === 'non_positive') out.push({ key: 'Not defined: earnings or equity are not positive.' })
  else if (gs.why === 'missing_div') out.push({ key: 'The dividend for the latest year is missing.' })
  if (gs.div === 'stopped') {
    out.push(gs.divBasis === 'fy0'
      ? fy('The dividend stopped in FY{y} (reported 0).', 'The dividend stopped in the latest fiscal year (reported 0).')
      : { key: 'No dividend in the last two years (stopped?); 0 assumed.' })
  } else if (gs.divBasis === 'fy0') {
    out.push(fy('By FY{y}: the TTM has no full dividend line.', 'By the latest fiscal year: the TTM has no full dividend line.'))
  } else if (gs.div === 'assumed_zero' && gs.why == null) {
    out.push({ key: 'No year paid a dividend: 0 assumed.' })
  }
  if (gs.roeBasis === 'end' && gs.roe != null) out.push({ key: 'ROE on end-of-period equity.' })
  return out
}

/** The English keys SustainNote shows, for the Hebrew test. */
export const SUSTAIN_KEYS: readonly string[] = [
  'Growth the company can fund',
  'With buybacks counted as payout too: {b}',
  'The g entered ({g}) is above the growth the company can fund from its earnings at a steady ROE ({s}). It can fit if ROE rises or buybacks shrink the share count (Damodaran, V-s8).',
  'Information only: no rule reads it.',
  'No equity on the balance sheet: not computed.',
  'Not defined: earnings or equity are not positive.',
  'The dividend for the latest year is missing.',
  'The dividend stopped in FY{y} (reported 0).',
  'The dividend stopped in the latest fiscal year (reported 0).',
  'No dividend in the last two years (stopped?); 0 assumed.',
  'By FY{y}: the TTM has no full dividend line.',
  'By the latest fiscal year: the TTM has no full dividend line.',
  'No year paid a dividend: 0 assumed.',
  'ROE on end-of-period equity.',
]
