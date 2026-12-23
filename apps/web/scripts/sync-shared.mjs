// Copies the scanner's pure modules into supabase/functions/_shared/scan so the scan-alert, day-plan and long-term Edge Functions
// (Deno) run the same rules as the app. Deno needs explicit .ts extensions; the Bar type comes from a one-line stub.
// It also writes worker/ibkr/nyse_calendar.json from marketClock.ts (NYSE_CALENDAR), so the Python worker uses the same
// session calendar. Reading the .ts file needs Node's built-in type stripping (Node 22.18+, 23.6+ or 24).
// Usage: npm run sync:shared   (src/lib/sharedSync.test.ts fails while a copy or the calendar is stale)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const SRC = join(here, '../src/lib')
export const OUT = join(here, '../../../supabase/functions/_shared/scan')
// Synced modules must be pure, have letter-only names and import only each other or `type { Bar } from './indicators'`.
export const FILES = [
  'strategyScan.ts', 'scanObserver.ts', 'entryCalc.ts', 'alerts.ts',
  // Today's trading plan engine (plan-spec-v2 §2)
  'marketClock.ts', 'intraday.ts', 'planTypes.ts', 'planRisk.ts', 'planTrack.ts', 'planDaily.ts', 'planIntraday.ts', 'planEngine.ts',
  // The day-plan function: stored day_plan rows and the Telegram alerts (spec §2, WP5/WP6)
  'planRows.ts', 'planAlerts.ts',
  // Known ETFs and leveraged funds, for the plan's 'Not an ETF' checks when no stock type is known
  'etfs.ts', 'leveraged.ts',
  // Long-term planner rules (lt spec §3) and the long-term function's data logic and digest (§3.2–3.7, §3.14)
  'shareClass.ts', 'ltTypes.ts', 'ltCriteria.ts', 'ltOptions.ts', 'ltValue.ts', 'ltRules.ts', 'ltDigest.ts',
  'ltFacts.ts', 'ltMetrics.ts', 'ltLifeCycle.ts', 'ltSector.ts', 'ltIndustry.ts', 'ltSustainable.ts', 'ltWiki.ts', 'ltNport.ts',
  // Saved fundamental scans over the same rules (saved-scan-and-dcf-spec part 2)
  'ltScan.ts',
]
export const CALENDAR_OUT = join(here, '../../../worker/ibkr/nyse_calendar.json')
/** Text of worker/ibkr/nyse_calendar.json for marketClock's NYSE_CALENDAR. */
export const calendarJson = (calendar) => JSON.stringify(calendar, null, 2) + '\n'
const HEADER = '// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.\n'
export const BAR_STUB = HEADER + 'export interface Bar { date: string; open: number; high: number; low: number; close: number; volume: number }\n'

export const transform = (text) => HEADER + text.replace(/from '\.\/([A-Za-z]+)'/g, "from './$1.ts'")

export function expected() {
  const out = { 'indicators.ts': BAR_STUB }
  for (const f of FILES) out[f] = transform(readFileSync(join(SRC, f), 'utf8'))
  return out
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(OUT, { recursive: true })
  for (const [name, text] of Object.entries(expected())) writeFileSync(join(OUT, name), text)
  console.log(`synced ${Object.keys(expected()).length} files to ${OUT}`)
  let clock
  try {
    clock = await import(pathToFileURL(join(SRC, 'marketClock.ts')).href)
  } catch (e) {
    console.error(`could not load marketClock.ts (${e.message}). Use Node 22.18+ or 24, which strip TypeScript types.`)
    process.exit(1)
  }
  writeFileSync(CALENDAR_OUT, calendarJson(clock.NYSE_CALENDAR))
  console.log(`wrote ${CALENDAR_OUT}`)
}
