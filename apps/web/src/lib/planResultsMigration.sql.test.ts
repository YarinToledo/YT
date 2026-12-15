import { beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

/** 20261216100000_plan_results.sql run for real on PGlite (Postgres 17 in WebAssembly; production is 17.12), with the
 * three Supabase roles created first so the grants, the policy and the trigger all apply. A small market_signals holds
 * the cases the backfill must take, skip or empty a field of. The migration runs twice (it must be idempotent). */
const MIGRATION = readFileSync(new URL('../../../../supabase/migrations/20261216100000_plan_results.sql', import.meta.url), 'utf8')

const plan = (o: Record<string, unknown>) => ({
  key: 'k', symbol: 'AAPL', strategy: 'scSwing', side: 'long', entryDay: '2026-12-02', status: 'stopped', quality: 'A',
  order: { type: 'STP', entry: 100.5 }, stop: 99, risk: 1.5, fill: null, exit: null, rMax: null, sessionsHeld: 0, ...o,
})
const ROWS: [string, string, unknown][] = [
  ['2026-12-02', 'AAPL', { plans: [plan({ key: 'multi', status: 'triggered', fill: { price: 100.5 } })] }],
  ['2026-12-04', 'AAPL', { plans: [plan({ key: 'multi', fill: { price: 100.5 }, exit: { price: 99, reason: 'stop', r: -1 }, rMax: 0.4, sessionsHeld: 2 })] }],
  ['2026-12-05', 'AAPL', { plans: [plan({ key: 'multi', exit: { price: 98, reason: 'stop', r: -1.5 } })] }],
  ['2026-12-03', 'MSFT', { plans: [
    plan({ key: 'near', symbol: 'MSFT', status: 'near', quality: null }),
    plan({ key: 'open', symbol: 'MSFT', status: 'waiting' }),
    plan({ key: 'target', symbol: 'MSFT', status: 'target', fill: { price: 1 }, exit: { price: 2, reason: 'target', r: 2 } }),
    plan({ key: 'junk', symbol: 'MSFT', status: 'expired', risk: 'abc', rMax: '1.2', quality: 'Z', order: { entry: 'x' }, exit: { reason: 'boom' } }),
    plan({ key: 'bad-date', symbol: 'MSFT', status: 'expired', entryDay: '2026-02-30' }),
    plan({ key: 'bad-date-format', symbol: 'MSFT', status: 'expired', entryDay: '12/2/2026' }),
    plan({ key: 'huge-held', symbol: 'MSFT', status: 'eod', sessionsHeld: 1e12 }),
    plan({ key: 'round-held', symbol: 'MSFT', status: 'eod', sessionsHeld: 2.6 }),
    plan({ key: 'bad-side', symbol: 'MSFT', side: 'up', status: 'expired' }),
    plan({ key: 'bad-symbol', symbol: 'msft;drop', status: 'blocked' }),
    plan({ key: 'bad-strategy', symbol: 'MSFT', strategy: 'a b', status: 'blocked' }),
    plan({ key: '', symbol: 'MSFT', status: 'blocked' }),
    plan({ key: 'x'.repeat(201), symbol: 'MSFT', status: 'blocked' }),
    'not-an-object', null,
  ] }],
  ['2026-12-03', 'X', { plans: 'nope' }],
]

let db: PGlite
const rows = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows
const refused = async (sql: string) => { try { await db.exec(sql); return false } catch { return true } }

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.market_signals (id bigserial primary key, kind text not null, trading_day date not null, symbol text, payload jsonb not null);
    grant all on all tables in schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`)   // as Supabase does
  for (const [day, sym, payload] of ROWS) {
    await db.query(`insert into market_signals(kind, trading_day, symbol, payload) values ('day_plan', $1, $2, $3)`, [day, sym, JSON.stringify(payload)])
  }
  await db.query(`insert into market_signals(kind, trading_day, symbol, payload) values ('session_bars', '2026-12-03', 'AAPL', $1)`,
    [JSON.stringify({ plans: [plan({ key: 'other-kind', status: 'near' })] })])
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)
}, 60_000)

describe('plan_results migration, run on Postgres (PGlite)', () => {
  it('backfills exactly the valid final plans, once each, from the first final day', async () => {
    const r = await rows<{ plan_key: string; result_day: string }>(`select plan_key, result_day::text from plan_results order by plan_key`)
    expect(r).toEqual([
      { plan_key: 'bad-date', result_day: '2026-12-03' }, { plan_key: 'bad-date-format', result_day: '2026-12-03' },
      { plan_key: 'huge-held', result_day: '2026-12-03' }, { plan_key: 'junk', result_day: '2026-12-03' },
      { plan_key: 'multi', result_day: '2026-12-04' }, { plan_key: 'near', result_day: '2026-12-03' },
      { plan_key: 'round-held', result_day: '2026-12-03' }, { plan_key: 'target', result_day: '2026-12-03' },
    ])
  })

  it('maps the fields of a closed plan', async () => {
    const [m] = await rows(`select entry_day::text, symbol, strategy, side, quality, status, filled, entry::float, stop::float, risk::float,
      exit_price::float, exit_reason, r_gross::float, r_max::float, sessions_held, risk_usd, plan->>'key' k from plan_results where plan_key = 'multi'`)
    expect(m).toEqual({ entry_day: '2026-12-02', symbol: 'AAPL', strategy: 'scSwing', side: 'long', quality: 'A', status: 'stopped', filled: true,
      entry: 100.5, stop: 99, risk: 1.5, exit_price: 99, exit_reason: 'stop', r_gross: -1, r_max: 0.4, sessions_held: 2, risk_usd: null, k: 'multi' })
    const [n] = await rows(`select status, quality, filled, r_gross from plan_results where plan_key = 'near'`)
    expect(n).toEqual({ status: 'near', quality: null, filled: false, r_gross: null })
  })

  it('a field that does not fit is empty, never a failed cast: not a number, not a real date, beyond integer', async () => {
    const r = await rows(`select plan_key, entry_day::text, sessions_held, risk, r_max, quality, entry, exit_reason from plan_results
      where plan_key in ('junk', 'bad-date', 'bad-date-format', 'huge-held', 'round-held') order by plan_key`)
    expect(r).toEqual([
      { plan_key: 'bad-date', entry_day: null, sessions_held: 0, risk: '1.5', r_max: null, quality: 'A', entry: '100.5', exit_reason: null },
      { plan_key: 'bad-date-format', entry_day: null, sessions_held: 0, risk: '1.5', r_max: null, quality: 'A', entry: '100.5', exit_reason: null },
      { plan_key: 'huge-held', entry_day: '2026-12-02', sessions_held: null, risk: '1.5', r_max: null, quality: 'A', entry: '100.5', exit_reason: null },
      { plan_key: 'junk', entry_day: '2026-12-02', sessions_held: 0, risk: null, r_max: null, quality: null, entry: null, exit_reason: null },
      { plan_key: 'round-held', entry_day: '2026-12-02', sessions_held: 3, risk: '1.5', r_max: null, quality: 'A', entry: '100.5', exit_reason: null },
    ])
  })

  it('privileges: service_role select and insert only; authenticated select only; anon nothing', async () => {
    const [p] = await rows(`select
      has_table_privilege('service_role', 'public.plan_results', 'select') s_sel, has_table_privilege('service_role', 'public.plan_results', 'insert') s_ins,
      has_table_privilege('service_role', 'public.plan_results', 'update') s_upd, has_table_privilege('service_role', 'public.plan_results', 'delete') s_del,
      has_table_privilege('service_role', 'public.plan_results', 'truncate') s_trunc,
      has_table_privilege('authenticated', 'public.plan_results', 'select') a_sel, has_table_privilege('authenticated', 'public.plan_results', 'insert') a_ins,
      has_table_privilege('authenticated', 'public.plan_results', 'update') a_upd, has_table_privilege('authenticated', 'public.plan_results', 'delete') a_del,
      has_table_privilege('authenticated', 'public.plan_results', 'truncate') a_trunc,
      has_table_privilege('anon', 'public.plan_results', 'select') n_sel, has_table_privilege('anon', 'public.plan_results', 'insert') n_ins,
      has_table_privilege('anon', 'public.plan_results', 'update') n_upd, has_table_privilege('anon', 'public.plan_results', 'delete') n_del,
      (select relrowsecurity from pg_class where oid = 'public.plan_results'::regclass) rls,
      (select count(*)::int from pg_policies where tablename = 'plan_results') policies`)
    expect(p).toEqual({ s_sel: true, s_ins: true, s_upd: false, s_del: false, s_trunc: false, a_sel: true, a_ins: false, a_upd: false, a_del: false, a_trunc: false,
      n_sel: false, n_ins: false, n_upd: false, n_del: false, rls: true, policies: 1 })
  })

  it('append-only even for the owner: update, delete and truncate raise; a new key inserts; a duplicate is ignored', async () => {
    expect(await refused(`update plan_results set status = 'target' where plan_key = 'near'`)).toBe(true)
    expect(await refused(`delete from plan_results where plan_key = 'near'`)).toBe(true)
    expect(await refused(`truncate plan_results`)).toBe(true)
    await db.exec(`insert into plan_results(plan_key, result_day, symbol, strategy, side, status, plan) values ('new', '2026-12-15', 'NVDA', 'gap', 'long', 'eod', '{}')
      on conflict (plan_key) do nothing`)
    await db.exec(`insert into plan_results(plan_key, result_day, symbol, strategy, side, status, plan) values ('near', '2026-12-15', 'NVDA', 'gap', 'long', 'eod', '{}')
      on conflict (plan_key) do nothing`)
    expect(await rows(`select plan_key, symbol from plan_results where plan_key in ('new', 'near') order by plan_key`))
      .toEqual([{ plan_key: 'near', symbol: 'MSFT' }, { plan_key: 'new', symbol: 'NVDA' }])
  })

  it('restore into the same project (scripts/backup/README.md): truncate with the trigger off, in one transaction', async () => {
    await db.transaction(async tx => {
      await tx.exec(`alter table public.plan_results disable trigger plan_results_no_truncate; truncate public.plan_results;
        insert into plan_results(plan_key, result_day, symbol, strategy, side, status, plan) values ('restored', '2026-12-15', 'MU', 'gap', 'long', 'eod', '{}');
        alter table public.plan_results enable trigger plan_results_no_truncate;`)
    })
    expect(await rows(`select plan_key from plan_results`)).toEqual([{ plan_key: 'restored' }])
    expect(await refused(`truncate plan_results`)).toBe(true)   // the trigger is back on
    const [t] = await rows<{ tgenabled: string }>(`select tgenabled from pg_trigger where tgname = 'plan_results_no_truncate'`)
    expect(t.tgenabled).toBe('O')
  })

  it('the checks refuse a bad status, side, symbol or risk_usd', async () => {
    const ins = (o: string) => `insert into plan_results(plan_key, result_day, symbol, strategy, side, status, plan, risk_usd) values ${o}`
    expect(await refused(ins(`('c1', '2026-12-15', 'A', 's', 'long', 'waiting', '{}', null)`))).toBe(true)
    expect(await refused(ins(`('c2', '2026-12-15', 'A', 's', 'up', 'near', '{}', null)`))).toBe(true)
    expect(await refused(ins(`('c3', '2026-12-15', 'a;b', 's', 'long', 'near', '{}', null)`))).toBe(true)
    expect(await refused(ins(`('c4', '2026-12-15', 'A', 's', 'long', 'near', '{}', 0)`))).toBe(true)
  })
})
