import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

/** 20261216110000_worker_watchdog_cause.sql: the allowed causes are the worker's conn states that are a cause (every
 * value worker.py conn_state can return, minus ok and no_slot), so a new state in the worker fails here until the
 * column allows it. The SQL was run twice on PGlite before this PR (see the PR description). */
const read = (p: string) => readFileSync(new URL(`../../../../${p}`, import.meta.url), 'utf8')
const sql = read('supabase/migrations/20261216110000_worker_watchdog_cause.sql').replace(/--[^\n]*/g, '')
const quoted = (s: string) => [...s.matchAll(/['"]([a-z_]+)['"]/g)].map(m => m[1]).sort()

describe('worker_watchdog.cause migration', () => {
  it('allows exactly the worker conn states that are a cause, and null', () => {
    const body = read('worker/ibkr/worker.py').match(/def conn_state\([\s\S]*?\n\n\n/)
    expect(body).not.toBeNull()
    const states = [...body![0].matchAll(/return "([a-z_]+)"/g), ...body![0].matchAll(/"([a-z_]+)" if/g), ...body![0].matchAll(/else "([a-z_]+)"/g)].map(m => m[1])
    expect(new Set(states)).toEqual(new Set(['live_account', 'tws_down', 'ibkr_link', 'other_ip', 'no_slot', 'ok']))
    const check = sql.match(/check \(cause is null or cause in \(([^)]*)\)\)/)
    expect(check).not.toBeNull()
    expect(quoted(check![1])).toEqual([...new Set(states)].filter(s => s !== 'ok' && s !== 'no_slot').sort())
  })

  it('is idempotent and changes nothing else: one add column if not exists, no grant, policy or drop', () => {
    expect(sql).toMatch(/alter table public\.worker_watchdog\s+add column if not exists cause text\s+constraint worker_watchdog_cause_check check/)
    expect(sql).not.toMatch(/\b(grant|revoke|policy|drop|delete|update)\b/i)
  })
})
