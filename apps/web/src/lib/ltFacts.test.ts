import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { conceptTags, factsFromConcepts, TAGS, toSeries, type CompanyFacts, type RawFact } from './ltFacts'

const fixture = (name: string): CompanyFacts =>
  JSON.parse(readFileSync(new URL(`./__fixtures__/lt/${name}_facts.json`, import.meta.url), 'utf8'))
const TODAY = '2026-12-01'
const aapl = () => toSeries(fixture('aapl'), TODAY)!
const jpm = () => toSeries(fixture('jpm'), TODAY)!
const opra = () => toSeries(fixture('opra'), TODAY)!

const fact = (start: string | undefined, end: string, val: number, filed: string, form = '10-K', accn = '0000000001-26-000001'): RawFact =>
  ({ ...(start ? { start } : {}), end, val, filed, form, accn })
/** A small us-gaap company: FY2025 plus a 6-month YTD and its prior-year twin. */
function synthetic(extra: Record<string, Record<string, RawFact[]>> = {}, dei?: RawFact[]): CompanyFacts {
  const usd = (rows: RawFact[]) => ({ units: { USD: rows } })
  const facts: CompanyFacts['facts'] = {
    'us-gaap': {
      Revenues: usd([
        fact('2025-01-01', '2025-12-31', 1000, '2026-02-10'), fact('2024-01-01', '2024-12-31', 900, '2026-02-10'),
        fact('2026-01-01', '2026-06-30', 600, '2026-08-01', '10-Q'), fact('2025-01-01', '2025-06-30', 450, '2026-08-01', '10-Q'),
      ]),
      NetIncomeLoss: usd([fact('2025-01-01', '2025-12-31', 100, '2026-02-10')]),
      Assets: usd([fact(undefined, '2026-06-30', 5000, '2026-08-01', '10-Q')]),
      ...Object.fromEntries(Object.entries(extra).map(([tag, units]) => [tag, { units }])),
    },
  }
  if (dei) facts.dei = { EntityCommonStockSharesOutstanding: { units: { shares: dei } } }
  return { cik: 1234, entityName: 'Example', facts }
}

describe('ltFacts.toSeries', () => {
  it('AAPL tag drift', () => {
    const s = aapl()
    expect(s.taxonomy).toBe('us-gaap')
    expect(s.cik).toBe('0000320193')
    // The fixture keeps stale Revenues / SalesRevenueNet facts (≤2018); the chain merges by period, so FY0 comes from
    // RevenueFromContractWithCustomerExcludingAssessedTax in the newest 10-K and the old tags never reach FY0…FY−3.
    // FY_YEARS = 6 since the life-cycle phase 1b; this fixture reaches back five fiscal years.
    expect(s.fy.map(y => y.end)).toEqual(['2026-09-26', '2025-09-27', '2024-09-28', '2023-09-30', '2022-09-24'])
    expect(s.fy[0].rev).toBe(478_834_000_000)
    expect(s.src.rev).toEqual({ end: '2026-09-26', filed: '2026-11-03', form: '10-K', accn: expect.stringMatching(/^0000320193-26-/) })
    expect(s.flags).toEqual([])
  })

  it('TTM = FY + YTD − prior YTD', () => {
    const s = jpm()
    expect(s.ttm?.basis).toBe('ttm')
    expect(s.ttm?.end).toBe('2026-09-30')
    // FY2025 182,447M + 9M 2026 − 9M 2025
    expect(s.ttm?.rev).toBe(203_153_000_000)
    expect(s.ttmPrev?.rev).toBe(179_417_000_000)
    const syn = toSeries(synthetic(), TODAY)!
    expect(syn.ttm).toMatchObject({ rev: 1000 + 600 - 450, basis: 'ttm', end: '2026-06-30' })
    expect(syn.ttm?.ni).toBeNull()          // no YTD net income → null, never FY alone
    // AAPL's newest period is the fiscal year itself: TTM is FY0.
    expect(aapl().ttm).toMatchObject({ basis: 'fy', end: '2026-09-26', rev: 478_834_000_000 })
  })

  it('Q4 = FY − 9M (114,477M)', () => {
    const q = aapl().q!
    expect(q.cur).toMatchObject({ end: '2026-09-26', derived: true, rev: 114_477_000_000, eps: 2.1 })
    expect(q.yearAgo?.rev).toBe(102_466_000_000)
    const j = jpm().q!
    expect(j.cur).toMatchObject({ end: '2026-09-30', derived: false })
    expect(j.yearAgo?.rev).not.toBeNull()
  })

  it('JPM bank revenue and debt', () => {
    const s = jpm()
    expect(s.ttm?.rev).toBeGreaterThan(0)            // RevenuesNetOfInterestExpense
    expect(s.ttm?.gp).toBeNull()                      // banks: no gross profit, never invented
    expect(s.fy[0].gp).toBeNull()
    expect(s.bal?.end).toBe('2026-09-30')
    expect(s.bal?.cash).toBe(326_271_000_000)          // CashAndDueFromBanks + InterestBearingDepositsInBanks
    expect(s.bal?.debt).toBe(531_499_000_000)          // LongTermDebtAndCapitalLease… + ShortTermBorrowings
    expect(s.bal?.assetsCur).toBeNull()
    expect(s.flags).not.toContain('debt_unknown')
  })

  it('stale balance tags ignored', () => {
    const raw = fixture('jpm')
    const lt = raw.facts!['us-gaap'].LongTermDebt.units!.USD
    expect(lt.every(f => (f.end ?? '') < '2015-01-01')).toBe(true)   // JPM stopped tagging LongTermDebt in 2014
    const s = jpm()
    expect(s.src.debtLt?.end).toBe('2026-09-30')
    expect(s.balPrev).toMatchObject({ end: '2025-09-30', assets: expect.any(Number), liab: expect.any(Number) })
    expect(Object.keys(s.balPrev!).sort()).toEqual(['assets', 'debt', 'end', 'equity', 'liab'])
  })

  it('OPRA annual_only', () => {
    const s = opra()
    expect(s.taxonomy).toBe('ifrs-full')
    expect(s.flags).toEqual(['annual_only', 'debt_unknown', 'foreign_filer'])
    expect(s.ttm).toMatchObject({ basis: 'fy', end: '2025-12-31', rev: 614_825_000, ni: 108_282_000, eps: 1.19 })
    expect(s.q).toBeNull()
    expect(s.ttm?.gp).toBeNull()
    expect(s.bal?.debt).toBeNull()
    expect(s.shares).toEqual({ val: 89_648_056, end: '2025-12-31', src: 'dei' })
  })

  it('restatement wins', () => {
    const s = toSeries(synthetic({ SalesRevenueNet: { USD: [fact('2025-01-01', '2025-12-31', 1100, '2026-03-15', '10-K/A', '0000000001-26-000009')] } }), TODAY)!
    expect(s.fy[0].rev).toBe(1100)                    // later filing beats an earlier tag in the chain
    const tie = toSeries(synthetic({ SalesRevenueNet: { USD: [fact('2025-01-01', '2025-12-31', 1200, '2026-02-10')] } }), TODAY)!
    expect(tie.fy[0].rev).toBe(1000)                  // same filing date: tag order decides
    const future = toSeries(synthetic({ SalesRevenueNet: { USD: [fact('2025-01-01', '2025-12-31', 1300, '2027-01-02')] } }), TODAY)!
    expect(future.fy[0].rev).toBe(1000)               // filed after today: ignored
  })

  it('mixed currency dropped', () => {
    const s = toSeries(synthetic({ OperatingIncomeLoss: { EUR: [fact('2025-01-01', '2025-12-31', 80, '2026-02-10')] } }), TODAY)!
    expect(s.currency).toBe('USD')
    expect(s.fy[0].op).toBeNull()
    expect(s.flags).toContain('mixed_currency')
    expect(s.flags).not.toContain('non_usd')
  })

  it('multi-class shares summed', () => {
    const accn = '0000000001-26-000005'
    const s = toSeries(synthetic({}, [
      { end: '2026-07-20', val: 5_800_000_000, accn, form: '10-Q', filed: '2026-08-01' },
      { end: '2026-07-20', val: 860_000_000, accn, form: '10-Q', filed: '2026-08-01' },
      { end: '2026-07-20', val: 5_400_000_000, accn, form: '10-Q', filed: '2026-08-01' },
      { end: '2026-04-20', val: 12_000_000_000, accn: '0000000001-26-000002', form: '10-Q', filed: '2026-05-01' },
    ]), TODAY)!
    expect(s.shares).toEqual({ val: 12_060_000_000, end: '2026-07-20', src: 'dei' })
    expect(aapl().shares).toEqual({ val: 14_532_182_000, end: '2026-10-23', src: 'dei' })
  })

  it('balance sheet and missing data', () => {
    const s = aapl()
    expect(s.bal).toMatchObject({ end: '2026-09-26', cash: 36_305_000_000, sti: 20_417_000_000, assets: 404_548_000_000 })
    expect(s.bal?.debt).toBeGreaterThan(0)
    const syn = toSeries(synthetic(), TODAY)!
    expect(syn.flags).toContain('debt_unknown')
    expect(syn.flags).toContain('shares_unknown')
    expect(syn.bal?.debt).toBeNull()
    expect(toSeries({ facts: {} }, TODAY)).toBeNull()
    expect(toSeries(null, TODAY)).toBeNull()
  })

  it('companyconcept files rebuild the same series', () => {
    const raw = fixture('aapl')
    const concepts = conceptTags().flatMap(({ taxonomy, tag }) => {
      const c = raw.facts?.[taxonomy]?.[tag]
      return c ? [{ cik: 320193, taxonomy, tag, entityName: 'Apple Inc.', units: c.units }] : []
    })
    expect(concepts.length).toBeGreaterThan(10)
    const rebuilt = factsFromConcepts(320193, [...concepts, { taxonomy: 'us-gaap', tag: 'NotInTags', units: {} }])
    expect(Object.keys(rebuilt.facts!['us-gaap'])).not.toContain('NotInTags')
    expect(toSeries(rebuilt, TODAY)).toEqual(aapl())
    expect(conceptTags().every(t => Object.values(TAGS).flat().includes(`${t.taxonomy}:${t.tag}` as never))).toBe(true)
  })
})

describe('ltFacts capex chain', () => {
  const row = (val: number, filed: string, accn: string, start = '2025-01-01') => ({ start, end: '2025-12-31', val, filed, form: '10-K', accn })
  const raw = (cx: Record<string, unknown>) => ({ cik: 1, entityName: 'T', facts: { 'us-gaap': {
    Revenues: { units: { USD: [row(1000, '2026-02-01', '0000000001-26-000001')] } },
    NetCashProvidedByUsedInOperatingActivities: { units: { USD: [row(300, '2026-02-01', '0000000001-26-000001')] } },
    ...cx,
  } } })
  it('reads PaymentsToAcquireProductiveAssets when a filer reports CapEx only there (NVDA)', () => {
    const s = toSeries(raw({ PaymentsToAcquireProductiveAssets: { units: { USD: [row(40, '2026-02-01', '0000000001-26-000001')] } } }), TODAY)!
    expect(s.fy[0].capex).toBe(40)
  })
  it('PaymentsToAcquirePropertyPlantAndEquipment still wins when both are filed together', () => {
    const s = toSeries(raw({
      PaymentsToAcquirePropertyPlantAndEquipment: { units: { USD: [row(30, '2026-02-01', '0000000001-26-000001')] } },
      PaymentsToAcquireProductiveAssets: { units: { USD: [row(40, '2026-02-01', '0000000001-26-000001')] } },
    }), TODAY)!
    expect(s.fy[0].capex).toBe(30)
  })
})

describe('ltFacts dividend chain: PaymentsOfOrdinaryDividends as a fallback (spec §א v3; GOOGL from its Q2 2026 10-Q)', () => {
  // GOOGL's own numbers, checked against SEC companyfacts on 14.12.2026: PaymentsOfDividends through Q1 2026, then
  // PaymentsOfOrdinaryDividends for H1 and 9M 2026 (the same cash line: both tags carry H1/9M 2025 at 4,977M / 7,513M).
  const q = (start: string, end: string, val: number, filed: string) => fact(start, end, val, filed, '10-Q', '0001652044-26-000001')
  const facts = (withOrdinary: boolean): CompanyFacts => {
    const usd = (rows: RawFact[]) => ({ units: { USD: rows } })
    const ni = [fact('2025-01-01', '2025-12-31', 132170, '2026-02-04'), q('2025-01-01', '2025-09-30', 97000, '2025-10-29'), q('2026-01-01', '2026-09-30', 201239, '2026-10-29')]
    const rev = [fact('2025-01-01', '2025-12-31', 400000, '2026-02-04'), q('2025-01-01', '2025-09-30', 290000, '2025-10-29'), q('2026-01-01', '2026-09-30', 330000, '2026-10-29')]
    return { cik: 1652044, entityName: 'G', facts: { 'us-gaap': {
      Revenues: usd(rev), NetIncomeLoss: usd(ni),
      PaymentsOfDividends: usd([fact('2025-01-01', '2025-12-31', 10049, '2026-02-04'), q('2025-01-01', '2025-09-30', 7513, '2025-10-29'), q('2026-01-01', '2026-03-31', 2542, '2026-04-30')]),
      ...(withOrdinary ? { PaymentsOfOrdinaryDividends: usd([q('2025-01-01', '2025-09-30', 7513, '2026-10-29'), q('2026-01-01', '2026-09-30', 8167, '2026-10-29')]) } : {}),
    } } }
  }
  it('without the fallback the TTM dividend is null; with it TTM = FY2025 − 9M 2025 + 9M 2026', () => {
    expect(toSeries(facts(false), TODAY)!.ttm!.div).toBeNull()
    const s = toSeries(facts(true), TODAY)!
    expect(s.ttm!.basis).toBe('ttm')
    expect(s.ttm!.div).toBe(10049 - 7513 + 8167)
    expect(s.fy[0].div).toBe(10049)
  })
  it('DividendsCommonStockCash (declared, not paid) is not read', () => {
    expect(TAGS.div).toContain('us-gaap:PaymentsOfOrdinaryDividends')
    expect(TAGS.div).not.toContain('us-gaap:DividendsCommonStockCash')
  })
})

describe('ltFacts fy[i].equity (spec v4): the StockholdersEquity instant at each fiscal year end, ±10 days', () => {
  const eq = (end: string, val: number, filed = '2026-02-10') => fact(undefined, end, val, filed)
  it('FY0 and FY−1 year-end equity; an instant 20 days off is not taken', () => {
    const s = toSeries(synthetic({ StockholdersEquity: { USD: [eq('2025-12-31', 500), eq('2024-12-25', 400), eq('2026-06-30', 550, '2026-08-01')] } }), TODAY)!
    expect(s.fy.map(y => y.end)).toEqual(['2025-12-31', '2024-12-31'])
    expect(s.fy[0].equity).toBe(500)
    expect(s.fy[1].equity).toBe(400) // 6 days before the year end
    const far = toSeries(synthetic({ StockholdersEquity: { USD: [eq('2025-12-31', 500), eq('2024-12-11', 400)] } }), TODAY)!
    expect(far.fy[1].equity).toBeNull()
  })
  it('the instant nearest the year end wins', () => {
    const s = toSeries(synthetic({ StockholdersEquity: { USD: [eq('2025-12-31', 500), eq('2026-01-08', 510)] } }), TODAY)!
    expect(s.fy[0].equity).toBe(500)
  })
  it('qa: two instants inside the ±10-day window, the farther one listed first → the nearer one wins', () => {
    const s = toSeries(synthetic({ StockholdersEquity: { USD: [eq('2025-12-31', 500), eq('2024-12-23', 390), eq('2024-12-29', 410)] } }), TODAY)!
    expect(s.fy[1].equity).toBe(410)
    const r = toSeries(synthetic({ StockholdersEquity: { USD: [eq('2025-12-31', 500), eq('2025-01-08', 420), eq('2025-01-02', 405)] } }), TODAY)!
    expect(r.fy[1].equity).toBe(405)
  })
  it('qa: an equity fact with a start (a duration, not an instant) is not read as year-end equity', () => {
    const s = toSeries(synthetic({ StockholdersEquity: { USD: [fact('2025-01-01', '2025-12-31', 999, '2026-02-10'), eq('2024-12-31', 400)] } }), TODAY)!
    expect(s.fy[0].equity).toBeNull()
    expect(s.fy[1].equity).toBe(400)
  })
  it('AAPL and JPM fixtures (refreshed with every tag ltFacts reads): dividends and year-end equity', () => {
    const a = aapl(), j = jpm()
    expect(a.fy[0].div).toBe(15_721_000_000)
    expect(a.ttm!.div).toBeGreaterThan(0)
    expect(a.fy[0].equity).toBeGreaterThan(0)
    expect(j.ttm!.div).toBeGreaterThan(0)
    expect(j.fy[1].equity).toBeGreaterThan(0)
  })
})
