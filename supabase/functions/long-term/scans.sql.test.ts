import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import {
  ownScan, pruneRuns, runSavedScan, runWeeklyScans, SCAN_COOLDOWN_MS, SCAN_RUNS_KEEP, ScanError, type SavedScan, type ScanData,
} from './scans.ts'
import type { Store } from './store.ts'
import { LT_CRITERIA_V2 } from '../_shared/scan/ltCriteria.ts'
import { BUILTIN_CRITERIA_V, jsonbTextBytes, SCAN_BYTES_BUDGET, SCAN_ROWS_MAX, scanRunRecord, type ScanRow } from '../_shared/scan/ltScan.ts'
import type { LtMetrics } from '../_shared/scan/ltTypes.ts'

/** The long-term function's saved-scan runs (supabase/functions/long-term/scans.ts) against the real tables: the
 * lt_saved_scans migration on PGlite (Postgres 17), and a Store that turns the few PostgREST paths scans.ts uses into
 * SQL as the service role. Checks the whole path to the results CHECK, the 52-run prune, the cooldown, the owner
 * filter and the weekly runs. */
const MIGRATION = readFileSync(new URL('../../migrations/20261217100000_lt_saved_scans.sql', import.meta.url), 'utf8')
const A = '00000000-0000-0000-0000-00000000000a'
const B = '00000000-0000-0000-0000-00000000000b'
const TODAY = '2026-12-15'
const T0 = Date.parse('2026-12-15T12:00:00Z')

let db: PGlite
const sql = async <T,>(text: string, params: unknown[] = []) => (await db.query<T>(text, params)).rows

/** PostgREST subset: table?select=a,b&col=eq.v&col=in.("x","y")&order=a.desc,b.asc&offset=n&limit=n. */
function where(params: URLSearchParams, args: unknown[]): string {
  const out: string[] = []
  for (const [k, v] of params) {
    if (['select', 'order', 'offset', 'limit', 'on_conflict'].includes(k)) continue
    if (v.startsWith('eq.')) { args.push(v.slice(3)); out.push(`${k}::text = $${args.length}`) }
    else if (v.startsWith('in.(')) {
      const list = v.slice(4, -1).split(',').map(x => x.replace(/^"|"$/g, ''))
      args.push(list); out.push(`${k}::text = any($${args.length}::text[])`)
    } else throw new Error(`unsupported filter ${k}=${v}`)
  }
  return out.length ? ` where ${out.join(' and ')}` : ''
}
const split = (path: string) => {
  const [table, qs = ''] = path.split('?')
  if (!/^(lt_scan_runs|lt_saved_scans)$/.test(table)) throw new Error(`unexpected table ${table}`)
  return { table: `public.${table}`, params: new URLSearchParams(decodeURIComponent(qs)) }
}
const store: Store = {
  async select<T>(path: string) {
    const { table, params } = split(path), args: unknown[] = []
    const order = params.get('order')?.split(',').map(o => o.replace('.', ' ')).join(', ')
    const text = `select ${params.get('select') ?? '*'} from ${table}${where(params, args)}${order ? ` order by ${order}` : ''}` +
      `${params.get('limit') ? ` limit ${Number(params.get('limit'))}` : ''}${params.get('offset') ? ` offset ${Number(params.get('offset'))}` : ''}`
    return sql<T>(text, args)
  },
  async insertNew<T>(table: string, rows: object[]) {
    const { table: t } = split(table)
    const out: T[] = []
    for (const r of rows) {
      const keys = Object.keys(r), vals = Object.values(r).map(v => (typeof v === 'object' && v !== null ? JSON.stringify(v) : v))
      out.push(...await sql<T>(`insert into ${t} (${keys.join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning *`, vals))
    }
    return out
  },
  async del(path: string) {
    const { table, params } = split(path), args: unknown[] = []
    await sql(`delete from ${table}${where(params, args)}`, args)
  },
  selectAll: () => { throw new Error('not used') }, count: () => { throw new Error('not used') },
  upsert: () => { throw new Error('not used') }, patch: () => { throw new Error('not used') }, rpc: () => { throw new Error('not used') },
}

const mk = (s: string, patch: Partial<LtMetrics> = {}): LtMetrics => ({
  v: 1, s, name: s, sector: null, sectorSrc: 'gics', fin: false, cur: 'USD', price: null, day: null, cap: null, rev: null, ni: null, eps: null,
  ocf: null, fcf: null, gm: null, om: null, nm: null, ocfm: null, revY: null, revQ: null, epsY: null, fcfY: null, pe: null, ps: null,
  cashDebt: null, debtCap: null, curRatio: null, quick: null, ocfNi: null, roe: null, roa: null, gmTrend: null, liabChg: null, buyback: null,
  profYears: null, basis: 'ttm', end: null, filed: null, flags: [], ...patch,
})
/** 500+ stocks with every check unknown: the largest rows the rules make. */
const METRICS = Array.from({ length: SCAN_ROWS_MAX + 5 }, (_, i) => mk(`T${String(i).padStart(4, '0')}`, { cap: 1e10 }))
const data = (criteriaRows: ScanData['criteriaRows'] = [{ version: 3, config: LT_CRITERIA_V2 }]): ScanData => ({ today: TODAY, metrics: METRICS, criteriaRows, inputs: {} })
const SCORE_IDS = ['capPreferred', 'profit', 'prof', 'growth', 'val', 'sector', 'netMargin', 'ltg', 'peg', 'fwd', 'peVsSector', 'gaapGap', 'debt', 'ocfNi', 'current', 'quick', 'trend', 'coverage', 'thesis']
const ALL = { universe: { kind: 'lt_universe' }, sortBy: 'gates_then_score' }

/** As the table owner (the service role may only read scans), then back to the service role. */
const newScan = async (user: string, name: string, def: unknown = ALL, schedule = 'manual'): Promise<SavedScan> => {
  await db.exec('reset role')
  try {
    return (await sql<SavedScan>(`insert into public.lt_saved_scans (user_id, name, def, criteria_v, schedule) values ($1, $2, $3, 3, $4) returning id, user_id, name, def, schedule`,
      [user, name, JSON.stringify(def), schedule]))[0]
  } finally { await db.exec('set role service_role') }
}
const runs = (scanId: string) => sql<{ source: string; criteria_v: number; results: ScanRow[]; ran_at: string }>(
  `select source, criteria_v, results, ran_at from public.lt_scan_runs where scan_id = $1 order by ran_at desc`, [scanId])

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    grant usage on schema public to anon, authenticated, service_role;
    create schema auth; grant usage on schema auth to anon, authenticated, service_role;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    insert into auth.users values ('${A}'), ('${B}');
    create function public.set_updated_at() returns trigger language plpgsql set search_path = '' as $$ begin new.updated_at = now(); return new; end $$;`)
  await db.exec(MIGRATION)
  await db.exec('set role service_role')   // the function's key: select and insert on runs, delete for the prune
}, 60_000)
beforeEach(async () => { await db.exec('reset role; truncate public.lt_saved_scans, public.lt_scan_runs; set role service_role') })

describe('runSavedScan on the real tables', () => {
  it('500 of the largest rows with a delta are cut to fit and pass the results CHECK; truncated counts both cuts', async () => {
    const scan = await newScan(A, 'all')
    const first = await runSavedScan(store, scan, 'manual', data(), { nowMs: T0 })
    expect(first.record.truncated).toBeGreaterThanOrEqual(5)
    // a previous run where every stock passed: every row now carries a status change, the largest delta
    await db.exec('reset role')
    const passed = first.record.results.map(r => ({ ...r, status: 'pass', gates: { ...r.gates, passed: ['a', 'b', 'c', 'd'] } }))
    await sql(`delete from public.lt_scan_runs where scan_id = $1`, [scan.id])
    await sql(`insert into public.lt_scan_runs (scan_id, user_id, source, criteria_v, results, ran_at) values ($1, $2, 'manual', 3, $3, now() - interval '1 hour')`,
      [scan.id, A, JSON.stringify(passed)])
    await db.exec('set role service_role')
    const second = await runSavedScan(store, scan, 'weekly', data(), { nowMs: T0 })
    const [stored] = await runs(scan.id)
    expect(stored.source).toBe('weekly')
    expect(stored.criteria_v).toBe(3)
    expect(stored.results).toEqual(second.record.results)
    expect(second.record.results.every(r => r.delta?.statusFrom === 'pass')).toBe(true)
    const [{ n }] = await sql<{ n: number }>(`select octet_length(results::text) n from public.lt_scan_runs where id = $1`, [second.runId])
    expect(n).toBe(jsonbTextBytes(second.record.results))
    expect(n).toBeLessThanOrEqual(SCAN_BYTES_BUDGET)
    const full = scanRunRecord(ALL as never, METRICS, LT_CRITERIA_V2, {}, { today: TODAY }, 3, { criteria_v: 3, results: passed as ScanRow[] })
    expect(full.results).toEqual(second.record.results)
    expect(second.record.truncated).toBe(5 + (SCAN_ROWS_MAX - second.record.results.length))
  })

  it('without the cut, the same delta rows are refused by the CHECK', async () => {
    const scan = await newScan(A, 'raw')
    const rows = METRICS.slice(0, SCAN_ROWS_MAX).map(m => ({ ticker: m.s, status: 'data', gates: { pass: 0, total: 4, passed: [], failed: [], noData: ['cap', 'value', 'analysts', 'articles'] },
      score: { pass: 0, total: 0, noData: SCORE_IDS, na: [] }, marginMid: -1234.56, dataAsOf: TODAY,
      delta: { gates: -4, score: null, marginMid: -99.99, statusFrom: 'pass', crossed: [] } }))
    expect(jsonbTextBytes(rows)).toBeGreaterThan(262144)
    await expect(store.insertNew('lt_scan_runs', [{ scan_id: scan.id, user_id: A, source: 'manual', criteria_v: 3, results: rows }], 'scan_id,id')).rejects.toThrow(/check/)
  })

  it('the rules version stored is lt_criteria.version (the built-in set: BUILTIN_CRITERIA_V), not the format field v', async () => {
    const scan = await newScan(A, 'v')
    expect((await runSavedScan(store, scan, 'manual', data([{ version: 9, config: LT_CRITERIA_V2 }]), { nowMs: T0 })).criteriaV).toBe(9)
    expect((await runSavedScan(store, scan, 'manual', data([]), { nowMs: T0 })).criteriaV).toBe(BUILTIN_CRITERIA_V)
    expect((await runs(scan.id)).map(r => r.criteria_v).sort()).toEqual([9, BUILTIN_CRITERIA_V].sort())
  })

  it(`keeps the ${SCAN_RUNS_KEEP} newest runs of the scan, and does not touch another scan's`, async () => {
    const scan = await newScan(A, 'keep'), other = await newScan(A, 'other')
    await db.exec('reset role')
    await sql(`insert into public.lt_scan_runs (scan_id, user_id, source, criteria_v, results, ran_at)
      select $1, $2, 'weekly', 3, '[]', now() - make_interval(days => g) from generate_series(1, ${SCAN_RUNS_KEEP + 3}) g`, [scan.id, A])
    await sql(`insert into public.lt_scan_runs (scan_id, user_id, source, criteria_v, results, ran_at)
      select $1, $2, 'weekly', 3, '[]', now() - make_interval(days => g) from generate_series(1, ${SCAN_RUNS_KEEP + 3}) g`, [other.id, A])
    await db.exec('set role service_role')
    const small = { ...data(), metrics: METRICS.slice(0, 3) }
    const r = await runSavedScan(store, scan, 'manual', small, { nowMs: T0 })
    expect((await runs(scan.id)).length).toBe(SCAN_RUNS_KEEP + 4)   // runSavedScan itself never prunes
    await pruneRuns(store, scan.id)
    const kept = await runs(scan.id)
    expect(kept.length).toBe(SCAN_RUNS_KEEP)
    expect(kept.some(x => x.source === 'manual')).toBe(true)
    expect(r.runId).not.toBeNull()
    expect((await runs(other.id)).length).toBe(SCAN_RUNS_KEEP + 3)
  })

  it('a manual run within the cooldown is refused (429) and stores nothing; after it, it runs', async () => {
    const scan = await newScan(A, 'cool')
    const small = { ...data(), metrics: METRICS.slice(0, 2) }
    await runSavedScan(store, scan, 'manual', small, { nowMs: T0, cooldownMs: SCAN_COOLDOWN_MS })
    const [last] = await runs(scan.id)
    const at = Date.parse(last.ran_at)
    const err = await runSavedScan(store, scan, 'manual', small, { nowMs: at + SCAN_COOLDOWN_MS - 1, cooldownMs: SCAN_COOLDOWN_MS }).catch(e => e)
    expect(err).toBeInstanceOf(ScanError)
    expect([err.status, err.key]).toEqual([429, 'cooldown'])
    expect((await runs(scan.id)).length).toBe(1)
    await runSavedScan(store, scan, 'manual', small, { nowMs: at + SCAN_COOLDOWN_MS, cooldownMs: SCAN_COOLDOWN_MS })
    expect((await runs(scan.id)).length).toBe(2)
  })

  it('a definition that does not parse is refused (422) and stores nothing; dryRun stores nothing', async () => {
    const bad = await newScan(A, 'bad', { universe: { kind: 'tickers', tickers: ['ok', 'not a ticker!'] }, sortBy: 'gates_then_score' })
    const err = await runSavedScan(store, bad, 'manual', data(), { nowMs: T0 }).catch(e => e)
    expect([err.status, err.key]).toEqual([422, 'bad_def'])
    const scan = await newScan(A, 'dry')
    const r = await runSavedScan(store, scan, 'manual', { ...data(), metrics: METRICS.slice(0, 2) }, { nowMs: T0, dryRun: true })
    expect(r.runId).toBeNull()
    expect(r.record.results.length).toBe(2)
    expect(await runs(scan.id)).toEqual([])
    expect(await runs(bad.id)).toEqual([])
  })
})

describe('ownScan: a user runs only their own scans', () => {
  it('finds the scan for its owner only; a non-UUID id finds nothing', async () => {
    const scan = await newScan(A, 'mine')
    expect((await ownScan(store, scan.id, A))?.name).toBe('mine')
    expect(await ownScan(store, scan.id, B)).toBeNull()
    expect(await ownScan(store, 'x', A)).toBeNull()
    expect(await ownScan(store, scan.id, 'x')).toBeNull()
  })
})

describe('runWeeklyScans', () => {
  const small = () => ({ ...data(), metrics: METRICS.slice(0, 3) })
  /** Store a previous run where T0000 passed, so the new run has a status change. */
  const seedPrev = async (scan: SavedScan) => {
    const first = await runSavedScan(store, scan, 'weekly', small(), { nowMs: T0, dryRun: true })
    await db.exec('reset role')
    await sql(`insert into public.lt_scan_runs (scan_id, user_id, source, criteria_v, results, ran_at) values ($1, $2, 'weekly', 3, $3, now() - interval '7 days')`,
      [scan.id, scan.user_id, JSON.stringify(first.record.results.map(r => (r.ticker === 'T0000' ? { ...r, status: 'pass' } : r)))])
    await db.exec('set role service_role')
  }

  it("runs the owner's weekly scans only, sends a message for a status change only", async () => {
    const w = await newScan(A, 'weekly one', ALL, 'weekly'), quiet = await newScan(A, 'weekly quiet', ALL, 'weekly')
    await newScan(A, 'manual one'); await newScan(B, 'b weekly', ALL, 'weekly')
    await seedPrev(w)
    const sent: string[] = []
    const out = await runWeeklyScans(store, A, small(), async t => { sent.push(t) }, { nowMs: T0, dryRun: false })
    expect(out).toEqual({ scans: 2, ran: 2, failed: 0, sent: 1, truncated: 0, errors: [] })
    expect(sent.length).toBe(1)
    expect(sent[0]).toContain('weekly one')
    expect(sent[0]).toContain('<b>T0000</b>: עומדת בכללים ← ')
    expect((await runs(w.id)).length).toBe(2)
    expect((await runs(quiet.id)).length).toBe(1)
  })

  it('a failed send deletes that run again (the change is not lost) and counts a failure; other scans go on', async () => {
    const w = await newScan(A, 'a fails', ALL, 'weekly'), ok = await newScan(A, 'b fine', ALL, 'weekly')
    await seedPrev(w); await seedPrev(ok)
    let calls = 0
    const out = await runWeeklyScans(store, A, small(), async () => { if (calls++ === 0) throw new Error('telegram down') }, { nowMs: T0, dryRun: false })
    expect(out).toMatchObject({ scans: 2, ran: 2, failed: 1, sent: 1, errors: ['telegram down'] })
    expect((await runs(w.id)).length).toBe(1)
    expect((await runs(ok.id)).length).toBe(2)
  })

  /** SCAN_RUNS_KEEP older runs, then the 'seedPrev' run (newest before this week). */
  const fill = async (scan: SavedScan) => {
    await db.exec('reset role')
    await sql(`insert into public.lt_scan_runs (scan_id, user_id, source, criteria_v, results, ran_at)
      select $1, $2, 'weekly', 3, '[]', now() - make_interval(days => 7 + g) from generate_series(1, ${SCAN_RUNS_KEEP}) g`, [scan.id, scan.user_id])
    await db.exec('set role service_role')
    await seedPrev(scan)
  }

  it('a failed send keeps every older run: nothing is pruned, the new run is deleted', async () => {
    const w = await newScan(A, 'full fails', ALL, 'weekly')
    await fill(w)
    const before = (await runs(w.id)).map(r => r.ran_at)
    expect(before.length).toBe(SCAN_RUNS_KEEP + 1)
    const out = await runWeeklyScans(store, A, small(), async () => { throw new Error('down') }, { nowMs: T0, dryRun: false })
    expect(out).toMatchObject({ ran: 1, failed: 1, sent: 0 })
    expect((await runs(w.id)).map(r => r.ran_at)).toEqual(before)
  })

  it('a sent message, or no message, prunes to the newest runs', async () => {
    const sent = await newScan(A, 'full sent', ALL, 'weekly')
    await fill(sent)
    const quiet = await newScan(A, 'full quiet', ALL, 'weekly')
    await db.exec('reset role')
    await sql(`insert into public.lt_scan_runs (scan_id, user_id, source, criteria_v, results, ran_at)
      select $1, $2, 'weekly', 3, '[]', now() - make_interval(days => 7 + g) from generate_series(1, ${SCAN_RUNS_KEEP + 2}) g`, [quiet.id, A])
    await db.exec('set role service_role')
    const out = await runWeeklyScans(store, A, small(), async () => {}, { nowMs: T0, dryRun: false })
    expect(out).toMatchObject({ ran: 2, failed: 0, sent: 1 })
    expect((await runs(sent.id)).length).toBe(SCAN_RUNS_KEEP)
    expect((await runs(quiet.id)).length).toBe(SCAN_RUNS_KEEP)
  })

  it('dryRun: runs, stores and sends nothing', async () => {
    const w = await newScan(A, 'dry weekly', ALL, 'weekly')
    await seedPrev(w)
    const sent: string[] = []
    const out = await runWeeklyScans(store, A, small(), async t => { sent.push(t) }, { nowMs: T0, dryRun: true })
    expect(out).toMatchObject({ scans: 1, ran: 1, failed: 0, sent: 0 })
    expect(sent).toEqual([])
    expect((await runs(w.id)).length).toBe(1)
  })

  it('a scan with a bad definition fails alone', async () => {
    await newScan(A, 'a bad', { universe: { kind: 'nope' }, sortBy: 'gates_then_score' }, 'weekly')
    const ok = await newScan(A, 'b ok', ALL, 'weekly')
    const out = await runWeeklyScans(store, A, small(), async () => {}, { nowMs: T0, dryRun: false })
    expect(out).toMatchObject({ scans: 2, ran: 1, failed: 1 })
    expect((await runs(ok.id)).length).toBe(1)
  })
})
