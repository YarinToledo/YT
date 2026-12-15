import { beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { SCAN_ROWS_MAX, fitScanResults, jsonbTextBytes, withDelta, type ScanRow } from './ltScan'

/** ltScan's size estimate against Postgres itself (PGlite, Postgres 17): jsonbTextBytes equals octet_length(x::jsonb::text),
 * and the largest rows the rules make, cut by fitScanResults after withDelta, pass the lt_scan_runs results check. */
const MIGRATION = readFileSync(new URL('../../../../supabase/migrations/20261217100000_lt_saved_scans.sql', import.meta.url), 'utf8')
const A = '00000000-0000-0000-0000-00000000000a'
const GATES = ['cap', 'value', 'analysts', 'articles']
const SCORES = ['capPreferred', 'profit', 'prof', 'growth', 'val', 'sector', 'netMargin', 'ltg', 'peg', 'fwd', 'peVsSector', 'gaapGap', 'debt', 'ocfNi', 'current', 'quick', 'trend', 'coverage', 'thesis']

const fat = (i: number, passed: boolean): ScanRow => ({
  ticker: `BRK.${String(i).padStart(4, '0')}`, status: passed ? 'pass' : 'data',
  gates: passed ? { pass: 4, total: 4, passed: GATES, failed: [], noData: [] } : { pass: 0, total: 4, passed: [], failed: [], noData: GATES },
  score: { pass: 0, total: 0, noData: SCORES, na: [] }, marginMid: -123456.78, dataAsOf: '2026-12-15',
})

let db: PGlite
const bytes = async (v: unknown) => (await db.query<{ n: number }>('select octet_length($1::jsonb::text) n', [JSON.stringify(v)])).rows[0].n

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    grant usage on schema public to anon, authenticated, service_role;
    create schema auth; grant usage on schema auth to anon, authenticated, service_role;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    insert into auth.users values ('${A}');
    create function public.set_updated_at() returns trigger language plpgsql set search_path = '' as $$ begin new.updated_at = now(); return new; end $$;`)
  await db.exec(MIGRATION)
}, 60_000)

describe('scan results size, measured by Postgres', () => {
  it('jsonbTextBytes equals octet_length(x::jsonb::text)', async () => {
    const samples: unknown[] = [
      [], [fat(1, false)], [fat(2, true), fat(3, false)],
      withDelta([fat(4, true)], 3, { criteria_v: 3, results: [fat(4, false)] }).rows,
      [{ ticker: 'a,b:c"\\d', note: 'é ü 中', n: 0.5, neg: -17.25, z: null, t: true, nest: { x: [1, [2, { y: 3 }]] } }],
    ]
    for (const v of samples) expect(jsonbTextBytes(v)).toBe(await bytes(v))
  })

  it('500 of the largest rows with a delta do not fit; cut by fitScanResults they pass the results check', async () => {
    const prev = Array.from({ length: SCAN_ROWS_MAX }, (_, i) => fat(i, false))
    const rows = withDelta(Array.from({ length: SCAN_ROWS_MAX }, (_, i) => fat(i, true)), 3, { criteria_v: 3, results: prev }).rows
    expect(await bytes(rows)).toBeGreaterThan(262144)
    const fit = fitScanResults(rows)
    expect(fit.dropped).toBeGreaterThan(0)
    expect(await bytes(fit.rows)).toBe(jsonbTextBytes(fit.rows))
    await db.exec(`reset role; set role postgres`)
    const [scan] = (await db.query<{ id: string }>(`insert into lt_saved_scans (user_id, name, def, criteria_v) values ($1, 'big', $2, 3) returning id`,
      [A, JSON.stringify({ universe: { kind: 'lt_universe' }, sortBy: 'gates_then_score' })])).rows
    await db.query(`insert into lt_scan_runs (scan_id, user_id, source, criteria_v, results) values ($1, $2, 'manual', 3, $3)`, [scan.id, A, JSON.stringify(fit.rows)])
    await expect(db.query(`insert into lt_scan_runs (scan_id, user_id, source, criteria_v, results) values ($1, $2, 'manual', 3, $3)`, [scan.id, A, JSON.stringify(rows)]))
      .rejects.toThrow(/check/)
  })
})
