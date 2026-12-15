import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { CLOSED_STATUSES } from './planTypes'

/** supabase/migrations/20261216100000_plan_results.sql read as text: the permanent forward-test record of every final
 * day plan. Its status list must stay the code's CLOSED_STATUSES (near included), the table must stay append-only for
 * the service role and read-only for the signed-in user, and the backfill must never overwrite. The SQL itself was run
 * on PGlite and its SELECT on production data (read only) before this PR; see the PR description. */
const sql = readFileSync(new URL('../../../../supabase/migrations/20261216100000_plan_results.sql', import.meta.url), 'utf8')
const code = sql.replace(/--[^\n]*/g, '')
const list = (s: string) => [...s.matchAll(/'([a-z]+)'/g)].map(m => m[1]).sort()

describe('plan_results migration', () => {
  it('the status CHECK is exactly CLOSED_STATUSES, near included', () => {
    const m = code.match(/status\s+text not null check \(status in \(([^)]*)\)\)/)
    expect(m).not.toBeNull()
    expect(list(m![1])).toEqual([...CLOSED_STATUSES].sort())
    expect(CLOSED_STATUSES).toContain('near')
  })

  it('the backfill takes exactly the same statuses', () => {
    const m = code.match(/and p->>'status' in \(([^)]*)\)/)
    expect(m).not.toBeNull()
    expect(list(m![1])).toEqual([...CLOSED_STATUSES].sort())
  })

  it('the backfill keeps the first day a plan was final and never overwrites a row', () => {
    expect(code).toMatch(/select distinct on \(p->>'key'\)/)
    expect(code).toMatch(/order by p->>'key', m\.trading_day asc\s*\non conflict \(plan_key\) do nothing;/)
    expect(code).not.toMatch(/do update/i)
  })

  it('RLS on; anon nothing; authenticated read only; the service role inserts and never updates or deletes', () => {
    expect(code).toMatch(/alter table public\.plan_results enable row level security;/)
    expect(code).toMatch(/revoke all on table public\.plan_results from anon;/)
    expect(code).toMatch(/revoke insert, update, delete, truncate, references, trigger on table public\.plan_results from authenticated;/)
    expect(code).toMatch(/grant select on table public\.plan_results to authenticated;/)
    expect(code).toMatch(/grant select, insert on table public\.plan_results to service_role;/)
    expect(code).toMatch(/for select to authenticated using \(true\)/)
    expect(code).not.toMatch(/\bfor (insert|update|delete|all)\b/i)
    expect(code).not.toMatch(/grant [^;]*\b(update|delete)\b[^;]*to (service_role|authenticated)/i)
  })

  it('nothing deletes from it: no delete statement and no cron job', () => {
    expect(code).not.toMatch(/\bdelete\s+from\b/i)
    expect(code).not.toMatch(/cron\./i)
  })

  it('the Mac backup dumps it', () => {
    const sh = readFileSync(new URL('../../../../scripts/backup/backup-db.sh', import.meta.url), 'utf8')
    const tables = sh.match(/^TABLES=\(([\s\S]*?)^\)/m)![1].split(/\s+/)
    expect(tables).toContain('plan_results')
  })
})
