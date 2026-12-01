import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import {
  cacheUsable, defaultFy1End, epsOf, formToInputs, freshness, heldSymbols, inputsFor, inputsInsert, inputsToForm, inputsVersion, jobAt,
  lastCloses, latestInputs, loadCloses, LT_MIGRATION, LT_MISSING_KEY, ltMissing, mergeCloses, metricsFor, metricsMap, parseNum, priceTone,
  readMetricsCache, snapFacts, staleSymbols, toCriteriaRow, toInputsRow, toJob, toMetrics, toPriceRows, valueFor, writeMetricsCache,
  CLOSES_MAX_PAGES, PAGE, type InputsForm, type LtDb, type LtInputsRow, type SnapFacts,
} from './ltApi'
import { DEMO_SYMBOLS, demoCloses, demoDay, demoInputs, demoJobs, demoMetrics, demoScreen, demoTrades } from './ltDemo'
import { isLtInputs, type LtInputs } from './ltTypes'
import { LT_CRITERIA_V1 } from './ltCriteria'
import { etDay, etInstant, prevSessionDay, sessionsBetween } from './marketClock'
import { trackVsBenchmarks } from './ltTrack'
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
    expect(f.fy1).toMatchObject({ label: 'FY1', periodEnd: '2027-12-31', low: '', basis: 'adjusted' })
    expect(f.fy2.periodEnd).toBe('2028-12-31')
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
    expect(fail({ ...base(), fy1: { ...base().fy1, low: '9', avg: '5' } })).toEqual({ field: 'fy1', key: 'Fill low, average and high for {y}, with low ≤ average ≤ high.', vars: { y: 'FY1' } })
    expect(fail({ ...base(), fy2: { ...base().fy2, low: '5', avg: '6', high: '7', analysts: '' } })).toEqual({ field: 'fy2', key: 'Enter the number of analysts for {y}.', vars: { y: 'FY2' } })
    expect(fail({ ...base(), fy1: { ...base().fy1, periodEnd: '' } })).toEqual({ field: 'fy1', key: 'Enter the fiscal year end for {y}.', vars: { y: 'FY1' } })
    expect(fail({ ...base(), urls: { ...base().urls, growth: 'http://example.com' } })).toMatchObject({ field: 'url_growth', key: 'Links must start with https://' })
  })

  it('keeps https links and leaves out empty estimate years', () => {
    const f = { ...base(), urls: { growth: ' https://example.com/a ', wacc: '', estimates: '', other: '' }, fy2: inputsToForm(null, TODAY).fy2 }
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
    const v = (s: string) => valueFor({ price: metrics[s].price, metrics: metrics[s], inputs: inputs[s], criteria: LT_CRITERIA_V1 })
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
  it('name no command the repo does not have, and mark the steps that ship later', () => {
    const root = new URL('../', import.meta.url)
    const src = readFileSync(new URL('components/longterm/ShortlistTab.tsx', root), 'utf8')
    const worker = readFileSync(new URL('../../../worker/ibkr/worker.py', root), 'utf8')
    for (const m of src.matchAll(/worker\.py((?:\s+--[a-z][a-z-]*)+)/g)) for (const flag of m[1].trim().split(/\s+/)) expect(worker, flag).toContain(`'${flag}'`)
    expect(src).not.toMatch(/Deploy the long-term Edge Function|Apply the long-term cron migration/)
    expect(src).toMatch(/LATER_STEPS[^\n]*'function', 'cron', 'universe', 'prices'/)
    expect(src).toContain("t('Coming later')")
  })
})

describe('long-term page preferences', () => {
  it('passes usePref a fallback that stays the same object, not a new object, array or call on every render', () => {
    // usePref returns the fallback as is when nothing is stored; a fresh {} reset the ETF return draft on every render.
    const root = new URL('../', import.meta.url)
    const files = [...readdirSync(new URL('components/longterm/', root)).map(f => `components/longterm/${f}`), 'pages/LongTerm.tsx']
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
  const files = [...readdirSync(new URL('components/longterm/', root)).map(f => `components/longterm/${f}`), 'pages/LongTerm.tsx']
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
    expect(LONGTERM_HE.Shortlist).toBe('רשימה מצומצמת')
    expect([LONGTERM_HE.Must, LONGTERM_HE.Should, LONGTERM_HE.Info, LONGTERM_HE.Off]).toEqual(['חובה', 'רצוי', 'מידע', 'כבוי'])
  })
})
