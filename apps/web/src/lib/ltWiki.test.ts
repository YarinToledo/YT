import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { checkConstituents, decodeEntities, GICS_SECTORS, mapCiks, parseConstituents, parseSecTickers, sicToSector, type WikiRow } from './ltWiki'

const read = (name: string) => readFileSync(new URL(`./__fixtures__/lt/${name}`, import.meta.url), 'utf8')
const rowsOf = (n: number, sectors: number = GICS_SECTORS.length): WikiRow[] =>
  Array.from({ length: n }, (_, i) => ({ s: `T${i}`, name: `Co ${i}`, sector: GICS_SECTORS[i % sectors], subIndustry: null, cik: null }))

describe('ltWiki', () => {
  it('parses Symbol/GICS/CIK', () => {
    const p = parseConstituents(read('sp500_head.html'), 'sp500')
    expect(p.rows).toHaveLength(30)
    expect(p.rows[0]).toEqual({ s: 'MMM', name: '3M', sector: 'Industrials', subIndustry: 'Industrial Conglomerates', cik: '0000066740' })
    expect(p.rows.every(r => /^\d{10}$/.test(r.cik ?? ''))).toBe(true)
    expect(p.rows.every(r => (GICS_SECTORS as readonly string[]).includes(r.sector))).toBe(true)
    // The fixture is only the head of the table, so the sanity check rejects it.
    expect(p.ok).toBe(false)
    expect(p.reason).toMatch(/^rows 30 outside 495–510/)
    const sp600 = parseConstituents(read('sp600_head.html'), 'sp600')
    expect(sp600.rows[0]).toMatchObject({ s: 'AAMI', sector: 'Financials', cik: '0001748824' })
  })

  it('S&P 400 without CIK', () => {
    const p = parseConstituents(read('sp400_head.html'), 'sp400')
    expect(p.rows.length).toBe(12)
    expect(p.rows[0]).toEqual({ s: 'AA', name: 'Alcoa', sector: 'Materials', subIndustry: 'Aluminum', cik: null })
    const tickers = parseSecTickers(JSON.parse(read('tickers_exchange.json')))
    const mapped = mapCiks([...p.rows.slice(0, 2), { s: 'BRK.B', name: 'Berkshire', sector: 'Financials', subIndustry: null, cik: null }], tickers)
    expect(mapped.rows[2].cik).toBe('0001067983')          // BRK.B ↔ BRK-B
    expect(mapped.unmapped).toEqual(['AA', 'AAL'])          // not in the trimmed ticker file
  })

  it('sanity rejects 120 rows', () => {
    expect(checkConstituents('sp500', rowsOf(120))).toBe('rows 120 outside 495–510')
    expect(checkConstituents('sp500', rowsOf(503))).toBeNull()
    expect(checkConstituents('sp400', rowsOf(400))).toBeNull()
    expect(checkConstituents('sp600', rowsOf(603))).toBeNull()
    expect(checkConstituents('sp500', rowsOf(503, 9))).toBe('sectors 9 < 10')
    // A full-size table built from the real header and one real row repeated passes; a vandalised one does not.
    const html = read('sp500_head.html')
    const start = html.indexOf('<tr id="mwLw">')
    const row = html.slice(start, html.indexOf('<tr', start + 5))
    const table = (n: number) => html.slice(0, start) +
      Array.from({ length: n }, (_, i) => row.replace(/>MMM</, `>S${i}<`).replace('>Industrials<', `>${GICS_SECTORS[i % 11]}<`)).join('') +
      '</tbody></table>'
    expect(parseConstituents(table(503), 'sp500')).toMatchObject({ ok: true, reason: null, sectors: 11 })
    expect(parseConstituents(table(120), 'sp500')).toMatchObject({ ok: false })
    expect(parseConstituents('<table class="wikitable"><tr><th>Year</th></tr></table>', 'sp500').reason).toBe('no table with Symbol and GICS Sector')
  })

  it('SEC tickers, entities and SIC sectors', () => {
    const t = parseSecTickers(JSON.parse(read('tickers_exchange.json')))
    expect(t[0]).toEqual({ cik: '0000320193', name: 'Apple Inc.', s: 'AAPL', exchange: 'Nasdaq' })
    expect(t.find(r => r.s === 'BRK.B')?.cik).toBe('0001067983')
    expect(parseSecTickers({ fields: ['x'], data: [] })).toEqual([])
    expect(decodeEntities('Asset Management &amp; Custody&#160;Banks &#x27;x&#39;')).toBe("Asset Management & Custody Banks 'x'")
    expect(sicToSector(7372)).toBe('Information Technology')
    expect(sicToSector(6022)).toBe('Financials')
    expect(sicToSector(6798)).toBe('Real Estate')
    expect(sicToSector(null)).toBeNull()
  })
})
