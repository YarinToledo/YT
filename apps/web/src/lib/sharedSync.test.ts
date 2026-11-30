import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
// @ts-expect-error plain .mjs script without types
import { expected, OUT } from '../../scripts/sync-shared.mjs'

describe('supabase/functions/_shared/scan', () => {
  it('matches the app source (run npm run sync:shared if this fails)', () => {
    for (const [name, text] of Object.entries(expected() as Record<string, string>)) {
      expect(readFileSync(join(OUT, name), 'utf8'), name).toBe(text)
    }
  })
})
