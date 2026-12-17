import { beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

/** 20261218100000_worker_data_gaps.sql run for real on PGlite (Postgres 17), with the three Supabase roles and their
 * default privileges first, as Supabase has them, so the revokes are what keeps the table closed. Run twice (idempotent). */
const MIGRATION = readFileSync(new URL('../../../../supabase/migrations/20261218100000_worker_data_gaps.sql', import.meta.url), 'utf8')

let db: PGlite
const rows = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows
const refused = async (sql: string) => { try { await db.exec(sql); return false } catch { return true } }
const ROW = { trading_day: '2026-12-14', session_min: 390, gap_min: 30, silent_min: 10, tws_down_min: 5, ibkr_link_min: 5, other_ip_min: 5, live_account_min: 5, beats: 30 }
const insert = (o: Partial<typeof ROW> = {}) => {
  const r = { ...ROW, ...o }
  return `insert into public.worker_data_gaps (trading_day, session_min, gap_min, silent_min, tws_down_min, ibkr_link_min, other_ip_min, live_account_min, beats)
    values ('${r.trading_day}', ${r.session_min}, ${r.gap_min}, ${r.silent_min}, ${r.tws_down_min}, ${r.ibkr_link_min}, ${r.other_ip_min}, ${r.live_account_min}, ${r.beats})`
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`)   // as Supabase does
  await db.exec(MIGRATION)
  await db.exec(MIGRATION)
}, 60_000)

describe('worker_data_gaps migration, run on Postgres (PGlite)', () => {
  it('privileges like worker_watchdog: only service_role, and it may only select and insert', async () => {
    const [p] = await rows<Record<string, boolean>>(`select
      has_table_privilege('service_role', 'public.worker_data_gaps', 'select') s_sel, has_table_privilege('service_role', 'public.worker_data_gaps', 'insert') s_ins,
      has_table_privilege('service_role', 'public.worker_data_gaps', 'update') s_upd, has_table_privilege('service_role', 'public.worker_data_gaps', 'delete') s_del,
      has_table_privilege('service_role', 'public.worker_data_gaps', 'truncate') s_trunc,
      has_table_privilege('authenticated', 'public.worker_data_gaps', 'select') a_sel, has_table_privilege('authenticated', 'public.worker_data_gaps', 'insert') a_ins,
      has_table_privilege('anon', 'public.worker_data_gaps', 'select') n_sel, has_table_privilege('anon', 'public.worker_data_gaps', 'insert') n_ins`)
    expect(p).toEqual({ s_sel: true, s_ins: true, s_upd: false, s_del: false, s_trunc: false, a_sel: false, a_ins: false, n_sel: false, n_ins: false })
    const [rls] = await rows<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid = 'public.worker_data_gaps'::regclass`)
    expect(rls.relrowsecurity).toBe(true)
  })

  it('service_role inserts a row; a second insert of the day does nothing with on conflict, and fails without it', async () => {
    await db.exec(`set role service_role; ${insert()}; reset role;`)
    await db.exec(`set role service_role; ${insert({ gap_min: 0, silent_min: 0, tws_down_min: 0, ibkr_link_min: 0, other_ip_min: 0, live_account_min: 0 })} on conflict (trading_day) do nothing; reset role;`)
    expect(await rows(`select gap_min from worker_data_gaps where trading_day = '2026-12-14'`)).toEqual([{ gap_min: 30 }])
    expect(await refused(`set role service_role; ${insert()}`)).toBe(true)
    await db.exec('reset role')
    const [c] = await rows<{ computed_at: unknown }>(`select computed_at from worker_data_gaps where trading_day = '2026-12-14'`)
    expect(c.computed_at).toBeInstanceOf(Date)
  })

  it('no role may update, delete or truncate: not service_role, not the owner', async () => {
    for (const sql of [`update public.worker_data_gaps set gap_min = 0`, `delete from public.worker_data_gaps`, `truncate public.worker_data_gaps`]) {
      expect(await refused(`set role service_role; ${sql}`), sql).toBe(true)
      await db.exec('reset role')
      expect(await refused(sql), `owner: ${sql}`).toBe(true)
    }
    expect(await rows(`select count(*)::int n from worker_data_gaps`)).toEqual([{ n: 1 }])
  })

  it('a non-superuser owner (as postgres is on Supabase) holds every privilege, and only the trigger refuses its update, delete and truncate', async () => {
    await db.exec(`create role gaps_owner nosuperuser; alter table public.worker_data_gaps owner to gaps_owner;`)
    try {
      const [p] = await rows<{ upd: boolean }>(`select has_table_privilege('gaps_owner', 'public.worker_data_gaps', 'update') upd`)
      expect(p.upd).toBe(true)   // so a refusal below comes from the trigger, not from a missing grant
      for (const sql of [`update public.worker_data_gaps set beats = beats + 1`, `delete from public.worker_data_gaps`, `truncate public.worker_data_gaps`]) {
        let msg = ''
        try { await db.exec(`set role gaps_owner; ${sql}`) } catch (e) { msg = (e as Error).message }
        await db.exec('reset role')
        expect(msg, sql).toMatch(/worker_data_gaps is append-only \((UPDATE|DELETE|TRUNCATE) refused\)/)
      }
      expect(await rows(`select beats from worker_data_gaps where trading_day = '2026-12-14'`)).toEqual([{ beats: 30 }])
    } finally {
      await db.exec(`reset role; alter table public.worker_data_gaps owner to current_user;`)
    }
  })

  it('authenticated and anon cannot read or write it', async () => {
    for (const role of ['authenticated', 'anon']) {
      expect(await refused(`set role ${role}; select * from public.worker_data_gaps`), role).toBe(true)
      await db.exec('reset role')
      expect(await refused(`set role ${role}; ${insert({ trading_day: '2026-12-15' })}`), role).toBe(true)
      await db.exec('reset role')
    }
  })

  it('checks: the causes add up to gap_min, every count within the session, a real session length', async () => {
    const bad: Partial<typeof ROW>[] = [
      { trading_day: '2026-12-01', gap_min: 31 },                                     // causes add up to 30
      { trading_day: '2026-12-02', silent_min: -1, gap_min: 19 },
      { trading_day: '2026-12-03', session_min: 20, gap_min: 30 },                    // gap above the session
      { trading_day: '2026-12-04', session_min: 0, gap_min: 0, silent_min: 0, tws_down_min: 0, ibkr_link_min: 0, other_ip_min: 0, live_account_min: 0 },
      { trading_day: '2026-12-07', session_min: 391 },
      { trading_day: '2026-12-08', beats: -1 },
    ]
    for (const o of bad) expect(await refused(insert(o)), JSON.stringify(o)).toBe(true)
    // the limits themselves are allowed: a fully silent session, and a 210-minute early close
    expect(await refused(insert({ trading_day: '2026-12-09', gap_min: 390, silent_min: 390, tws_down_min: 0, ibkr_link_min: 0, other_ip_min: 0, live_account_min: 0, beats: 0 }))).toBe(false)
    expect(await refused(insert({ trading_day: '2026-11-27', session_min: 210, gap_min: 0, silent_min: 0, tws_down_min: 0, ibkr_link_min: 0, other_ip_min: 0, live_account_min: 0 }))).toBe(false)
  })
})
