// Copies the scanner's pure modules into supabase/functions/_shared/scan so the scan-alert Edge Function (Deno) runs
// the same rules as the app. Deno needs explicit .ts extensions; the Bar type comes from a one-line stub.
// Usage: npm run sync:shared   (src/lib/sharedSync.test.ts fails while the copy is stale)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const SRC = join(here, '../src/lib')
export const OUT = join(here, '../../../supabase/functions/_shared/scan')
export const FILES = ['strategyScan.ts', 'entryCalc.ts', 'alerts.ts']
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
}
