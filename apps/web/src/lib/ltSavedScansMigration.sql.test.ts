import { beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

/** 20261217100000_lt_saved_scans.sql run for real on PGlite (Postgres 17; production 17.12), twice. Supabase is stubbed:
 * the three roles with its default privileges, auth.users, and auth.uid() reading a setting, so RLS is checked as a
 * signed-in user (`set role authenticated`) and the long-term function as `service_role`. */
const read = (f: string) => readFileSync(new URL(`../../../../supabase/migrations/${f}`, import.meta.url), 'utf8')
const MIGRATION = read('20261217100000_lt_saved_scans.sql')
const A = '00000000-0000-0000-0000-00000000000a'
const B = '00000000-0000-0000-0000-00000000000b'
const def = (tickers = ['MU', 'NVDA']) => JSON.stringify({ universe: { kind: 'tickers', tickers }, sortBy: 'gates_then_score' })

let db: PGlite
const as = async (role: 'authenticated' | 'service_role' | 'postgres', uid: string | null, sql: string, params: unknown[] = []) => {
  await db.exec(`reset role; select set_config('test.uid', '${uid ?? ''}', false);`)
  if (role !== 'postgres') await db.exec(`set role ${role}`)
  try { return (await db.query<Record<string, unknown>>(sql, params)).rows } finally { await db.exec('reset role') }
}
const fails = async (...a: Parameters<typeof as>) => { try { await as(...a); return false } catch { return true } }

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;   -- as on Supabase
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;   -- as Supabase does
    grant usage on schema public to anon, authenticated, service_role;
    create schema auth; grant usage on schema auth to anon, authenticated, service_role;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    insert into auth.users values ('${A}'), ('${B}');
    create function public.set_updated_at() returns trigger language plpgsql set search_path = '' as $$ begin new.updated_at = now(); return new; end $$;`)
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)
}, 60_000)

describe('lt_saved_scans migration, run on Postgres (PGlite)', () => {
  let scanA = ''
  it('a user saves a scan; user_id is theirs by default; another user does not see it', async () => {
    const [r] = await as('authenticated', A, `insert into lt_saved_scans (name, def, criteria_v, schedule) values ('13 stocks', $1, 3, 'weekly') returning id, user_id`, [def()])
    scanA = r.id as string
    expect(r.user_id).toBe(A)
    expect(await as('authenticated', B, `select id from lt_saved_scans`)).toEqual([])
    expect(await as('authenticated', A, `select name from lt_saved_scans`)).toEqual([{ name: '13 stocks' }])
  })

  it('a user cannot save a scan for someone else, nor move one to someone else, nor change or delete theirs', async () => {
    expect(await fails('authenticated', B, `insert into lt_saved_scans (user_id, name, def, criteria_v) values ('${A}', 'x', $1, 3)`, [def()])).toBe(true)
    expect(await fails('authenticated', A, `update lt_saved_scans set user_id = '${B}'`)).toBe(true)
    // without RETURNING (which would hide the rows through the read policy): the rows are checked as the owner of the table
    await as('authenticated', B, `update lt_saved_scans set name = 'mine'`)
    await as('authenticated', B, `delete from lt_saved_scans`)
    expect(await as('postgres', null, `select name from lt_saved_scans where user_id = '${A}'`)).toEqual([{ name: '13 stocks' }])
    expect(await as('authenticated', A, `update lt_saved_scans set name = 'renamed' returning name`)).toEqual([{ name: 'renamed' }])
  })

  it('user_id cannot be set by the user (column grants), and the policies refuse it even when it could', async () => {
    const [g] = await as('postgres', null, `select has_column_privilege('authenticated', 'public.lt_saved_scans', 'user_id', 'insert') i,
      has_column_privilege('authenticated', 'public.lt_saved_scans', 'user_id', 'update') u, has_column_privilege('authenticated', 'public.lt_saved_scans', 'name', 'update') n`)
    expect(g).toEqual({ i: false, u: false, n: true })
    await as('postgres', null, `grant insert (user_id), update (user_id) on public.lt_saved_scans to authenticated`)
    try {
      expect(await fails('authenticated', B, `insert into lt_saved_scans (user_id, name, def, criteria_v) values ('${A}', 'planted', $1, 3)`, [def()])).toBe(true)
      expect(await fails('authenticated', A, `update lt_saved_scans set user_id = '${B}'`)).toBe(true)
    } finally {
      await as('postgres', null, `revoke insert (user_id), update (user_id) on public.lt_saved_scans from authenticated`)
    }
  })

  it('checks: name, schedule (after_filing not yet), def shape, 200 tickers, size', async () => {
    const ins = (name: string, d: string, sched = 'manual') => fails('authenticated', A, `insert into lt_saved_scans (name, def, criteria_v, schedule) values ($1, $2, 3, $3)`, [name, d, sched])
    expect(await ins('  ', def())).toBe(true)
    expect(await ins('x'.repeat(81), def())).toBe(true)
    expect(await ins('s1', def(), 'after_filing')).toBe(true)
    expect(await ins('s2', '[]')).toBe(true)
    expect(await ins('s3', '{"sortBy":"x"}')).toBe(true)
    expect(await ins('s4', def(Array.from({ length: 201 }, (_, i) => `T${i}`)))).toBe(true)
    expect(await ins('s5', JSON.stringify({ universe: { kind: 'sector', sector: 'x' }, pad: 'x'.repeat(17000) }))).toBe(true)
    expect(await ins('renamed', def())).toBe(true)   // unique (user_id, name)
    expect(await ins('s6', def(Array.from({ length: 200 }, (_, i) => `T${i}`)))).toBe(false)
  })

  it('at most 20 scans a user; another user is not counted', async () => {
    const n = (await as('authenticated', A, `select count(*)::int n from lt_saved_scans`))[0].n as number
    for (let i = n; i < 20; i++) await as('authenticated', A, `insert into lt_saved_scans (name, def, criteria_v) values ($1, $2, 3)`, [`fill ${i}`, def()])
    expect(await fails('authenticated', A, `insert into lt_saved_scans (name, def, criteria_v) values ('21st', $1, 3)`, [def()])).toBe(true)
    expect(await fails('authenticated', B, `insert into lt_saved_scans (name, def, criteria_v) values ('first of B', $1, 3)`, [def()])).toBe(false)
  })

  it('runs: only the service role writes them; the owner reads them; another user does not', async () => {
    expect(await fails('authenticated', A, `insert into lt_scan_runs (scan_id, user_id, source, criteria_v, results) values ($1, $2, 'manual', 3, '[]')`, [scanA, A])).toBe(true)
    await as('service_role', null, `insert into lt_scan_runs (scan_id, user_id, source, criteria_v, results) values ($1, $2, 'weekly', 3, '[{"ticker":"MU"}]')`, [scanA, A])
    expect(await as('authenticated', A, `select source, results from lt_scan_runs`)).toEqual([{ source: 'weekly', results: [{ ticker: 'MU' }] }])
    expect(await as('authenticated', B, `select id from lt_scan_runs`)).toEqual([])
  })

  it('a run must belong to its scan\'s owner, and results must be an array', async () => {
    expect(await fails('service_role', null, `insert into lt_scan_runs (scan_id, user_id, source, criteria_v, results) values ($1, $2, 'manual', 3, '[]')`, [scanA, B])).toBe(true)
    expect(await fails('service_role', null, `insert into lt_scan_runs (scan_id, user_id, source, criteria_v, results) values ($1, $2, 'manual', 3, '{}')`, [scanA, A])).toBe(true)
  })

  it('runs are never updated, by anyone; the service role prunes (deletes) them; the user cannot', async () => {
    expect(await fails('service_role', null, `update lt_scan_runs set criteria_v = 4`)).toBe(true)
    expect(await fails('postgres', null, `update lt_scan_runs set criteria_v = 4`)).toBe(true)
    expect(await fails('authenticated', A, `delete from lt_scan_runs`)).toBe(true)
    expect(await as('service_role', null, `delete from lt_scan_runs returning source`)).toEqual([{ source: 'weekly' }])
  })

  it('the service role reads scans but cannot change them; deleting a scan deletes its runs', async () => {
    expect((await as('service_role', null, `select count(*)::int n from lt_saved_scans where schedule = 'weekly'`))[0].n).toBe(1)
    expect(await fails('service_role', null, `update lt_saved_scans set schedule = 'manual'`)).toBe(true)
    expect(await fails('service_role', null, `insert into lt_saved_scans (user_id, name, def, criteria_v) values ('${A}', 'svc', $1, 3)`, [def()])).toBe(true)
    await as('service_role', null, `insert into lt_scan_runs (scan_id, user_id, source, criteria_v, results) values ($1, $2, 'manual', 3, '[]')`, [scanA, A])
    await as('authenticated', A, `delete from lt_saved_scans where id = $1`, [scanA])
    expect(await as('postgres', null, `select count(*)::int n from lt_scan_runs where scan_id = $1`, [scanA])).toEqual([{ n: 0 }])
  })

  it('restore (scripts/backup/README.md): lt_saved_scans cannot be truncated alone; with lt_scan_runs in one command it can', async () => {
    await as('authenticated', A, `insert into lt_saved_scans (name, def, criteria_v) values ('to truncate', $1, 3)`, [def()])
    expect(await fails('postgres', null, `truncate public.lt_saved_scans`)).toBe(true)
    await db.transaction(async tx => {
      await tx.exec(`truncate public.lt_saved_scans, public.lt_scan_runs`)
      expect((await tx.query<{ n: number }>(`select (select count(*) from lt_saved_scans) + (select count(*) from lt_scan_runs) n`)).rows[0].n).toBe(0)
      await tx.rollback()   // keep the rows for the test below
    })
  })

  it('anon has nothing; RLS is on for both', async () => {
    const [p] = await as('postgres', null, `select has_table_privilege('anon', 'public.lt_saved_scans', 'select') a1, has_table_privilege('anon', 'public.lt_scan_runs', 'select') a2,
      (select bool_and(relrowsecurity) from pg_class where relname in ('lt_saved_scans', 'lt_scan_runs')) rls,
      has_table_privilege('service_role', 'public.lt_scan_runs', 'update') s_upd, has_table_privilege('service_role', 'public.lt_saved_scans', 'delete') s_del`)
    expect(p).toEqual({ a1: false, a2: false, rls: true, s_upd: false, s_del: false })
  })
})
