import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'

/** qa security review 2026-Q4, L-1 (Supabase linter function_search_path_mutable): every SQL function the
 * migrations define ends up with a fixed search_path. Walks the migrations in order, so a later
 * `alter function … set search_path` or a redefinition counts, as it does in the database. */
const dir = new URL('../../../../supabase/migrations/', import.meta.url)
const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort()

function pinnedState(): Map<string, { pinned: boolean; file: string }> {
  const state = new Map<string, { pinned: boolean; file: string }>()
  const name = (raw: string) => raw.replace(/^public\./, '').replace(/"/g, '').toLowerCase()
  for (const file of files) {
    const sql = readFileSync(new URL(file, dir), 'utf8').replace(/--[^\n]*/g, '')
    // A definition runs from "create [or replace] function" to its body's opening $tag$; the options sit before it.
    for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+([\w."]+)\s*\(([\s\S]*?)\$(\w*)\$/gi)) {
      state.set(name(m[1]), { pinned: /\bset\s+search_path\b/i.test(m[2]), file })
    }
    for (const m of sql.matchAll(/alter\s+function\s+([\w."]+)\s*\([^)]*\)\s+set\s+search_path\b/gi)) {
      state.set(name(m[1]), { pinned: true, file })
    }
  }
  return state
}

describe('SQL functions have a fixed search_path (qa L-1)', () => {
  it('finds the functions the migrations define', () => {
    const s = pinnedState()
    for (const f of ['set_updated_at', 'handle_new_user', 'lt_ai_reserve', 'lt_claim_due']) expect(s.has(f), f).toBe(true)
  })
  it('every function, as the migrations leave it, sets search_path', () => {
    const unpinned = [...pinnedState()].filter(([, v]) => !v.pinned).map(([k, v]) => `${k} (${v.file})`)
    expect(unpinned).toEqual([])
  })
})
