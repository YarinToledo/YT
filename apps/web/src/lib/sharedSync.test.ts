import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
// @ts-expect-error plain .mjs script without types
import { CALENDAR_OUT, calendarJson, expected, FILES, OUT } from '../../scripts/sync-shared.mjs'
import { NYSE_CALENDAR } from './marketClock'

describe('supabase/functions/_shared/scan', () => {
  it('matches the app source (run npm run sync:shared if this fails)', () => {
    for (const [name, text] of Object.entries(expected() as Record<string, string>)) {
      expect(readFileSync(join(OUT, name), 'utf8'), name).toBe(text)
    }
  })

  it('syncs what the day-plan function imports (engine, stored rows, alerts)', () => {
    for (const f of ['planEngine.ts', 'planRows.ts', 'planAlerts.ts', 'planRisk.ts', 'intraday.ts', 'marketClock.ts']) expect(FILES as string[]).toContain(f)
  })

  it('every synced module imports only other synced modules or the Bar stub', () => {
    const synced = new Set([...(FILES as string[]).map(f => f.replace(/\.ts$/, '')), 'indicators'])
    for (const f of FILES as string[]) {
      const src = readFileSync(join(OUT, f), 'utf8')
      const deps = [...src.matchAll(/from '([^']+)'/g)].map(m => m[1])
      for (const d of deps) {
        expect(d, `${f} imports ${d}`).toMatch(/^\.\/[A-Za-z]+\.ts$/)
        expect(synced.has(d.slice(2, -3)), `${f} imports ${d}, which is not synced`).toBe(true)
      }
      expect(src, f).not.toMatch(/Date\.now\(\)|new Date\(\)|localStorage|from 'react'/)
    }
  })
})

describe('worker/ibkr/nyse_calendar.json', () => {
  it('matches marketClock.NYSE_CALENDAR (run npm run sync:shared if this fails)', () => {
    expect(readFileSync(CALENDAR_OUT, 'utf8')).toBe(calendarJson(NYSE_CALENDAR))
  })
})
