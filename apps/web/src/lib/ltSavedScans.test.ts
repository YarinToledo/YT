import { describe, expect, it } from 'vitest'
import {
  DEMO_SCANS_KEY, SAVED_SCANS_MAX, SAVED_SCANS_MIGRATION, SAVED_SCANS_MISSING_KEY, deleteSavedScan, demoRunResults, demoRuns,
  demoScans, loadRunResults, loadSavedScans, loadScanRuns, runsView, scansMissing, toRunMeta, toSavedScan, universeOf,
  type KV, type ScanDb,
} from './ltSavedScans'
import type { ScanRow } from './ltScan'

const TODAY = '2026-12-15'
const row = (over: Partial<ScanRow> = {}): ScanRow => ({
  ticker: 'ORBITL', status: 'pass', gates: { pass: 4, total: 4, passed: ['cap', 'profit', 'sector', 'value'], failed: [], noData: [] },
  score: { pass: 13, total: 13, noData: [], na: [] }, marginMid: 55.92, dataAsOf: '2026-10-30', ...over,
})
const scanDb = { id: 's1', user_id: 'u', name: 'My scan', def: { universe: { kind: 'tickers', tickers: ['ORBITL'] }, sortBy: 'gates_then_score' }, criteria_v: 2, schedule: 'weekly', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-02T10:00:00Z' }

/** A stand-in for the Supabase client: every builder call returns itself, and awaiting it gives the table's answer. */
function fakeDb(answer: (table: string, calls: string[]) => { data: unknown; error: { code?: string; message: string } | null }) {
  const log: { table: string; calls: string[] }[] = []
  const db = {
    from(table: string) {
      const calls: string[] = []
      log.push({ table, calls })
      const b: Record<string, unknown> = {}
      for (const m of ['select', 'order', 'eq', 'limit', 'delete', 'single', 'maybeSingle']) b[m] = (...a: unknown[]) => { calls.push(`${m}(${a.map(x => JSON.stringify(x)).join(',')})`); return b }
      b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(answer(table, calls)).then(ok, bad)
      return b
    },
  }
  return { db: db as unknown as ScanDb, log }
}
const missingTable = (t: string) => ({ data: null, error: { code: 'PGRST205', message: `Could not find the table 'public.${t}' in the schema cache` } })
const memKV = (): KV & { m: Map<string, string> } => { const m = new Map<string, string>(); return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v) } } }

describe('saved scans: rows from the database', () => {
  it('a scan row: the fields the screen reads; anything malformed is null', () => {
    expect(toSavedScan(scanDb)).toEqual({ id: 's1', name: 'My scan', def: scanDb.def, criteriaV: 2, schedule: 'weekly', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z' })
    expect(toSavedScan({ ...scanDb, id: null })).toBeNull()
    expect(toSavedScan({ ...scanDb, name: '' })).toBeNull()
    expect(toSavedScan({ ...scanDb, schedule: 'daily' })).toBeNull()
    expect(toSavedScan({ ...scanDb, criteria_v: 0 })).toBeNull()
  })
  it('a run row without its results (the list reads only these)', () => {
    expect(toRunMeta({ id: 'r1', scan_id: 's1', ran_at: '2026-12-13T08:00:00Z', source: 'weekly', criteria_v: 2 }))
      .toEqual({ id: 'r1', scanId: 's1', ranAt: '2026-12-13T08:00:00Z', source: 'weekly', criteriaV: 2 })
    expect(toRunMeta({ id: 'r1', scan_id: 's1', ran_at: '2026-12-13T08:00:00Z', source: 'cron', criteria_v: 2 })).toBeNull()
  })
  it('the universe of a stored definition, read only as far as the screen needs; a shape it does not know is null', () => {
    expect(universeOf(scanDb.def)).toEqual({ kind: 'tickers', tickers: ['ORBITL'] })
    expect(universeOf({ universe: { kind: 'sector', sector: 'Energy' } })).toEqual({ kind: 'sector', sector: 'Energy' })
    expect(universeOf({ universe: { kind: 'lt_universe' } })).toEqual({ kind: 'lt_universe' })
    expect(universeOf({ universe: { kind: 'tickers', tickers: 'ORBITL' } })).toBeNull()
    expect(universeOf({ universe: { kind: 'after_filing' } })).toBeNull()
    expect(universeOf(null)).toBeNull()
    // An empty list of tickers is not a universe (qa on #125).
    expect(universeOf({ universe: { kind: 'tickers', tickers: [] } })).toBeNull()
  })
})

describe('saved scans: rules changed between runs', () => {
  const meta = (id: string, ranAt: string, criteriaV: number) => ({ id, scanId: 's1', ranAt, source: 'weekly' as const, criteriaV })
  it('newest first; a run on other rules than the run before it says so, and the oldest run compares with nothing', () => {
    const v = runsView([meta('a', '2026-11-29T08:00:00Z', 1), meta('c', '2026-12-13T08:00:00Z', 2), meta('b', '2026-12-06T08:00:00Z', 2)])
    expect(v.map(r => [r.id, r.rulesChanged, r.first])).toEqual([['c', false, false], ['b', true, false], ['a', false, true]])
  })
})

describe('saved scans: tables that are not in the database yet', () => {
  it('a missing lt_saved_scans or lt_scan_runs names this migration; other errors are not "missing"', () => {
    const want = { key: SAVED_SCANS_MISSING_KEY, vars: { file: SAVED_SCANS_MIGRATION } }
    expect(SAVED_SCANS_MIGRATION).toBe('20261217100000_lt_saved_scans.sql')
    expect(scansMissing(missingTable('lt_saved_scans').error)).toEqual(want)
    expect(scansMissing({ code: '42P01', message: 'relation "public.lt_scan_runs" does not exist' })).toEqual(want)
    expect(scansMissing({ message: 'relation "lt_saved_scans" does not exist' })).toEqual(want)
    expect(scansMissing({ code: '42501', message: 'permission denied for table lt_saved_scans' })).toBeNull()
    // By its code alone, whatever the message says.
    expect(scansMissing({ code: '42P01', message: 'relation does not exist' })).toEqual(want)
    expect(scansMissing(null)).toBeNull()
  })
  it('loading against a database without the tables: the message, no scans, no error', async () => {
    const { db } = fakeDb(t => missingTable(t))
    expect(await loadSavedScans(db, TODAY)).toEqual({ scans: [], missing: { key: SAVED_SCANS_MISSING_KEY, vars: { file: SAVED_SCANS_MIGRATION } }, error: null })
    expect((await loadScanRuns(db, 's1', TODAY)).missing?.key).toBe(SAVED_SCANS_MISSING_KEY)
  })
})

describe('saved scans: the queries', () => {
  it('the scans: own rows by RLS, newest first; a malformed row is left out', async () => {
    const { db, log } = fakeDb(() => ({ data: [scanDb, { ...scanDb, id: 's2', schedule: 'hourly' }], error: null }))
    const r = await loadSavedScans(db, TODAY)
    expect(r.scans.map(s => s.id)).toEqual(['s1'])
    expect(r.error).toBeNull()
    expect(log[0].table).toBe('lt_saved_scans')
    expect(log[0].calls).toEqual(['select("id, name, def, criteria_v, schedule, created_at, updated_at")', 'order("created_at",{"ascending":false})', `limit(${SAVED_SCANS_MAX})`])
  })
  it('the runs of one scan, without their results (up to 52 rows of up to 256 KB each)', async () => {
    const { db, log } = fakeDb(() => ({ data: [{ id: 'r1', scan_id: 's1', ran_at: '2026-12-13T08:00:00Z', source: 'manual', criteria_v: 2 }], error: null }))
    const r = await loadScanRuns(db, 's1', TODAY)
    expect(r.runs.map(x => x.id)).toEqual(['r1'])
    expect(log[0].table).toBe('lt_scan_runs')
    expect(log[0].calls).toEqual(['select("id, scan_id, ran_at, source, criteria_v")', 'eq("scan_id","s1")', 'order("ran_at",{"ascending":false})', 'limit(52)'])
  })
  it('one run’s results: rows of an unexpected shape are left out and counted', async () => {
    const { db, log } = fakeDb(() => ({ data: { results: [row(), { ticker: 'X' }, row({ ticker: 'CEDARH', score: null }), { ...row({ ticker: 'BAD' }), score: { pass: 'many' } }] }, error: null }))
    const r = await loadRunResults(db, 's1', 'r1', TODAY)
    expect(r.rows.map(x => x.ticker)).toEqual(['ORBITL', 'CEDARH'])
    expect(r.dropped).toBe(2)
    expect(log[0].calls).toEqual(['select("results")', 'eq("scan_id","s1")', 'eq("id","r1")', 'maybeSingle()'])
  })
  it('a row is read only when every part the screen shows is readable, its change since the run before too (qa on #125)', async () => {
    const delta = { gates: -1, score: null, marginMid: -26.7, statusFrom: 'pass' as const, crossed: [{ id: 'value', to: 'fail' as const }] }
    const bad: unknown[] = [
      { ...row({ ticker: 'S1' }), status: 'maybe' },
      { ...row({ ticker: 'S2' }), gates: { ...row().gates, pass: '4' } },
      { ...row({ ticker: 'D1' }), delta: { gates: 0, score: 0, marginMid: 0 } },
      { ...row({ ticker: 'D2' }), delta: { ...delta, crossed: [{ id: 'value', to: 'maybe' }] } },
      { ...row({ ticker: 'D3' }), delta: { ...delta, gates: 'one' } },
      { ...row({ ticker: 'D4' }), delta: { ...delta, statusFrom: 'gone' } },
      { ...row({ ticker: 'D5' }), delta: { ...delta, score: 'x' } },
      { ...row({ ticker: 'D6' }), delta: { ...delta, marginMid: 'x' } },
    ]
    const { db } = fakeDb(() => ({ data: { results: [row({ delta }), row({ ticker: 'NOFROM', delta: { gates: 0, score: 1, marginMid: null, crossed: [] } }), ...bad] }, error: null }))
    const r = await loadRunResults(db, 's1', 'r1', TODAY)
    expect(r.rows.map(x => x.ticker)).toEqual(['ORBITL', 'NOFROM'])
    expect(r.dropped).toBe(bad.length)
  })
  it('delete: by id (RLS keeps it to the owner’s rows); an error is thrown with its message', async () => {
    const ok = fakeDb(() => ({ data: null, error: null }))
    await deleteSavedScan(ok.db, 's1', TODAY)
    expect(ok.log[0].calls).toEqual(['delete()', 'eq("id","s1")'])
    const bad = fakeDb(() => ({ data: null, error: { code: '42501', message: 'permission denied' } }))
    await expect(deleteSavedScan(bad.db, 's1', TODAY)).rejects.toThrow('permission denied')
  })
})

describe('saved scans: demo mode (fictional, in this browser)', () => {
  it('two example scans: the demo companies weekly, and a sector by hand', () => {
    const kv = memKV()
    const s = demoScans(TODAY, kv)
    expect(s.map(x => [x.name, x.schedule, universeOf(x.def)?.kind])).toEqual([['Demo companies', 'weekly', 'tickers'], ['Information Technology', 'manual', 'sector']])
  })
  it('delete in demo removes the scan in this browser only', async () => {
    const kv = memKV()
    const [first] = demoScans(TODAY, kv)
    await deleteSavedScan(null, first.id, TODAY, kv)
    expect(demoScans(TODAY, kv).map(x => x.name)).toEqual(['Information Technology'])
    expect(JSON.parse(kv.m.get(DEMO_SCANS_KEY)!)).toHaveLength(1)
  })
  it('the weekly scan’s runs: the oldest on other rules, and the newest with a real change (CEDARH’s growth estimate was cut)', () => {
    const kv = memKV()
    const [weekly, sector] = demoScans(TODAY, kv)
    const view = runsView(demoRuns(weekly.id, TODAY))
    expect(view.map(r => [r.rulesChanged, r.first])).toEqual([[false, false], [true, false], [false, true]])
    const latest = demoRunResults(weekly.id, view[0].id, TODAY)
    expect(latest.map(r => r.ticker).sort()).toEqual(['CEDARH', 'HARBRL', 'NORTHW', 'ORBITL'])
    const ced = latest.find(r => r.ticker === 'CEDARH')!
    expect(ced.status).toBe('fail')
    expect(ced.score).toBeNull()
    expect(ced.delta?.statusFrom).toBe('pass')
    expect(ced.delta?.crossed).toEqual([{ id: 'value', to: 'fail' }])
    expect(latest.find(r => r.ticker === 'ORBITL')!.delta?.gates).toBe(0)
    // The run on other rules carries no delta at all.
    expect(demoRunResults(weekly.id, view[1].id, TODAY).every(r => r.delta === undefined)).toBe(true)
    expect(runsView(demoRuns(sector.id, TODAY))).toHaveLength(1)
    expect(demoRunResults(sector.id, demoRuns(sector.id, TODAY)[0].id, TODAY).map(r => r.ticker).sort()).toEqual(['NORTHW', 'ORBITL', 'TIDALC'])
  })
})
