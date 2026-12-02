import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { matchHoldings, newestNport, normName, parseNport, QQQ_CIK, repriceWeights } from './ltNport'
import { parseSecTickers } from './ltWiki'

const read = (name: string) => readFileSync(new URL(`./__fixtures__/lt/${name}`, import.meta.url), 'utf8')
const nport = () => parseNport(read('qqq_nport.xml'))
const tickers = () => parseSecTickers(JSON.parse(read('tickers_exchange.json')))

describe('ltNport', () => {
  it('parses holdings', () => {
    const p = nport()
    expect(p.asOf).toBe('2026-06-30')
    expect(p.fund).toBe('Invesco QQQ Trust, Series 1')
    expect(p.holdings).toHaveLength(17)
    expect(p.holdings.find(h => h.name === 'NVIDIA Corp.')).toEqual({
      name: 'NVIDIA Corp.', title: 'NVIDIA Corp.', cusip: expect.any(String), balance: 186_075_994, units: 'NS',
      valUSD: 37_231_945_639.46, pctVal: 7.596756593966, assetCat: 'EC',
    })
    const future = p.holdings.find(h => h.assetCat === 'DE')!
    expect(future.name).toBe('CME E-Mini NASDAQ 100 Index Future')   // <name>N/A</name> falls back to the title
    expect(future.cusip).toBeNull()
    expect(p.holdings.find(h => h.name === 'Kraft Heinz Co. (The)')).toBeDefined()
    expect(parseNport('<x/>')).toEqual({ asOf: null, fund: null, holdings: [] })
  })

  it('matches "NVIDIA Corp"', () => {
    expect(normName('NVIDIA Corp.')).toBe('nvidia')
    expect(normName('NVIDIA CORP')).toBe('nvidia')
    expect(normName('COSTCO WHOLESALE CORP /NEW')).toBe('costco wholesale')
    expect(normName('Kraft Heinz Co. (The)')).toBe(normName('Kraft Heinz Co'))
    expect(normName('Amazon.com, Inc.')).toBe(normName('AMAZON COM INC'))
    expect(normName('ASML Holding N.V.')).toBe('asml holding')
    const { matched, unmatched } = matchHoldings(nport().holdings, tickers())
    const by = Object.fromEntries(matched.map(m => [m.s, m]))
    expect(by.NVDA).toMatchObject({ cik: '0001045810', names: ['NVIDIA Corp.'] })
    expect(Object.keys(by).sort()).toEqual(['AAPL', 'AMZN', 'AVGO', 'COST', 'GOOGL', 'HON', 'HONA', 'KHC', 'META', 'MSFT', 'NVDA', 'TSLA'])
    expect(matched[0].s).toBe('NVDA')                         // largest value first
    // Not in the (trimmed) SEC file: listed, never guessed. Cash vehicles and futures are not equity holdings.
    expect(unmatched.sort()).toEqual(['ASML Holding N.V.', 'PDD Holdings Inc.'])
  })

  it('merges Alphabet classes', () => {
    const { matched } = matchHoldings(nport().holdings, tickers())
    const goog = matched.filter(m => m.cik === '0001652044')
    expect(goog).toHaveLength(1)
    expect(goog[0].s).toBe('GOOGL')
    expect(goog[0].names).toEqual(['Alphabet Inc.', 'Alphabet Inc.'])
    expect(goog[0].balance).toBe(44_781_268 + 41_951_676)
    expect(goog[0].pctVal).toBeCloseTo(3.265329098061 + 3.024421445876, 9)
    // Two companies with one normalised name are ambiguous, so neither is matched.
    const dup = [...tickers(), { cik: '0000000099', name: 'NVIDIA Corp', s: 'NVDX', exchange: null }]
    expect(matchHoldings(nport().holdings, dup).unmatched).toContain('NVIDIA Corp.')
  })

  it('reprices weights', () => {
    const { matched } = matchHoldings(nport().holdings, tickers())
    const top = matched.slice(0, 3)                           // NVDA, AAPL, GOOGL
    const w = repriceWeights(top, { NVDA: 100, AAPL: 300 })
    const nv = 186_075_994 * 100, ap = 112_932_408 * 300, go = top[2].valUSD!
    expect(w.map(x => x.s)).toEqual(['AAPL', 'GOOGL', 'NVDA'])
    expect(w.find(x => x.s === 'NVDA')).toEqual({ s: 'NVDA', valUSD: nv, pct: (nv / (nv + ap + go)) * 100, repriced: true })
    expect(w.find(x => x.s === 'GOOGL')?.repriced).toBe(false)
    expect(w.reduce((t, x) => t + x.pct, 0)).toBeCloseTo(100, 9)
    expect(repriceWeights([], {})).toEqual([])
  })

  it('finds the newest NPORT-P filing', () => {
    expect(QQQ_CIK).toBe('0001067839')
    expect(newestNport(JSON.parse(read('qqq_sub.json')))).toEqual({ accn: '0001067839-26-000030', filed: '2026-08-28', reportDate: '2026-06-30' })
    expect(newestNport({ filings: { recent: { form: ['NPORT-P'], accessionNumber: ['../../x'], filingDate: ['2026-01-01'], reportDate: [''] } } })).toBeNull()
    expect(newestNport(null)).toBeNull()
  })
})
