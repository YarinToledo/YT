import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import {
  cacheUsable, defaultFy1End, epsOf, formToInputs, freshness, heldSymbols, inputsFor, inputsInsert, inputsToForm, inputsVersion, jobAt,
  lastCloses, latestInputs, loadCloses, LT_CRON_MIGRATION, LT_MIGRATION, LT_MISSING_KEY, ltMissing, mergeCloses, metricsFor, metricsMap, parseNum, priceTone,
  readMetricsCache, snapFacts, staleSymbols, toCriteriaRow, toInputsRow, toJob, toMetrics, toPriceRows, valueFor, writeMetricsCache,
  CLOSES_MAX_PAGES, PAGE, type InputsForm, type LtDb, type LtInputsRow, type SnapFacts,
  applyPreview, BUILD_MAX, checkOne, fnErrorMsg, gatherLtInputs, ltFnBody, missedGates, monthEnd, runBuild, runRefresh, runSetupCheck,
  sameInputs, screenUniverse, toAiPreview, toSetupCheck, type LtFn,
} from './ltApi'
import { DEMO_SYMBOLS, demoCloses, demoDay, demoInputs, demoJobs, demoMetrics, demoScreen, demoTrades } from './ltDemo'
import { isLtInputs, type LtInputs } from './ltTypes'
import { LT_CRITERIA_V1, LT_CRITERIA_V2, upgradeV1, type LtCriteria } from './ltCriteria'
import { etDay, etInstant, prevSessionDay, sessionsBetween } from './marketClock'
import { trackVsBenchmarks } from './ltTrack'
import { screenAll } from './ltRules'
import { LONGTERM_HE } from './longterm-he'
import { translate } from './i18n'

const TODAY = '2026-12-01'

describe('ltMissing', () => {
  const want = { key: LT_MISSING_KEY, vars: { file: LT_MIGRATION } }
  it('names the migration file for a missing relation or a table outside the schema cache', () => {
    expect(ltMissing({ code: '42P01', message: 'relation "public.lt_jobs" does not exist' })).toEqual(want)
    expect(ltMissing({ code: 'PGRST205', message: "Could not find the table 'public.lt_jobs' in the schema cache" })).toEqual(want)
    expect(ltMissing({ message: 'relation "lt_metrics" does not exist' })).toEqual(want)
  })
  it('returns null for other errors and for no error', () => {
    expect(ltMissing({ code: '42501', message: 'permission denied for table lt_jobs' })).toBeNull()
    expect(ltMissing({ message: 'relation "trades" does not exist' })).toBeNull()
    expect(ltMissing(null)).toBeNull()
    expect(ltMissing(undefined)).toBeNull()
  })
})

describe('mappers', () => {
  it('toMetrics coerces numeric strings, fills the sector from the row and rejects other versions', () => {
    const m = toMetrics({ symbol: 'AAPL', sector: 'Information Technology', m: { v: 1, s: 'AAPL', price: '190.5', eps: '6.1', pe: 'x', flags: ['restated', 3], day: '2026-11-30' } })
    expect(m).not.toBeNull()
    expect(m!.price).toBe(190.5)
    expect(m!.eps).toBe(6.1)
    expect(m!.pe).toBeNull()
    expect(m!.sector).toBe('Information Technology')
    expect(m!.flags).toEqual(['restated'])
    expect(m!.name).toBe('AAPL')
    expect(m!.basis).toBe('ttm')
    expect(m!.cur).toBe('USD')
    expect(m!.day).toBe('2026-11-30')
    expect(toMetrics({ symbol: 'AAPL', m: { v: 2, s: 'AAPL' } })).toBeNull()
    expect(toMetrics({ symbol: 'not a symbol', m: { v: 1 } })).toBeNull()
    expect(toMetrics({ symbol: 'AAPL', m: null })).toBeNull()
  })

  it('metricsMap and metricsFor merge share classes', () => {
    const m = toMetrics({ symbol: 'GOOGL', m: { v: 1, s: 'GOOGL', price: 170 } })!
    const map = metricsMap([m])
    expect(metricsFor(map, 'GOOG')?.price).toBe(170)
    expect(metricsFor(map, 'MSFT')).toBeUndefined()
  })

  it('toJob and jobAt', () => {
    const j = toJob({ job: 'metrics', ran_at: '2026-11-30T22:00:00Z', ok: false, detail: null })
    expect(j).toEqual({ job: 'metrics', ranAt: '2026-11-30T22:00:00Z', ok: false, detail: {} })
    expect(toJob({ job: 'prices', ran_at: '2026-11-30T22:00:00Z' })?.ok).toBe(true)
    expect(toJob({ job: 'metrics', ran_at: 'not a time' })).toBeNull()
    expect(toJob({ ran_at: '2026-11-30T22:00:00Z' })).toBeNull()
    expect(jobAt([j!], 'metrics')).toBe('2026-11-30T22:00:00Z')
    expect(jobAt([j!], 'universe')).toBeNull()
  })

  it('toCriteriaRow accepts whole versions from 1', () => {
    expect(toCriteriaRow({ version: '2', config: { v: 1 }, note: null, created_at: '2026-11-30T10:00:00Z' })).toEqual({ version: 2, config: { v: 1 }, note: null, createdAt: '2026-11-30T10:00:00Z' })
    expect(toCriteriaRow({ version: 0, config: {} })).toBeNull()
    expect(toCriteriaRow({ version: 1.5, config: {} })).toBeNull()
  })

  it('toPriceRows keeps valid rows only and reads numeric strings', () => {
    expect(toPriceRows([
      { symbol: 'AAPL', day: '2026-11-30', close: '190.1' },
      { symbol: 'MSFT', day: 'bad', close: 1 },
      { symbol: 'NVDA', day: '2026-11-30', close: 0 },
      { symbol: null, day: '2026-11-30', close: 5 },
    ])).toEqual([{ symbol: 'AAPL', day: '2026-11-30', close: 190.1 }])
  })

  it('lastCloses, staleSymbols and mergeCloses', () => {
    const last = lastCloses({ A: { '2026-11-27': 1, '2026-11-30': 2 }, B: {} })
    expect(last).toEqual({ A: { close: 2, day: '2026-11-30' } })
    expect(staleSymbols(['A', 'B', 'C'], last, '2026-11-30')).toEqual(['B', 'C'])
    expect(staleSymbols(['A'], last, '2026-12-01')).toEqual(['A'])
    expect(mergeCloses({ A: { d1: 1 } }, { A: { d1: 9, d2: 2 }, B: { d1: 3 } })).toEqual({ A: { d1: 1, d2: 2 }, B: { d1: 3 } })
  })
})

describe('lt_inputs rows', () => {
  const data = demoInputs(TODAY).ORBITL
  const row = (over: Record<string, unknown>) => ({ id: 'a', symbol: 'ORBITL', data, source_kind: 'manual', as_of: '2026-11-30', created_at: '2026-11-30T10:00:00Z', ...over })

  it('toInputsRow validates the stored data', () => {
    expect(toInputsRow(row({}))).toEqual({ id: 'a', symbol: 'ORBITL', data, source: 'manual', asOf: '2026-11-30', createdAt: '2026-11-30T10:00:00Z' })
    expect(toInputsRow(row({ source_kind: 'ai', as_of: null }))).toMatchObject({ source: 'ai', asOf: data.asOf })
    expect(toInputsRow(row({ data: { asOf: 'yesterday', urls: {} } }))).toBeNull()
    expect(toInputsRow(row({ data: { ...data, waccPct: 0 } }))).toBeNull()
    expect(toInputsRow(row({ symbol: 'no symbol' }))).toBeNull()
  })

  it('latestInputs keeps the newest row per company', () => {
    const a = toInputsRow(row({ id: 'old', symbol: 'GOOG', created_at: '2026-11-01T10:00:00Z' }))!
    const b = toInputsRow(row({ id: 'new', symbol: 'GOOGL', created_at: '2026-11-20T10:00:00Z' }))!
    const c = toInputsRow(row({ id: 'mid', symbol: 'GOOGL', created_at: '2026-11-10T10:00:00Z' }))!
    const map = latestInputs([a, b, c] as LtInputsRow[])
    expect(Object.keys(map)).toEqual(['GOOGL'])
    expect(inputsFor(map, 'GOOG')?.id).toBe('new')
  })

  it('a saved version keeps its identity across reloads, which re-map the rows (the calculator form resets only on a new one)', () => {
    const first = latestInputs([toInputsRow(row({}))!])
    const reload = latestInputs([toInputsRow(row({}))!])
    expect(inputsFor(reload, 'ORBITL')).not.toBe(inputsFor(first, 'ORBITL'))                 // a new object on every load
    expect(inputsVersion(inputsFor(reload, 'ORBITL'))).toBe(inputsVersion(inputsFor(first, 'ORBITL')))
    const saved = latestInputs([toInputsRow(row({}))!, toInputsRow(row({ id: 'b', created_at: '2026-12-01T09:00:00Z' }))!])
    expect(inputsVersion(inputsFor(saved, 'ORBITL'))).not.toBe(inputsVersion(inputsFor(first, 'ORBITL')))
    expect(inputsVersion(undefined)).toBe('')
  })

  it('inputsInsert normalises the symbol and refuses bad symbols or data', () => {
    const r = inputsInsert(' brk-b ', data)
    expect(r).toEqual({ ok: true, row: { symbol: 'BRK.B', data, source_kind: 'manual', as_of: data.asOf } })
    expect(inputsInsert('ORBITL', data, 'ai')).toMatchObject({ ok: true, row: { source_kind: 'ai' } })
    expect(inputsInsert('not a symbol!', data)).toEqual({ ok: false, error: { key: 'Not a valid symbol: {s}', vars: { s: 'not a symbol!' } } })
    expect(inputsInsert('ORBITL', { ...data, ltgPct: -100 } as LtInputs)).toEqual({ ok: false, error: { key: 'Check the values.' } })
  })
})

describe('calculator input form', () => {
  it('parseNum reads empty, comma decimals and thousands separators', () => {
    expect(parseNum('')).toBeUndefined()
    expect(parseNum('   ')).toBeUndefined()
    expect(parseNum(' 12,5 ')).toBe(12.5)
    expect(parseNum('1,234.5')).toBe(1234.5)
    expect(parseNum('-0.8')).toBe(-0.8)
    expect(parseNum('abc')).toBeNaN()
  })

  it('defaultFy1End is the first Dec 31 at least 90 days ahead', () => {
    expect(defaultFy1End('2026-09-01')).toBe('2026-12-31')
    expect(defaultFy1End('2026-10-03')).toBe('2027-12-31')
    expect(defaultFy1End(TODAY)).toBe('2027-12-31')
  })

  it('an empty form has the next two year ends and no values', () => {
    const f = inputsToForm(null, TODAY)
    expect(f.asOf).toBe(TODAY)
    expect(f.est[0]).toMatchObject({ label: 'FY1', periodEnd: '2027-12-31', low: '', basis: 'adjusted' })
    expect(f.est[1].periodEnd).toBe('2028-12-31')
    expect(f.est.map(e => e.label)).toEqual(['FY1', 'FY2', 'FY3', 'FY4', 'FY5', 'FY6'])
    expect(formToInputs(f)).toEqual({ ok: true, data: { asOf: TODAY, urls: {} } })
  })

  it('saved inputs survive a round trip through the form (with today as the new date)', () => {
    for (const [s, d] of Object.entries(demoInputs(TODAY))) {
      const r = formToInputs(inputsToForm(d, TODAY))
      expect(r, s).toEqual({ ok: true, data: { ...d, asOf: TODAY } })
    }
  })

  const base = (): InputsForm => inputsToForm(demoInputs(TODAY).ORBITL, TODAY)
  const fail = (f: InputsForm) => {
    const r = formToInputs(f)
    if (r.ok) throw new Error('expected a validation error')
    return { field: r.field, key: r.error.key, vars: r.error.vars }
  }

  it('reports the first bad field with an English key', () => {
    expect(fail({ ...base(), asOf: '1.12.2026' })).toMatchObject({ field: 'asOf', key: 'Enter the date the figures were taken.' })
    expect(fail({ ...base(), ttmEpsAdj: 'four' })).toMatchObject({ field: 'ttmEpsAdj', key: 'Enter EPS as a number.' })
    expect(fail({ ...base(), ltgPct: '-100' })).toMatchObject({ field: 'ltgPct', key: 'Growth must be between −99% and 1000%.' })
    expect(fail({ ...base(), waccPct: '0' })).toMatchObject({ field: 'waccPct', key: 'WACC must be above 0% and at most 50%.' })
    expect(fail({ ...base(), multiple: '1001' })).toMatchObject({ field: 'multiple', key: 'The P/E multiple must be above 0 and at most 1000.' })
    expect(fail({ ...base(), sector: 'x'.repeat(81) })).toMatchObject({ field: 'sector', key: 'Keep the sector under 80 characters.' })
    const est = (i: number, e: Partial<InputsForm['est'][number]>) => { const b = base(); return { ...b, est: b.est.map((x, j) => (j === i ? { ...x, ...e } : x)) } }
    expect(fail(est(0, { low: '9', avg: '5' }))).toEqual({ field: 'fy1', key: 'Fill low, average and high for {y}, with low ≤ average ≤ high.', vars: { y: 'FY1' } })
    expect(fail(est(1, { low: '5', avg: '6', high: '7', analysts: '' }))).toEqual({ field: 'fy2', key: 'Enter the number of analysts for {y}.', vars: { y: 'FY2' } })
    expect(fail(est(0, { periodEnd: '' }))).toEqual({ field: 'fy1', key: 'Enter the fiscal year end for {y}.', vars: { y: 'FY1' } })
    expect(fail({ ...base(), urls: { ...base().urls, growth: 'http://example.com' } })).toMatchObject({ field: 'url_growth', key: 'Links must start with https://' })
  })

  it('labels the estimate years in fiscal order, whatever the row order; typed labels stay', () => {
    const b = inputsToForm(null, TODAY)
    const row = (i: number, periodEnd: string, label = `FY${i + 1}`) => ({ ...b.est[i], label, periodEnd, low: '1', avg: '2', high: '3', analysts: '10' })
    const r = formToInputs({ ...b, est: b.est.map((x, i) => (i === 0 ? row(0, '2028-09-30') : i === 1 ? row(1, '2027-09-30') : x)) })
    expect(r.ok && [r.data.fy1?.label, r.data.fy1?.periodEnd, r.data.fy2?.label]).toEqual(['FY1', '2027-09-30', 'FY2'])
    const typed = formToInputs({ ...b, est: b.est.map((x, i) => (i === 0 ? row(0, '2028-09-30', 'Sep 2028') : i === 1 ? row(1, '2027-09-30') : x)) })
    expect(typed.ok && [typed.data.fy1?.label, typed.data.fy2?.label]).toEqual(['FY1', 'Sep 2028'])
  })

  it('keeps https links and leaves out empty estimate years', () => {
    const b = inputsToForm(demoInputs(TODAY).CEDARH, TODAY)
    const f = { ...b, urls: { growth: ' https://example.com/a ', wacc: '', estimates: '', other: '' }, est: b.est.map((x, i) => (i === 1 ? inputsToForm(null, TODAY).est[1] : x)) }
    const r = formToInputs(f)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.data.urls).toEqual({ growth: 'https://example.com/a' })
      expect(r.data.fy2).toBeUndefined()
      expect(isLtInputs(r.data)).toBe(true)
    }
  })
})

describe('metrics cache', () => {
  const fakeStore = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, m }
  }
  it('writes, reads back and is used only while metrics.ran_at is unchanged', () => {
    const store = fakeStore()
    expect(readMetricsCache(store)).toBeNull()
    const rows = Object.values(demoMetrics(TODAY))
    writeMetricsCache({ v: 1, ranAt: '2026-11-30T22:30:00Z', rows }, store)
    const c = readMetricsCache(store)
    expect(c?.rows.length).toBe(rows.length)
    expect(cacheUsable(c, '2026-11-30T22:30:00Z')).toBe(true)
    expect(cacheUsable(c, '2026-12-01T22:30:00Z')).toBe(false)
    expect(cacheUsable(c, null)).toBe(false)
    expect(cacheUsable(null, '2026-11-30T22:30:00Z')).toBe(false)
  })
  it('ignores broken or foreign cache entries and a missing store', () => {
    const store = fakeStore()
    store.m.set('tradepilot-lt-metrics', '{not json')
    expect(readMetricsCache(store)).toBeNull()
    store.m.set('tradepilot-lt-metrics', JSON.stringify({ v: 2, ranAt: 'x', rows: [] }))
    expect(readMetricsCache(store)).toBeNull()
    expect(readMetricsCache(null)).toBeNull()
    expect(() => writeMetricsCache({ v: 1, ranAt: 'x', rows: [] }, null)).not.toThrow()
  })
})

describe('freshness', () => {
  it('price tone: ok under 3 sessions, amber from 3 to 10, red after 10, none without a day', () => {
    expect(priceTone(0)).toBe('ok')
    expect(priceTone(2)).toBe('ok')
    expect(priceTone(3)).toBe('amber')
    expect(priceTone(10)).toBe('amber')
    expect(priceTone(11)).toBe('red')
    expect(priceTone(null)).toBe('none')
  })
  it('counts sessions on the NYSE calendar and flags a build under 80%', () => {
    const jobs = [toJob({ job: 'metrics', ran_at: '2026-11-30T22:00:00Z' })!, toJob({ job: 'prices', ran_at: '2026-11-30T22:00:00Z', ok: false })!]
    const f = freshness({ universe: 1520, facts: 1000, priceDay: '2026-11-25', jobs, nportAsOf: '2026-09-30', today: TODAY })
    // 11-26 is Thanksgiving: 11-27, 11-30 and 12-01 are the three sessions after 11-25.
    expect(f.priceAge).toBe(sessionsBetween('2026-11-25', TODAY))
    expect(f.priceAge).toBe(3)
    expect(f.priceTone).toBe('amber')
    expect(f.factsPct).toBeCloseTo(65.79, 1)
    expect(f.building).toBe(true)
    expect(f.metricsAt).toBe('2026-11-30T22:00:00Z')
    expect(f.failed).toEqual(['prices'])
    expect(f.covered).toBe(true)
    // a failed one-symbol refresh (a mistyped "Why not?") is not a failed data run
    expect(freshness({ universe: 1, facts: 1, priceDay: TODAY, jobs: [toJob({ job: 'refresh', ran_at: '2026-11-30T22:00:00Z', ok: false })!], nportAsOf: null, today: TODAY }).failed).toEqual([])
    const done = freshness({ universe: 1520, facts: 1300, priceDay: TODAY, jobs: [], nportAsOf: null, today: TODAY })
    expect(done.building).toBe(false)
    expect(done.priceTone).toBe('ok')
    const none = freshness({ universe: null, facts: null, priceDay: null, jobs: [], nportAsOf: null, today: TODAY })
    expect(none).toMatchObject({ building: false, factsPct: null, priceAge: null, priceTone: 'none' })
  })
})

describe('EPS source and snapshot facts', () => {
  const snap = (eps: (number | null)[]) => snapFacts({
    fetchedAt: '2026-12-01T08:00:00Z',
    profile: { name: 'Apple', price: 190, sector: 'Technology', marketCap: 3e12 } as unknown as Parameters<typeof snapFacts>[0]['profile'],
    years: eps.map((e, i) => ({ year: String(2022 + i), revenue: null, netIncome: null, eps: e })),
  })
  it('snapFacts takes the latest fiscal year with an EPS', () => {
    expect(snap([5, 6, null])).toEqual({ name: 'Apple', price: 190, eps: 6, epsYear: '2023', sector: 'Technology', cap: 3e12, at: '2026-12-01T08:00:00Z' })
    expect(snap([]).eps).toBeNull()
  })
  it('epsOf prefers the SEC TTM EPS, then the snapshot fiscal year, then none', () => {
    const m = toMetrics({ symbol: 'AAPL', m: { v: 1, s: 'AAPL', eps: 6.5, end: '2026-09-27' } })
    const f: SnapFacts = snap([6.1])
    expect(epsOf(m, f)).toEqual({ eps: 6.5, src: 'sec_ttm', year: '2026-09-27' })
    expect(epsOf(null, f)).toEqual({ eps: 6.1, src: 'snapshot_fy', year: '2022' })
    expect(epsOf(null, null)).toEqual({ eps: null, src: null, year: null })
  })
})

describe('demo data (fictional)', () => {
  const metrics = demoMetrics(TODAY), inputs = demoInputs(TODAY), screen = demoScreen(TODAY)

  it('has eight made-up six-letter symbols with metrics and valid inputs', () => {
    expect(DEMO_SYMBOLS.length).toBe(8)
    for (const s of DEMO_SYMBOLS) {
      expect(s).toMatch(/^[A-Z]{6}$/)
      expect(metrics[s]?.s).toBe(s)
    }
    for (const d of Object.values(inputs)) expect(isLtInputs(d)).toBe(true)
    expect(inputs.SOLACE).toBeUndefined()
  })

  it('the calculator agrees with the demo screen statuses', () => {
    const v = (s: string) => valueFor({ price: metrics[s].price, metrics: metrics[s], inputs: inputs[s], criteria: LT_CRITERIA_V2 })
    for (const r of screen.filter(x => x.status === 'pass')) {
      const o = v(r.s)
      expect(o.ok && o.value.pass, r.s).toBe(true)
    }
    for (const s of ['CEDARH', 'MERIDP', 'PINNAC']) {
      const o = v(s)
      expect(o.ok && !o.value.pass, s).toBe(true)
    }
    expect(v('SOLACE').ok).toBe(false)
    expect(screen.map(r => r.s).sort()).toEqual([...DEMO_SYMBOLS].sort())
  })

  it('closes end at the demo price and the lots are bought at the closes', () => {
    const closes = demoCloses(TODAY), day = demoDay(TODAY)
    for (const s of DEMO_SYMBOLS) expect(closes[s][day], s).toBe(metrics[s].price)
    const trades = demoTrades(TODAY)
    for (const t of trades) expect(t.entry_price, t.symbol).toBe(closes[t.symbol][t.opened_at!.slice(0, 10)])
    expect(heldSymbols(trades).sort()).toEqual(['CEDARH', 'ORBITL', 'QQQ'])
  })

  it('dates the demo data to a session whose close has passed, never ahead of the clock', () => {
    // Tue 2026-12-01 at 13:45 ET (20:45 Israel): the Tuesday close does not exist yet.
    const now = Date.parse('2026-12-01T18:45:00Z')
    expect(demoDay(etDay(now))).toBe('2026-11-30')
    for (const j of demoJobs(etDay(now))) expect(Date.parse(j.ranAt)).toBeLessThanOrEqual(now)
    expect(freshness({ universe: 8, facts: 8, priceDay: demoDay(etDay(now)), jobs: [], nportAsOf: null, today: etDay(now) }).priceAge).toBe(1)
    // Any ET day, from its first minute: weekend, Monday, a holiday.
    for (const d of ['2026-11-26', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-25']) {
      for (const j of demoJobs(d)) expect(Date.parse(j.ranAt), d).toBeLessThanOrEqual(etInstant(d, '00:01'))
      expect(demoDay(d) < d, d).toBe(true)
    }
  })

  it('tracking against QQQ and SPY covers every demo lot', () => {
    const res = trackVsBenchmarks(demoTrades(TODAY), demoCloses(TODAY), { today: TODAY, benchmarks: ['QQQ', 'SPY'] })
    expect(res.missing).toEqual([])
    expect(res.lots.length).toBe(4)
    expect(res.coveragePct).toBe(100)
    expect(res.points.length).toBeGreaterThan(100)
  })
})

describe('loadCloses', () => {
  type Row = { symbol: string; day: string; close: number }
  /** lt_prices stub: filters, sorts by the requested orders and serves offset ranges like PostgREST. */
  const pricesDb = (rows: Row[], log: string[]) => ({
    from(table: string) {
      let list = [...rows], sorted: Row[] | null = null
      const orders: [keyof Row, boolean][] = []
      const q = {
        select(cols: string) { log.push(`${table}: ${cols}`); return q },
        in(c: keyof Row, v: string[]) { list = list.filter(r => v.includes(String(r[c]))); return q },
        gte(c: keyof Row, v: string) { list = list.filter(r => String(r[c]) >= v); return q },
        order(c: keyof Row, o?: { ascending?: boolean }) { orders.push([c, o?.ascending !== false]); log.push(`order ${c} ${o?.ascending === false ? 'desc' : 'asc'}`); return q },
        range(a: number, b: number) {
          sorted ??= [...list].sort((x, y) => { for (const [c, asc] of orders) { const d = String(x[c]).localeCompare(String(y[c])); if (d) return asc ? d : -d } return 0 })
          log.push(`range ${a}-${b}`)
          return Promise.resolve({ data: sorted.slice(a, b + 1), error: null })
        },
      }
      return q
    },
  }) as unknown as LtDb
  const SYMS = ['QQQ', 'SPY', ...Array.from({ length: 20 }, (_, i) => `S${String(i + 1).padStart(2, '0')}`)]
  const sessions = (n: number, last: string) => { const out = [last]; while (out.length < n) out.push(prevSessionDay(out[out.length - 1])); return out.reverse() }

  it('reads the newest closes first and says from which day they are complete when the page limit is hit', async () => {
    // 22 symbols × 1,000 sessions = 22,000 rows: more than 20 pages of 1,000. The old ascending read dropped the newest ~2,000.
    const days = sessions(1000, '2026-11-27')
    const rows = days.flatMap((day, i) => SYMS.map(symbol => ({ symbol, day, close: 100 + i })))
    const log: string[] = []
    const r = await loadCloses(SYMS, days[0], '2026-11-30', pricesDb(rows, log))
    const orders = log.filter(l => l.startsWith('order'))
    expect(orders.slice(0, 2)).toEqual(['order day desc', 'order symbol asc'])          // each page: newest first, then symbol
    expect(new Set(orders).size).toBe(2)
    expect(log.filter(l => l.startsWith('range'))).toHaveLength(CLOSES_MAX_PAGES)
    const full = Math.floor(CLOSES_MAX_PAGES * PAGE / SYMS.length)              // 909 whole sessions; the 910th was cut
    expect(r.cutFrom).toBe(days[days.length - full])
    for (const s of SYMS) {
      expect(Object.keys(r.closes[s]), s).toHaveLength(full)
      expect(r.closes[s]['2026-11-27'], s).toBe(100 + 999)
      expect(r.src[s]).toBe('lt_prices')
    }
    // Lots opened before cutFrom are listed, not compared with benchmarks bought years later (ltTrack).
    const lot = { id: 'old', symbol: 'S01', company: null, direction: 'LONG' as const, status: 'OPEN' as const, entry_price: 100, stop_loss: 0,
      take_profit: null, quantity: 1, exit_price: null, fees: 0, opened_at: days[0], closed_at: null, setup: null, notes: null, created_at: days[0],
      investment_horizon: 'LONG_TERM' as const }
    expect(trackVsBenchmarks([lot], r.closes, { today: '2026-11-30' }).missing.map(m => m.reason)).toEqual(['no_benchmark_close'])
  })

  it('reads everything and reports no cut below the page limit', async () => {
    const days = sessions(30, '2026-11-27')
    const rows = days.flatMap((day, i) => SYMS.map(symbol => ({ symbol, day, close: 50 + i })))
    const log: string[] = []
    const r = await loadCloses(['QQQ', 'SPY', 'S01', 'bad symbol!'], days[0], '2026-11-30', pricesDb(rows, log))
    expect(r.cutFrom).toBeNull()
    expect(Object.keys(r.closes).sort()).toEqual(['QQQ', 'S01', 'SPY'])
    expect(Object.keys(r.closes.QQQ)).toHaveLength(30)
    expect(log.filter(l => l.startsWith('range'))).toEqual(['range 0-999'])
  })
})

describe('Shortlist setup steps', () => {
  it('name no command the repo does not have', () => {
    const root = new URL('../', import.meta.url)
    const src = readFileSync(new URL('components/longterm/ShortlistTab.tsx', root), 'utf8')
    const worker = readFileSync(new URL('../../../worker/ibkr/worker.py', root), 'utf8')
    let flags = 0
    for (const m of src.matchAll(/worker\.py((?:\s+--[a-z][a-z-]*)+)/g)) for (const flag of m[1].trim().split(/\s+/)) { flags++; expect(worker, flag).toMatch(new RegExp(`["']${flag}["']`)) }
    expect(flags).toBeGreaterThan(0)
    expect(src).not.toMatch(/Deploy the long-term Edge Function/)
    expect(src).not.toContain('Coming later')
    expect(existsSync(new URL(`../../../supabase/migrations/${LT_MIGRATION}`, root))).toBe(true)
    expect(existsSync(new URL(`../../../supabase/migrations/${LT_CRON_MIGRATION}`, root))).toBe(true)
  })
})

describe('long-term page preferences', () => {
  it('passes usePref a fallback that stays the same object, not a new object, array or call on every render', () => {
    // usePref returns the fallback as is when nothing is stored; a fresh {} reset the ETF return draft on every render.
    const root = new URL('../', import.meta.url)
    const files = [...readdirSync(new URL('components/longterm/', root), { withFileTypes: true }).filter(d => d.isFile()).map(d => `components/longterm/${d.name}`), 'pages/LongTerm.tsx']
    let n = 0
    for (const f of files) {
      for (const m of readFileSync(new URL(f, root), 'utf8').matchAll(/\busePref\b[^(]*\(\s*'[^']*',\s*([^,]+),/g)) {
        n++
        expect(m[1].trim(), `${f}: ${m[0]}`).not.toMatch(/^[{[]|\)$/)
      }
    }
    expect(n).toBeGreaterThan(5)
  })
})

describe('Hebrew (LONGTERM_HE)', () => {
  const root = new URL('../', import.meta.url)
  const read = (p: string) => readFileSync(new URL(p, root), 'utf8')
  const unq = (s: string) => s.replace(/\\'/g, "'")
  const keys = new Set<string>()
  const files = [...readdirSync(new URL('components/longterm/', root), { withFileTypes: true }).filter(d => d.isFile()).map(d => `components/longterm/${d.name}`), 'pages/LongTerm.tsx']
  for (const f of files) {
    const src = read(f)
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(unq(m[1]))
    for (const m of src.matchAll(/const [A-Z_]+_TEXT\b[^=]*=\s*\{([\s\S]*?)\n\}/g)) for (const v of m[1].matchAll(/:\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(unq(v[1]))
  }
  const lib = read('lib/ltApi.ts')
  for (const m of lib.matchAll(/(?:key: |bad\([^,]+, )'((?:[^'\\]|\\.)*)'/g)) keys.add(unq(m[1]))
  keys.add(LT_MISSING_KEY)
  for (const m of read('lib/marketClock.ts').matchAll(/'\d{4}-\d{2}-\d{2}':\s*(?:'([^']+)'|"([^"]+)")/g)) keys.add(m[1] ?? m[2])

  it('finds the UI keys', () => {
    expect(keys.size).toBeGreaterThan(400)
    expect(keys.has('Rule check from the lessons, not a recommendation')).toBe(true)
    expect(keys.has('Thanksgiving')).toBe(true)
  })

  it('translates every key the page and the lt modules emit', () => {
    const missing = [...keys].filter(k => !LONGTERM_HE[k] && translate('he', k) === k)
    expect(missing).toEqual([])
  })

  it('keeps every {placeholder} of the English key', () => {
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
    for (const [en, he] of Object.entries(LONGTERM_HE)) expect(ph(he), en).toEqual(ph(en))
  })

  it('uses the agreed terms', () => {
    expect(LONGTERM_HE['Rule check from the lessons, not a recommendation']).toBe('בדיקת כללים מהשיעורים, לא המלצה')
    expect(LONGTERM_HE.Plan).toBe('תוכנית')
    expect(LONGTERM_HE.Shortlist).toBe('מועמדות להשקעה')
    expect([LONGTERM_HE.Must, LONGTERM_HE.Should, LONGTERM_HE.Info, LONGTERM_HE.Off]).toEqual(['חובה', 'רצוי', 'מידע', 'כבוי'])
  })
})

describe('estimate years, Seeking Alpha medians and the checklist (invest3-merged §7 item 5)', () => {
  const empty = () => inputsToForm(null, TODAY)
  const row = (periodEnd: string, avg: number, analysts: number) => ({ label: '', periodEnd, low: String(avg - 1), avg: String(avg), high: String(avg + 1), analysts: String(analysts), basis: 'adjusted' as const })

  it('monthEnd turns the picked month into its last day', () => {
    expect(monthEnd('2027-02')).toBe('2027-02-28')
    expect(monthEnd('2028-02')).toBe('2028-02-29')
    expect(monthEnd('2026-09')).toBe('2026-09-30')
    expect(monthEnd('2026-13')).toBe('')
    expect(monthEnd('')).toBe('')
  })

  it('saves the filled years in fiscal order: fy1 and fy2 are the first two, estimates holds all of them from three', () => {
    const f = empty()
    f.est = f.est.map((e, i) => (i === 0 ? row('2029-08-31', 9, 12) : i === 2 ? row('2027-08-31', 5, 30) : i === 4 ? row('2028-08-31', 7, 1) : e))
    const r = formToInputs(f)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.estimates?.map(e => [e.label, e.periodEnd])).toEqual([['FY1', '2027-08-31'], ['FY2', '2028-08-31'], ['FY3', '2029-08-31']])
    expect(r.data.fy1?.periodEnd).toBe('2027-08-31')
    expect(r.data.fy2?.analysts).toBe(1)
    expect(isLtInputs(r.data)).toBe(true)
    // Two years stay in fy1/fy2 only, as before.
    const two = formToInputs({ ...empty(), est: empty().est.map((e, i) => (i < 2 ? row(`${2027 + i}-12-31`, 3 + i, 9) : e)) })
    expect(two.ok && two.data.estimates).toBeUndefined()
  })

  it('refuses two years ending on the same day', () => {
    const f = empty()
    f.est = f.est.map((e, i) => (i < 2 ? row('2027-12-31', 4 + i, 9) : e))
    expect(formToInputs(f)).toEqual({ ok: false, field: 'fy2', error: { key: 'Two estimate years end on the same day ({d}).', vars: { d: '2027-12-31' } } })
  })

  it('keeps Seeking Alpha medians and the checklist only when filled, with their ranges', () => {
    expect(formToInputs(empty())).toEqual({ ok: true, data: { asOf: TODAY, urls: {} } })
    const f = empty()
    f.sectorMed = { ...f.sectorMed, peFwd: '27.8', pegFwd: '1,9', nmPct: '-3' }
    f.checklist = { thesis: '  cloud demand ', risks: '', articlesBull: '2', articlesBear: '0', countryRisk: 'no', cyclical: '', chartViewed: true }
    const r = formToInputs(f)
    expect(r.ok && r.data.sectorMed).toEqual({ asOf: TODAY, peFwd: 27.8, pegFwd: 1.9, nmPct: -3 })
    expect(r.ok && r.data.checklist).toEqual({ thesis: 'cloud demand', articlesBull: 2, articlesBear: 0, countryRisk: false, chartViewed: true })
    const bad = (g: Partial<InputsForm>) => { const x = formToInputs({ ...empty(), ...g }); return x.ok ? null : x.field }
    expect(bad({ sectorMed: { ...empty().sectorMed, peTtm: '0' } })).toBe('sm_peTtm')
    expect(bad({ sectorMed: { ...empty().sectorMed, ltgPct: '-100' } })).toBe('sm_ltgPct')
    expect(bad({ sectorMed: { ...empty().sectorMed, pegFwd: '2', asOf: '' } })).toBe('sm_asOf')
    expect(bad({ checklist: { ...empty().checklist, articlesBear: '2.5' } })).toBe('cl_articlesBear')
    expect(bad({ checklist: { ...empty().checklist, risks: 'x'.repeat(2001) } })).toBe('cl_risks')
  })

  it('keeps the source links of other fields through the form', () => {
    const d: LtInputs = { asOf: TODAY, ltgPct: 12, urls: { ltgPct: 'https://example.com/g', growth: 'https://example.com/a' } }
    const f = inputsToForm(d, TODAY)
    expect(f.moreUrls).toEqual({ ltgPct: 'https://example.com/g' })
    expect(formToInputs(f)).toEqual({ ok: true, data: d })
  })

  it('an AI preview fills the figures it has and keeps the checklist, typed links and exit P/E', () => {
    const f = inputsToForm(demoInputs(TODAY).ORBITL, TODAY)
    f.multiple = '30'
    const p: LtInputs = {
      asOf: TODAY, waccPct: 9.1, urls: { waccPct: 'https://example.com/w' },
      estimates: [
        { label: 'FY2027', periodEnd: '2027-12-31', low: 5, avg: 5.2, high: 5.5, analysts: 20, basis: 'adjusted' },
        { label: 'FY2028', periodEnd: '2028-12-31', low: 6, avg: 6.1, high: 6.4, analysts: 15, basis: 'adjusted' },
        { label: 'FY2029', periodEnd: '2029-12-31', low: 7, avg: 7.3, high: 7.9, analysts: 1, basis: 'adjusted' },
      ],
    }
    const g = applyPreview(f, p, TODAY)
    expect(g.waccPct).toBe('9.1')
    expect(g.ltgPct).toBe(f.ltgPct)
    expect(g.multiple).toBe('30')
    expect(g.checklist).toEqual(f.checklist)
    expect(g.moreUrls.waccPct).toBe('https://example.com/w')
    const r = formToInputs(g)
    expect(r.ok && r.data.estimates?.length).toBe(3)
    expect(r.ok && r.data.fy1?.avg).toBe(5.2)
  })
})

describe('the rule screen in the browser', () => {
  const day = '2026-12-02'
  const rowsOf = (inputs: Record<string, LtInputs>): Record<string, LtInputsRow> =>
    latestInputs(Object.entries(inputs).map(([symbol, data]) => ({ id: symbol, symbol, data, source: 'manual' as const, asOf: data.asOf, createdAt: '2026-12-01T00:00:00Z' })))

  it('screens the demo metrics with the saved inputs, in screen order, and the demo screen is the same ltRules output', () => {
    const sc = screenUniverse(metricsMap(Object.values(demoMetrics(day))), LT_CRITERIA_V2, rowsOf(demoInputs(day)), day)
    expect(sc.rows.map(r => r.s).sort()).toEqual([...DEMO_SYMBOLS].sort())
    const rank = { pass: 0, near: 1, data: 2, fail: 3 }
    for (let i = 1; i < sc.rows.length; i++) expect(rank[sc.rows[i - 1].status]).toBeLessThanOrEqual(rank[sc.rows[i].status])
    expect(sc.rows.filter(r => r.status === 'pass').map(r => r.s).sort()).toEqual(['HARBRL', 'NORTHW', 'ORBITL', 'TIDALC'])
    expect(sc.rows.find(r => r.s === 'SOLACE')?.status).toBe('data')
    expect(demoScreen(day).map(r => [r.s, r.status])).toEqual(sc.rows.map(r => [r.s, r.status]))
    // The second way reads the latest covered year and is shown as INFO; ltg/peg read the stock's own SA medians.
    const orb = sc.rows.find(r => r.s === 'ORBITL')!
    expect(orb.rules.find(r => r.id === 'secondWay')).toMatchObject({ mode: 'info', v: { label: 'FY3' } })
    expect(orb.rules.find(r => r.id === 'ltg')?.st).toBe('pass')
    expect(orb.rules.find(r => r.id === 'fwdPath')?.v.path).toBe('24.49 → 20.69 → 17.39')
  })

  it('missing inputs never pass: without them the value, analysts and articles gates are unknown', () => {
    const sc = screenUniverse(metricsMap(Object.values(demoMetrics(day))), LT_CRITERIA_V2, {}, day)
    for (const r of sc.rows) {
      expect(r.status === 'pass', r.s).toBe(false)
      for (const id of ['value', 'analysts', 'articles']) expect(r.rules.find(x => x.id === id)?.st, `${r.s} ${id}`).toBe('unknown')
    }
    const harb = sc.rows.find(r => r.s === 'HARBRL')!
    expect(missedGates(harb).map(r => r.id)).toEqual(['value', 'analysts', 'articles'])
  })

  it('value.method fy_eps_pe_disc makes the gate read the second way (valueByMethod)', () => {
    const ms = Object.values(demoMetrics(day)), inp = demoInputs(day)
    const c: LtCriteria = { ...LT_CRITERIA_V2, value: { ...LT_CRITERIA_V2.value, method: 'fy_eps_pe_disc' } }
    const sc = screenUniverse(metricsMap(ms), c, rowsOf(inp), day)
    const orb = sc.rows.find(r => r.s === 'ORBITL')!
    const v = orb.rules.find(r => r.id === 'value')!, w = orb.rules.find(r => r.id === 'secondWay')!
    expect(v.v.method).toBe('fy_eps_pe_disc')
    expect(v.v.marginPct).toBeCloseTo(w.v.marginPct as number, 9)
    expect(v.st).toBe(w.st)
    // A stored version-1 set keeps its meaning: no second way, no V2-only rules.
    const one = checkOne(ms.find(m => m.s === 'ORBITL')!, sc.stats, upgradeV1(LT_CRITERIA_V1), inp.ORBITL, sc.ctx)
    expect(one.rules.map(r => r.id)).not.toContain('secondWay')
    expect(one.rules.map(r => r.id)).not.toContain('peg')
  })

  it('the server path (ltRules.screenAll, used by the digest) gives the same rows as the browser screen', () => {
    const ms = Object.values(demoMetrics(day)), inp = demoInputs(day)
    const c: LtCriteria = { ...LT_CRITERIA_V2, value: { ...LT_CRITERIA_V2.value, method: 'fy_eps_pe_disc' } }
    const browser = screenUniverse(metricsMap(ms), c, rowsOf(inp), day).rows
    const server = screenAll(ms, c, inp, { today: day })
    expect(server).toEqual(browser)
  })
})

describe('the long-term function and the AI preview (fixed modes only)', () => {
  const stub = (answer: { data?: unknown; error?: unknown }) => {
    const calls: { name: string; body: unknown }[] = []
    const fn = { functions: { invoke: async (name: string, o: { body: unknown }) => { calls.push({ name, body: o.body }); return { data: answer.data ?? null, error: answer.error ?? null } } } } as unknown as LtFn
    return { fn, calls }
  }
  const httpError = (status: number, body: unknown) => ({ message: 'Edge Function returned a non-2xx status code', context: { status, json: async () => body } })

  it('builds only the documented bodies', () => {
    expect(ltFnBody('build')).toEqual({ mode: 'build', max: BUILD_MAX })
    expect(ltFnBody('build', 50)).toEqual({ mode: 'build', max: 12 })
    expect(ltFnBody('build', 0)).toEqual({ mode: 'build', max: 1 })
    expect(ltFnBody('refresh', 'brk-b')).toEqual({ mode: 'refresh', symbol: 'BRK.B' })
    expect(ltFnBody('refresh', 'https://evil.example')).toBeNull()
    expect(ltFnBody('setup_check')).toEqual({ mode: 'setup_check' })
  })

  it('maps HTTP failures to English keys', () => {
    expect(fnErrorMsg('long-term', 404, null).key).toBe('The {fn} Edge Function is not deployed yet.')
    expect(fnErrorMsg('long-term', 429, { error: 'busy' }).key).toBe('Checked a moment ago. Try again in 15 seconds.')
    expect(fnErrorMsg('long-term', 400, { error: 'No SEC company for this symbol', key: 'unknown_symbol' }).key).toBe('SEC lists no company under this symbol. Check the spelling.')
    expect(fnErrorMsg('long-term', 500, { error: 'SEC_USER_AGENT is not set', key: 'sec_user_agent_missing' }).key).toMatch(/^The SEC contact/)
    expect(fnErrorMsg('market-data', 429, { error: 'Daily AI limit reached', key: 'lt_ai_daily_max', usage: { today: 10, max: 10 } }))
      .toEqual({ key: 'The daily AI limit is used up ({n} of {max}). The form still works by hand.', vars: { n: 10, max: 10 } })
    expect(fnErrorMsg('long-term', 500, { error: 'SEC_USER_AGENT is not set' })).toEqual({ key: 'The {fn} Edge Function answered: {msg}', vars: { fn: 'long-term', msg: 'SEC_USER_AGENT is not set' } })
    expect(fnErrorMsg('long-term', null, null).key).toBe('The {fn} Edge Function could not be reached.')
  })

  it('calls long-term with the mode and reads the answers', async () => {
    const b = stub({ data: { ok: true, done: [{ s: 'AAPL', status: 'ok', ms: 900 }, { bad: 1 }], due: 1508, wallMs: 30000 } })
    expect(await runBuild(b.fn)).toEqual({ done: [{ s: 'AAPL', status: 'ok' }], due: 1508 })
    expect(b.calls).toEqual([{ name: 'long-term', body: { mode: 'build', max: 12 } }])

    const r = stub({ data: { ok: true, symbol: 'AAPL', status: 'ok', metrics: { ...demoMetrics(TODAY).ORBITL, s: 'AAPL' } } })
    const got = await runRefresh('aapl', r.fn)
    expect(got.symbol).toBe('AAPL')
    expect(got.metrics?.s).toBe('AAPL')
    expect(r.calls[0].body).toEqual({ mode: 'refresh', symbol: 'AAPL' })

    const c = stub({ data: { secrets: { SEC_USER_AGENT: true, LT_CRON_SECRET: false, 'bad key': true }, sec: { ok: true, ms: 120 }, wiki: null } })
    expect(await runSetupCheck(c.fn)).toEqual({ secrets: { SEC_USER_AGENT: true, LT_CRON_SECRET: false }, sec: { ok: true, ms: 120 }, wiki: null })
    expect(toSetupCheck({ secrets: 'x' })).toBeNull()

    const e = stub({ error: httpError(404, null) })
    await expect(runBuild(e.fn)).rejects.toMatchObject({ message: 'The {fn} Edge Function is not deployed yet.', vars: { fn: 'long-term' } })
    await expect(runBuild(null)).rejects.toMatchObject({ message: 'Not available in demo mode.' })
    await expect(runRefresh('not a symbol!', stub({}).fn)).rejects.toMatchObject({ message: 'Not a valid symbol: {s}' })
  })

  it('reads an AI preview and refuses one whose proposal fails isLtInputs', async () => {
    const answer = {
      symbol: 'AAPL', generatedAt: '2026-12-02T20:00:00Z', model: 'm', paid: true,
      proposal: { asOf: '2026-12-02', ltgPct: 9.5, urls: { ltgPct: 'https://finance.example.com/a' } },
      dropped: [{ field: 'waccPct', reason: 'Source page was not retrieved' }], flags: [{ field: 'estimates:2029-09-30', code: 'Only 1 analyst covers this year' }],
      missing: ['waccPct'], sources: [{ title: 'A', url: 'https://finance.example.com/a' }, { title: 'B', url: 'javascript:alert(1)' }], usage: { today: 3, max: 10 },
    }
    const s = stub({ data: answer })
    const p = await gatherLtInputs('aapl', 'Apple Inc.', s.fn)
    expect(s.calls[0]).toEqual({ name: 'market-data', body: { ltInputs: { symbol: 'AAPL', company: 'Apple Inc.' } } })
    expect(p.proposal.ltgPct).toBe(9.5)
    expect(p.sources).toEqual([{ title: 'A', url: 'https://finance.example.com/a' }])
    expect(p.usage).toEqual({ today: 3, max: 10 })
    expect(p.flags[0].code).toBe('Only 1 analyst covers this year')
    expect(toAiPreview({ ...answer, proposal: { asOf: 'x', urls: {} } })).toBeNull()
    const limit = stub({ error: httpError(429, { error: 'Daily AI limit reached', key: 'lt_ai_daily_max', usage: { today: 10, max: 10 } }) })
    await expect(gatherLtInputs('AAPL', null, limit.fn)).rejects.toMatchObject({ vars: { n: 10, max: 10 } })
  })

  it('ltMissing also names the migration for a missing lt_* column', () => {
    expect(ltMissing({ code: '42703', message: 'column lt_companies.price_err_until does not exist' })).toEqual({ key: LT_MISSING_KEY, vars: { file: LT_MIGRATION } })
    expect(ltMissing({ code: '42703', message: 'column trades.foo does not exist' })).toBeNull()
  })
})

describe('sameInputs', () => {
  it('compares by content, not key order or date', () => {
    const d = demoInputs(TODAY).ORBITL
    const r = formToInputs(inputsToForm(d, '2026-12-05'))
    expect(r.ok && sameInputs(r.data, d)).toBe(true)
    const reordered = Object.fromEntries(Object.entries(d).reverse()) as unknown as LtInputs
    expect(sameInputs(reordered, d)).toBe(true)
    expect(sameInputs({ ...d, waccPct: 9.6 }, d)).toBe(false)
    expect(sameInputs(d, undefined)).toBe(false)
  })
})
