import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { LT_CRITERIA_V1, LT_CRITERIA_V2 } from '../_shared/scan/ltCriteria.ts'
import { screenAll } from '../_shared/scan/ltRules.ts'
import { DIGEST_FOOTER } from '../_shared/scan/ltDigest.ts'
import type { LtMetrics } from '../_shared/scan/ltTypes.ts'
import { parseConstituents } from '../_shared/scan/ltWiki.ts'
import { addSessions } from '../_shared/scan/marketClock.ts'
import {
  backoff, CORE_ETFS, digestRun, dropIndexOf, FACTS_MAX_PER_CALL, heldFromTrades, latestInputs, mergeUniverse, MODE_CALLERS, ownerFrom, parseDigestLast, parseRequest,
  passNearOf, planPrices, prefSymbols, pricesPlan, secretCaller, type CompanyCore, type PlanCompany, type PlanPricesInput,
} from './jobs.ts'
import { conceptUrl, factsUrl, isFixedUrl, makeFetcher, nportUrl, SEC_GAP_MS, SEC_TICKERS_URL, SourceError, submissionsUrl, WIKI_URLS } from './sources.ts'
import { makeStore, PAGE } from './store.ts'

const FIX = join(__dirname, '../../../apps/web/src/lib/__fixtures__/lt')
const DAY = '2026-12-02'
const NOW = Date.parse('2026-12-02T22:00:00Z')
const SECRET = 'x'.repeat(24)

describe('requests and auth (spec §2.4)', () => {
  it('modes, limits and bad bodies', () => {
    expect(parseRequest({ mode: 'facts' })).toEqual({ ok: true, req: { mode: 'facts', max: FACTS_MAX_PER_CALL } })
    expect(parseRequest({ mode: 'build', max: 13 }).ok).toBe(false)
    expect(parseRequest({ mode: 'price_plan' })).toEqual({ ok: true, req: { mode: 'price_plan', budget: 300 } })
    expect(parseRequest({ mode: 'price_plan', budget: 2001 }).ok).toBe(false)
    expect(parseRequest({ mode: 'refresh', symbol: ' brk.b ' })).toEqual({ ok: true, req: { mode: 'refresh', symbol: 'BRK.B' } })
    expect(parseRequest({ mode: 'refresh', symbol: 'https://x' }).ok).toBe(false)
    expect(parseRequest({ mode: 'digest' })).toEqual({ ok: true, req: { mode: 'digest', dryRun: false } })
    expect(parseRequest({ mode: 'nope' }).ok).toBe(false)
    expect(parseRequest({ mode: 'scan_run', scanId: '0000000A-0000-0000-0000-00000000000B' }))
      .toEqual({ ok: true, req: { mode: 'scan_run', scanId: '0000000a-0000-0000-0000-00000000000b' } })
    expect(parseRequest({ mode: 'scan_run' })).toEqual({ ok: false, error: 'scanId must be a UUID', key: 'bad_scan_id' })
    expect(parseRequest({ mode: 'scan_run', scanId: '0000000a-0000-0000-0000-00000000000b; drop' }).ok).toBe(false)
    expect(parseRequest({ mode: 'scan_run', scanId: 7 }).ok).toBe(false)
    expect(parseRequest([]).ok).toBe(false)
    expect(parseRequest(null).ok).toBe(false)
  })

  it('prices rows: ≤25, valid bars, later duplicates win, err codes only', () => {
    const row = { s: 'AAPL', bars: [['2026-12-02', 280], ['2026-12-01', 279], ['2026-12-02', 281]] }
    const p = parseRequest({ mode: 'prices', rows: [row, { s: 'X', bars: [], err: 'no_contract' }] })
    expect(p.ok && p.req.mode === 'prices' && p.req.rows).toEqual([{ s: 'AAPL', bars: [['2026-12-01', 279], ['2026-12-02', 281]] }, { s: 'X', bars: [], err: 'no_contract' }])
    expect(parseRequest({ mode: 'prices', rows: Array.from({ length: 26 }, () => row) }).ok).toBe(false)
    expect(parseRequest({ mode: 'prices', rows: [{ s: 'AAPL', bars: [['2026-12-02', -1]] }] }).ok).toBe(false)
    expect(parseRequest({ mode: 'prices', rows: [{ s: 'AAPL', bars: [], err: '<script>' }] }).ok).toBe(false)
    expect(parseRequest({ mode: 'prices', rows: [] }).ok).toBe(false)
  })

  it('secrets: ≥24 chars, constant-time match, errors name the secret but never its value', () => {
    expect(secretCaller({ cron: SECRET, ingest: null }, { cron: SECRET })).toEqual({ ok: true, caller: 'cron' })
    expect(secretCaller({ cron: null, ingest: SECRET }, { ingest: SECRET })).toEqual({ ok: true, caller: 'worker' })
    expect(secretCaller({ cron: 'y'.repeat(24), ingest: null }, { cron: SECRET })).toMatchObject({ ok: false, status: 401 })
    const short = secretCaller({ cron: 'short', ingest: null }, { cron: 'short' })
    expect(short).toMatchObject({ ok: false, status: 500, key: 'lt_cron_secret_missing' })
    expect(JSON.stringify(short)).not.toContain('"short"')
    expect(secretCaller({ cron: null, ingest: null }, { cron: SECRET })).toBeNull()
    expect(MODE_CALLERS.prices).toEqual(['worker'])
    expect(MODE_CALLERS.digest).toEqual(['cron'])
    expect(MODE_CALLERS.refresh).toEqual(['user'])
    expect(MODE_CALLERS.scan_run).toEqual(['user'])   // a user's own scan only; never cron or the worker
  })
})

describe('facts retries (spec §3.3)', () => {
  it('backoff doubles, fails at 4', () => {
    let s = { facts_status: 'ok' as const, facts_attempts: 0 }
    const waits: number[] = []
    let last = backoff(s, 'failed', NOW)
    for (let i = 0; i < 3; i++) {
      waits.push((Date.parse(last.facts_next_at) - NOW) / 60_000)
      if (i < 2) { s = { facts_status: last.facts_status as 'ok', facts_attempts: last.facts_attempts }; last = backoff(s, 'failed', NOW) }
    }
    expect(waits.slice(0, 3)).toEqual([15, 30, 60])
    const fourth = backoff({ facts_status: 'ok', facts_attempts: 3 }, 'failed', NOW)
    expect(fourth.facts_status).toBe('failed')
    expect((Date.parse(fourth.facts_next_at) - NOW) / 86_400_000).toBe(7)
    expect(backoff({ facts_status: 'due', facts_attempts: 0 }, 'ok', NOW)).toMatchObject({ facts_status: 'ok', facts_attempts: 0, claimed_at: null })
    expect((Date.parse(backoff({ facts_status: 'due', facts_attempts: 2 }, 'missing', NOW).facts_next_at) - NOW) / 86_400_000).toBe(30)
    expect(backoff({ facts_status: 'too_large', facts_attempts: 0 }, 'too_large', NOW).facts_status).toBe('too_large')
    // a retry after `failed` is `due` again, and the wait never passes a day
    expect(backoff({ facts_status: 'failed', facts_attempts: 0 }, 'failed', NOW).facts_status).toBe('due')
  })
})

describe('price plan (spec §3.13)', () => {
  const co = (symbol: string, priority: 0 | 1 | 2, price_day: string | null, extra: Partial<PlanCompany> = {}): PlanCompany =>
    ({ symbol, priority, price_day, price_err_until: null, in_universe: true, ...extra })
  const input = (patch: Partial<PlanPricesInput> = {}): PlanPricesInput => ({
    day: DAY, open: true, now: NOW, budget: 300, held: ['MSFT'], passNear: ['NEAR', 'FRESH'], pricedToday: new Set(), withHistory: new Set(['QQQ']),
    companies: [
      co('AAPL', 0, addSessions(DAY, -1)), co('MSFT', 2, '2026-11-20'), co('NEAR', 1, addSessions(DAY, -3)), co('FRESH', 1, addSessions(DAY, -1)),
      co('OLD', 2, '2026-10-01'), co('NEVER', 2, null), co('SKIP', 2, null, { price_err_until: new Date(NOW + 86_400_000).toISOString() }),
      co('GONE', 0, null, { in_universe: false }),
    ],
    ...patch,
  })

  it('prices the 11 SPDR sector ETFs every day with the index ETFs, so sector comparisons come from the table', () => {
    const sectors = ['XLK', 'XLF', 'XLV', 'XLE', 'XLI', 'XLY', 'XLP', 'XLU', 'XLB', 'XLRE', 'XLC']
    expect(CORE_ETFS).toEqual(['QQQ', 'SPY', 'IWM', 'SMH', ...sectors])
    const p = planPrices(input())
    for (const s of sectors) expect(p.symbols.find(x => x.s === s)).toMatchObject({ tier: 0, hist: true })
  })

  it('tier 0 first within budget', () => {
    const p = planPrices(input())
    expect(p.symbols.map(x => `${x.s}:${x.tier}`)).toEqual([
      ...CORE_ETFS.map(s => `${s}:0`), 'MSFT:0', 'AAPL:0', 'NEAR:1', 'NEVER:2', 'OLD:2', 'FRESH:2',
    ])
    expect(p.due).toBe(CORE_ETFS.length + 6)
    const cut = planPrices(input({ budget: CORE_ETFS.length + 1 }))
    expect(cut.symbols.map(x => x.s)).toEqual([...CORE_ETFS, 'MSFT'])
    expect(cut.due).toBe(CORE_ETFS.length + 6)
    expect(p.symbols.find(x => x.s === 'QQQ')!.hist).toBe(false)
    expect(p.symbols.find(x => x.s === 'SPY')!.hist).toBe(true)
    expect(p.symbols.find(x => x.s === 'OLD')!.hist).toBe(false)
  })

  it('the add-on-drop index of the rule set is priced at tier 0 when it is not a core ETF', () => {
    const voo = structuredClone(LT_CRITERIA_V2)
    voo.review.addOnDrop.index = 'VOO'
    expect(dropIndexOf(voo)).toEqual(['VOO'])
    expect(dropIndexOf(LT_CRITERIA_V2)).toEqual([])
    voo.review.addOnDrop.mode = 'off'
    expect(dropIndexOf(voo)).toEqual([])
    const p = planPrices(input({ extra0: ['VOO'] }))
    expect(p.symbols.slice(0, CORE_ETFS.length + 1).map(x => `${x.s}:${x.tier}`)).toEqual([...CORE_ETFS.map(s => `${s}:0`), 'VOO:0'])
    expect(p.symbols.find(x => x.s === 'VOO')!.hist).toBe(true)
  })

  it('closed session → []', () => {
    expect(planPrices(input({ day: '2026-12-25', open: false }))).toEqual({ due: 0, symbols: [] })
  })

  it('skips no_contract symbols and what is priced today; IB symbols for share classes', () => {
    const p = planPrices(input({ pricedToday: new Set(['QQQ', 'AAPL']), companies: [co('BRK.B', 0, null), co('SKIP', 0, null, { price_err_until: new Date(NOW + 1000).toISOString() })] }))
    expect(p.symbols.map(x => x.s)).toEqual([...CORE_ETFS.filter(s => s !== 'QQQ'), 'MSFT', 'BRK.B'])
    expect(p.symbols.find(x => x.s === 'BRK.B')!.ib).toBe('BRK B')
  })

  it('prices rows: closes, newest bar, no_contract apart from other errors', () => {
    const p = pricesPlan([{ s: 'A', bars: [['2026-12-01', 1], ['2026-12-02', 2]] }, { s: 'B', bars: [], err: 'no_contract' }, { s: 'C', bars: [], err: '162' }])
    expect(p.closes).toHaveLength(2)
    expect(p.latest).toEqual({ A: { day: '2026-12-02', close: 2 } })
    expect(p.noContract).toEqual(['B'])
    expect(p.errors).toEqual([{ s: 'C', err: '162' }])
  })
})

describe('universe (spec §3.2)', () => {
  const row = (symbol: string, indexes: CompanyCore['indexes'], patch: Partial<CompanyCore> = {}): CompanyCore => ({
    symbol, cik: '1', name: symbol, sector: 'Information Technology', sub_industry: null, sector_src: 'gics', sic: null, indexes, in_universe: true,
    removed_at: null, priority: 2, ...patch,
  })

  it('a Wikipedia list that fails its sanity check keeps the previous members (fixture head of the S&P 400 page)', () => {
    const sp400 = parseConstituents(readFileSync(join(FIX, 'sp400_head.html'), 'utf8'), 'sp400')
    expect(sp400.ok).toBe(false)
    const sp500 = { index: 'sp500' as const, ok: true, rows: [{ s: 'AAPL', name: 'Apple Inc.', sector: 'Information Technology', subIndustry: 'Hardware', cik: '0000320193' }] }
    const prev = [row('AAPL', ['sp500']), row('MID', ['sp400']), row('LEFT', ['sp500']), row('OLDGONE', [], { in_universe: false, removed_at: '2026-08-01T00:00:00Z' }), row('RECENT', [], { in_universe: false, removed_at: '2026-11-01T00:00:00Z' })]
    const m = mergeUniverse(prev, [sp500, { index: 'sp400', ok: false, rows: sp400.rows }], [{ s: 'OPRA', cik: '1737450', name: 'Opera', index: 'extra' }, { s: 'MSFT', cik: null, name: null, index: 'held' }], ['MID'], NOW)
    expect(m.kept).toEqual(['sp400'])
    const by = Object.fromEntries(m.upserts.map(r => [r.symbol, r]))
    expect(by.MID).toMatchObject({ indexes: ['sp400'], in_universe: true, priority: 1 })
    expect(by.AAPL).toMatchObject({ cik: '0000320193', sub_industry: 'Hardware', priority: 2 })
    expect(by.OPRA).toMatchObject({ indexes: ['extra'], priority: 0, sector: null })
    expect(by.MSFT).toMatchObject({ indexes: ['held'], priority: 0 })
    expect(by.LEFT).toMatchObject({ in_universe: false, indexes: [], priority: 2 })
    expect(by.LEFT.removed_at).toBe(new Date(NOW).toISOString())
    expect(m.added).toEqual(['MSFT', 'OPRA'])
    expect(m.removed).toEqual(['LEFT'])
    expect(m.purge).toEqual(['OLDGONE'])
    expect(m.counts).toEqual({ sp500: 1, sp400: 1, sp600: 0, extra: 2 })
    // one key set for the whole upsert
    const keys = new Set(m.upserts.map(r => Object.keys(r).sort().join(',')))
    expect(keys.size).toBe(1)
  })

  it('owner data: held lots per company, prefs symbols, the owner, inputs and digest_last', () => {
    expect(heldFromTrades([
      { symbol: 'GOOG', entry_price: '100', quantity: '2' }, { symbol: 'GOOGL', entry_price: 110, quantity: 1 }, { symbol: 'bad sym', entry_price: 1, quantity: 1 },
    ])).toEqual([{ s: 'GOOGL', cost: 310, qty: 3 }])
    expect(prefSymbols({ top10: { symbols: ['NVDA', 'NVDA', 'x y'] }, ltExtras: ['OPRA'] })).toEqual({ top10: ['NVDA'], extras: ['OPRA'] })
    expect(prefSymbols(null)).toEqual({ top10: [], extras: [] })
    const id = '11111111-2222-3333-4444-555555555555'
    expect(ownerFrom(undefined, [{ user_id: id }])).toEqual({ ok: true, userId: id })
    expect(ownerFrom(undefined, [{ user_id: id }, { user_id: id.replace('1', '9') }])).toEqual({ ok: false, key: 'owner_ambiguous' })
    expect(ownerFrom(undefined, [])).toEqual({ ok: false, key: 'owner_ambiguous' })
    expect(ownerFrom(id, [])).toEqual({ ok: true, userId: id })
    const good = { asOf: DAY, urls: {} }
    expect(latestInputs([{ symbol: 'A', data: good }, { symbol: 'A', data: { asOf: 'old', urls: {} } }, { symbol: 'B', data: { bad: 1 } }])).toEqual({ A: good })
    const last = parseDigestLast({ day: DAY, passes: ['A', 'not a symbol'], status: { A: 'pass', B: 'near', C: 'weird' }, dropSteps: 1 })
    expect(last).toEqual({ day: DAY, passes: ['A'], status: { A: 'pass', B: 'near' }, dropSteps: 1 })
    expect(passNearOf(last)).toEqual(['A', 'B'])
    expect(parseDigestLast('x')).toBeNull()
  })
})

describe('digest run (spec §3.14, invest3 §7 item 13)', () => {
  const mk = (s: string, patch: Partial<LtMetrics> = {}): LtMetrics => ({
    v: 1, s, name: s, sector: 'Information Technology', sectorSrc: 'gics', fin: false, cur: 'USD', price: 100, day: DAY, cap: 5e10, rev: 1e10, ni: 2e9, eps: 2,
    ocf: 2.5e9, fcf: 2e9, gm: 0.6, om: 0.3, nm: 0.2, ocfm: 0.25, revY: 0.2, revQ: 0.2, epsY: 0.2, fcfY: 0.2, pe: 50, ps: 5, cashDebt: 2, debtCap: 0.02,
    curRatio: 2, quick: 1.5, ocfNi: 1.2, roe: 0.3, roa: 0.15, gmTrend: 0, liabChg: 0, buyback: null, profYears: 4, basis: 'ttm', end: '2026-09-30',
    filed: '2026-10-30', flags: [], ...patch,
  })

  it('screens with ltRules and the active criteria; drop steps and digest_last carried', () => {
    const metrics = ['AAA', 'BBB', 'CCC', 'DDD'].map((s, i) => mk(s, { pe: 20 + i * 10, price: 100 + i }))
    const closes = { '2026-11-02': 100, '2026-12-01': 77 }
    const r = digestRun({
      today: DAY, now: NOW, metrics, criteriaRows: [], inputs: {}, held: [{ s: 'AAA', cost: 50, qty: 1 }], last: { day: '2026-11-28', passes: [], status: {}, dropSteps: 1 },
      counts: { universe: 4, facts: 4 }, priceDay: DAY, metricsRanAt: null, indexCloses: closes, link: 'https://app.example/long-term',
    })
    expect(r.criteria.v).toBe(2)
    expect(r.rows).toHaveLength(4)
    expect(r.text.endsWith(DIGEST_FOOTER)).toBe(true)
    expect(r.text.length).toBeLessThan(4000)
    expect(r.text).toContain('נחצתה מדרגה')
    expect(r.store.dropSteps).toBe(2)
    expect(r.input.israelTime).toMatch(/^\d{2}:\d{2}$/)
    // no gain number is taught (minGainPct null), so no P/E-and-gain line even at P/E 50 with a 100% gain
    expect(r.input.trim).toEqual([])
    expect(r.store.status.AAA).toBe(r.rows.find(x => x.s === 'AAA')!.status)
    // a stored version-1 rule set: the new review rules are off
    const v1 = digestRun({ today: DAY, now: NOW, metrics, criteriaRows: [{ version: 1, config: LT_CRITERIA_V1 }], inputs: {}, held: [], last: null, counts: { universe: 4, facts: 4 }, priceDay: DAY, metricsRanAt: null, indexCloses: closes, link: 'x' })
    expect(v1.criteria.v).toBe(2)
    expect(v1.criteria.review.addOnDrop.mode).toBe('off')
    expect(v1.text).not.toContain('נחצתה מדרגה')
  })
})

describe('digest inputs per company (share classes)', () => {
  const m = (s: string): LtMetrics => ({
    v: 1, s, name: s, sector: 'Communication Services', sectorSrc: 'gics', fin: false, cur: 'USD', price: 100, day: DAY, cap: 2e12, rev: 3e11, ni: 1e11, eps: 5,
    ocf: 1.2e11, fcf: 8e10, gm: 0.58, om: 0.32, nm: 0.3, ocfm: 0.4, revY: 0.14, revQ: 0.15, epsY: 0.3, fcfY: 0.2, pe: 20, ps: 6.7, cashDebt: 3, debtCap: 0.01,
    curRatio: 2, quick: 1.8, ocfNi: 1.2, roe: 0.3, roa: 0.2, gmTrend: 0.01, liabChg: 0, buyback: 6e10, profYears: 4, basis: 'ttm', end: '2026-09-30',
    filed: '2026-10-30', flags: [],
  })
  it('inputs saved under GOOG reach GOOGL, as in the app (latestInputs keyed by companyKey)', () => {
    const data = { asOf: DAY, urls: {}, ltgPct: 20, ttmEpsAdj: 4, estimates: [{ label: 'FY1', periodEnd: '2027-12-31', avg: 6, low: 5, high: 7, analysts: 40, basis: 'adjusted' }], sectorMed: { asOf: DAY, ltgPct: 13, pegFwd: 1.9, peFwd: 22, nmPct: 3 } }
    const inputs = latestInputs([{ symbol: 'GOOG', data }, { symbol: 'GOOGL', data: { asOf: 'older', urls: {} } }])
    expect(Object.keys(inputs)).toEqual(['GOOGL'])
    const metrics = [m('GOOGL')]
    const r = digestRun({ today: DAY, now: NOW, metrics, criteriaRows: [], inputs, held: [{ s: 'GOOG', cost: 50, qty: 1 }], last: null, counts: { universe: 1, facts: 1 }, priceDay: DAY, metricsRanAt: null, indexCloses: {}, link: 'x' })
    const app = screenAll(metrics, LT_CRITERIA_V2, { GOOGL: data as never }, { today: DAY })
    expect(r.rows.map(x => [x.s, x.status, x.rules.map(y => `${y.id}:${y.st}`)])).toEqual(app.map(x => [x.s, x.status, x.rules.map(y => `${y.id}:${y.st}`)]))
    expect(r.rows[0].rules.find(x => x.id === 'peg')!.st).not.toBe('unknown')
  })

  it('a rule-set index without closes gives an unknown line in the digest', () => {
    const voo = structuredClone(LT_CRITERIA_V2)
    voo.review.addOnDrop.index = 'VOO'
    const r = digestRun({ today: DAY, now: NOW, metrics: [m('AAA')], criteriaRows: [{ version: 2, config: voo }], inputs: {}, held: [], last: null, counts: { universe: 1, facts: 1 }, priceDay: DAY, metricsRanAt: null, indexCloses: {}, link: 'x' })
    expect(r.text).toContain('VOO: אין שערי סגירה')
  })
})

describe('fixed sources (spec §2.5)', () => {
  it('only the templates, with tags from ltFacts.TAGS and a validated accession', () => {
    expect(factsUrl(320193)).toBe('https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json')
    expect(submissionsUrl('1067839')).toBe('https://data.sec.gov/submissions/CIK0001067839.json')
    expect(conceptUrl(320193, 'us-gaap', 'Revenues')).toBe('https://data.sec.gov/api/xbrl/companyconcept/CIK0000320193/us-gaap/Revenues.json')
    expect(() => conceptUrl(320193, 'us-gaap', 'Goodwill')).toThrow(SourceError)
    expect(nportUrl('0001752724-25-123456')).toBe('https://www.sec.gov/Archives/edgar/data/1067839/000175272425123456/primary_doc.xml')
    expect(() => nportUrl('../../x')).toThrow(SourceError)
    expect(() => factsUrl('abc')).toThrow(SourceError)
    for (const u of [...Object.values(WIKI_URLS), SEC_TICKERS_URL, factsUrl(1), submissionsUrl(1), conceptUrl(1, 'dei', 'EntityCommonStockSharesOutstanding')]) expect(isFixedUrl(u), u).toBe(true)
    for (const u of ['https://evil.example/x', 'http://data.sec.gov/submissions/CIK0000000001.json', 'https://data.sec.gov/api/xbrl/companyconcept/CIK0000000001/us-gaap/Goodwill.json',
      'https://en.wikipedia.org/wiki/Main_Page', 'https://data.sec.gov/submissions/CIK0000000001.json?x=1']) expect(isFixedUrl(u), u).toBe(false)
  })

  it('nothing is fetched without SEC_USER_AGENT; SEC calls are 150 ms apart; redirect error; size cap', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 200 }))
    await expect(makeFetcher({ userAgent: undefined, fetch: f as unknown as typeof fetch })(SEC_TICKERS_URL)).rejects.toMatchObject({ key: 'sec_user_agent_missing', status: 500 })
    expect(f).not.toHaveBeenCalled()
    await expect(makeFetcher({ userAgent: 'TradePilot test a@b.c', fetch: f as unknown as typeof fetch })('https://evil.example/x')).rejects.toMatchObject({ key: 'bad_url' })
    expect(f).not.toHaveBeenCalled()

    let clock = 1_000
    const sleeps: number[] = []
    const g = makeFetcher({ userAgent: 'TradePilot test a@b.c', fetch: f as unknown as typeof fetch, now: () => clock, sleep: async ms => { sleeps.push(ms); clock += ms } })
    await g(factsUrl(1))
    clock += 40
    await g(submissionsUrl(1))
    await g(WIKI_URLS.sp500)
    expect(sleeps).toEqual([SEC_GAP_MS - 40])

    // a wider gap for the filings job
    const sleeps2: number[] = []
    const g2 = makeFetcher({ userAgent: 'TradePilot test a@b.c', fetch: f as unknown as typeof fetch, now: () => clock, sleep: async ms => { sleeps2.push(ms); clock += ms }, secGapMs: 300 })
    await g2(submissionsUrl(1))
    await g2(submissionsUrl(2))
    expect(sleeps2).toEqual([300])
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect(init.redirect).toBe('error')
    expect((init.headers as Record<string, string>)['User-Agent']).toBe('TradePilot test a@b.c')

    const big = makeFetcher({ userAgent: 'TradePilot test a@b.c', fetch: (async () => new Response('x'.repeat(50), { status: 200 })) as unknown as typeof fetch })
    expect(await big(factsUrl(1), { maxChars: 10 })).toMatchObject({ status: 200, tooLarge: true, text: '' })
    const slow = makeFetcher({ userAgent: 'TradePilot test a@b.c', timeoutMs: 5, fetch: ((_u: string, i: RequestInit) => new Promise((_, rej) => i.signal!.addEventListener('abort', () => rej(new Error('aborted'))))) as unknown as typeof fetch })
    await expect(slow(factsUrl(1))).rejects.toMatchObject({ key: 'fetch_failed' })
  })
})

describe('store (spec §7: PostgREST 1,000-row cap)', () => {
  it('selectAll reads pages of 1,000 until a short page; errors never echo the key', async () => {
    const urls: string[] = []
    const f = vi.fn(async (url: string) => {
      urls.push(url)
      const offset = Number(/offset=(\d+)/.exec(url)![1])
      const n = offset < 2 * PAGE ? PAGE : 7
      return new Response(JSON.stringify(Array.from({ length: n }, (_, i) => ({ i: offset + i }))), { status: 200 })
    })
    const s = makeStore('https://p.supabase.co/', 'service-key-123', f as unknown as typeof fetch)
    const rows = await s.selectAll<{ i: number }>('lt_metrics?select=m&order=symbol')
    expect(rows).toHaveLength(2 * PAGE + 7)
    expect(urls[0]).toBe('https://p.supabase.co/rest/v1/lt_metrics?select=m&order=symbol&limit=1000&offset=0')
    expect(urls).toHaveLength(3)
    const bad = makeStore('https://p.supabase.co', 'service-key-123', (async () => new Response('denied for service-key-123', { status: 401 })) as unknown as typeof fetch)
    await expect(bad.select('lt_jobs')).rejects.toThrow(/DB 401 on lt_jobs: denied for <key>/)
  })
})

import {pricePins} from './jobs.ts'
it('includes explicitly pinned symbols once and respects exclusions',()=>{
 expect(pricePins({ltPins:{include:['AA','AA','AYI','X','!'],exclude:['X']}})).toEqual(['AA','AYI'])
 expect(pricePins({})).toEqual([])
})
