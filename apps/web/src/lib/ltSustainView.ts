/** What the ValueCard says about the sustainable growth (damodaran-additions-spec §א, Damodaran V-s8, LB-3): the notes
 * that explain where gSust comes from or why it is missing. Site only (ltSustainable.ts, synced to Deno, computes it).
 * The fiscal year is passed in when known; without it the text says "the latest fiscal year" and never guesses one. */
import type { LtSustain } from './ltTypes'
import { fiscalYearOf } from './ltValidity'

/** ValueCard's sustain prop from m.gs: the fiscal year named for gs.fyEnd (FY0's end, #65), or null. */
export function sustainProp(gs: LtSustain | null | undefined): { gs: LtSustain; fyYear: string | null } | null {
  return gs ? { gs, fyYear: fiscalYearOf(gs.fyEnd) } : null
}

export interface SustainNoteText { key: string; vars?: Record<string, string> }

export function sustainNotes(gs: LtSustain, fyYear: string | null): SustainNoteText[] {
  const out: SustainNoteText[] = []
  const fy = (withYear: string, without: string): SustainNoteText => (fyYear ? { key: withYear, vars: { y: fyYear } } : { key: without })
  if (gs.why === 'missing_equity') out.push({ key: 'Missing equity data for the period: not computed.' })
  else if (gs.why === 'non_positive') out.push({ key: 'Not defined: earnings or equity are not positive.' })
  else if (gs.why === 'missing_div') out.push({ key: 'The dividend for the latest year is missing.' })
  else if (gs.why === 'no_div_tag') out.push({ key: 'Dividend unknown (no tag in the SEC filings): checked against an upper bound, ROE.' })
  if (gs.div === 'stopped') {
    // Three cases (backend): FY0 reported 0 → stopped in FY0; the TTM reported 0 → stopped, with no year; FY0 and FY−1
    // have no dividend but an older year paid → the year is the latest unpaid one, not the year it stopped, so the text
    // says "since FY{y−1} at least" and never "stopped in".
    if (gs.divBasis === 'fy0') out.push(fy('The dividend stopped in FY{y} (reported 0).', 'The dividend stopped in the latest fiscal year (reported 0).'))
    else if (gs.divBasis === 'ttm') out.push({ key: 'The dividend stopped (reported 0).' })
    else {
      const prev = fyYear && /^\d{4}$/.test(fyYear) ? String(Number(fyYear) - 1) : null
      out.push(prev ? { key: 'No dividend since FY{y} at least (paid before); 0 assumed.', vars: { y: prev } } : { key: 'No dividend in the last two years (paid before); 0 assumed.' })
    }
  } else if (gs.divBasis === 'fy0') {
    out.push(fy('By FY{y}: the TTM has no full dividend line.', 'By the latest fiscal year: the TTM has no full dividend line.'))
  } else if (gs.div === 'reported_zero') {
    out.push({ key: 'Reported 0 dividend.' })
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
  'Missing equity data for the period: not computed.',
  'Not defined: earnings or equity are not positive.',
  'The dividend for the latest year is missing.',
  'The dividend stopped in FY{y} (reported 0).',
  'The dividend stopped in the latest fiscal year (reported 0).',
  'No dividend in the last two years (paid before); 0 assumed.',
  'No dividend since FY{y} at least (paid before); 0 assumed.',
  'The dividend stopped (reported 0).',
  'By FY{y}: the TTM has no full dividend line.',
  'By the latest fiscal year: the TTM has no full dividend line.',
  'No year paid a dividend: 0 assumed.',
  'ROE on end-of-period equity.',
  'Reported 0 dividend.',
  'Dividend unknown (no tag in the SEC filings): checked against an upper bound, ROE.',
  'at most {r} (upper bound: ROE)',
  'The g entered ({g}) is above the upper bound of the growth the company can fund, its ROE ({s}), even with no dividend. Damodaran, V-s8.',
]
