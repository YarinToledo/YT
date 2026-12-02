// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** S&P 500/400/600 constituents from the Wikipedia list pages, and the SEC ticker file (final spec v1 §3.2).
 * Pure (synced to Deno): the caller fetches the fixed URLs of spec §2.5 and passes the text in.
 * A page that fails the sanity check is rejected as a whole, so the caller keeps the previous members. */
import { isSymbol, secToApp, wikiToApp } from './shareClass.ts'

export type SpIndex = 'sp500' | 'sp400' | 'sp600'

/** Row counts outside these ranges mean the page changed or was vandalised (spec §3.2). */
export const WIKI_SANITY: Readonly<Record<SpIndex, readonly [number, number]>> = Object.freeze({
  sp500: [495, 510], sp400: [390, 410], sp600: [590, 615],
})
export const WIKI_MIN_SECTORS = 10

/** The 11 GICS sectors as the Wikipedia tables spell them. */
export const GICS_SECTORS = Object.freeze([
  'Communication Services', 'Consumer Discretionary', 'Consumer Staples', 'Energy', 'Financials', 'Health Care',
  'Industrials', 'Information Technology', 'Materials', 'Real Estate', 'Utilities',
] as const)

export interface WikiRow { s: string; name: string; sector: string; subIndustry: string | null; cik: string | null }
export interface WikiParse { index: SpIndex; ok: boolean; reason: string | null; rows: WikiRow[]; sectors: number }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—' }
/** Decode the few HTML entities the pages use, plus numeric ones. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

const cellText = (html: string) =>
  decodeEntities(html.replace(/<sup\b[\s\S]*?<\/sup>/gi, '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()

/** Top-level `<table class="…wikitable…">` bodies, nested tables included in their parent. */
function wikitables(html: string): string[] {
  const out: string[] = []
  const re = /<table\b[^>]*class="[^"]*\bwikitable\b[^"]*"[^>]*>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    let depth = 1
    const tag = /<\/?table\b[^>]*>/gi
    tag.lastIndex = m.index + m[0].length
    let t: RegExpExecArray | null
    let end = html.length
    while ((t = tag.exec(html))) {
      depth += t[0][1] === '/' ? -1 : 1
      if (depth === 0) { end = t.index; break }
    }
    out.push(html.slice(m.index + m[0].length, end))
    re.lastIndex = end
  }
  return out
}

function rowsOf(table: string): { th: boolean; cells: string[] }[] {
  return table.split(/<tr\b[^>]*>/i).slice(1).map(tr => {
    const cells: string[] = []
    let th = false
    const re = /<(td|th)\b[^>]*>([\s\S]*?)(?=<\/?(?:td|th)\b|<\/tr>|$)/gi
    let c: RegExpExecArray | null
    while ((c = re.exec(tr))) { if (c[1].toLowerCase() === 'th') th = true; cells.push(cellText(c[2])) }
    return { th, cells }
  })
}

const col = (head: string[], ...names: string[]) => head.findIndex(h => names.includes(h.toLowerCase()))

/** Sanity check of one index list: row count in range and at least WIKI_MIN_SECTORS sectors. */
export function checkConstituents(index: SpIndex, rows: WikiRow[]): string | null {
  const [lo, hi] = WIKI_SANITY[index]
  if (rows.length < lo || rows.length > hi) return `rows ${rows.length} outside ${lo}–${hi}`
  const sectors = new Set(rows.map(r => r.sector)).size
  if (sectors < WIKI_MIN_SECTORS) return `sectors ${sectors} < ${WIKI_MIN_SECTORS}`
  return null
}

/** The first wikitable with Symbol and GICS Sector headers → rows; CIK when the table has the column (S&P 400 has
 * none: the caller maps it from the SEC ticker file). */
export function parseConstituents(html: string, index: SpIndex): WikiParse {
  for (const table of wikitables(html)) {
    const rows = rowsOf(table)
    const headAt = rows.findIndex(r => r.th)
    if (headAt < 0) continue
    const head = rows[headAt].cells
    const iSym = col(head, 'symbol', 'ticker', 'ticker symbol')
    const iSector = col(head, 'gics sector')
    if (iSym < 0 || iSector < 0) continue
    const iName = col(head, 'security', 'company')
    const iSub = col(head, 'gics sub-industry')
    const iCik = col(head, 'cik')
    const out: WikiRow[] = []
    const seen = new Set<string>()
    for (const r of rows.slice(headAt + 1)) {
      if (r.th || r.cells.length < head.length - 1) continue
      const s = wikiToApp(r.cells[iSym] ?? '')
      const sector = r.cells[iSector] ?? ''
      if (!isSymbol(s) || !sector || seen.has(s)) continue
      seen.add(s)
      const cikText = iCik >= 0 ? (r.cells[iCik] ?? '').replace(/\D/g, '') : ''
      out.push({
        s, name: iName >= 0 ? r.cells[iName] ?? s : s, sector, subIndustry: iSub >= 0 ? r.cells[iSub] || null : null,
        cik: cikText && cikText.length <= 10 && Number(cikText) > 0 ? cikText.padStart(10, '0') : null,
      })
    }
    const reason = checkConstituents(index, out)
    return { index, ok: reason === null, reason, rows: out, sectors: new Set(out.map(r => r.sector)).size }
  }
  return { index, ok: false, reason: 'no table with Symbol and GICS Sector', rows: [], sectors: 0 }
}

export interface SecTicker { cik: string; name: string; s: string; exchange: string | null }

/** www.sec.gov/files/company_tickers_exchange.json → rows in file order (SEC lists a company's common class first). */
export function parseSecTickers(raw: unknown): SecTicker[] {
  const o = raw as { fields?: unknown; data?: unknown } | null
  if (!o || !Array.isArray(o.fields) || !Array.isArray(o.data)) return []
  const f = o.fields as unknown[]
  const iCik = f.indexOf('cik'), iName = f.indexOf('name'), iTicker = f.indexOf('ticker'), iEx = f.indexOf('exchange')
  if (iCik < 0 || iName < 0 || iTicker < 0) return []
  const out: SecTicker[] = []
  for (const row of o.data as unknown[]) {
    if (!Array.isArray(row)) continue
    const cik = row[iCik], name = row[iName], ticker = row[iTicker], ex = iEx >= 0 ? row[iEx] : null
    if (!Number.isInteger(cik) || (cik as number) <= 0 || typeof name !== 'string' || typeof ticker !== 'string') continue
    const s = secToApp(ticker)
    if (!isSymbol(s)) continue
    out.push({ cik: String(cik).padStart(10, '0'), name, s, exchange: typeof ex === 'string' ? ex : null })
  }
  return out
}

/** Fill missing CIKs from the SEC ticker file (BRK.B ↔ BRK-B); rows still without one are listed as unmapped. */
export function mapCiks(rows: WikiRow[], tickers: SecTicker[]): { rows: WikiRow[]; unmapped: string[] } {
  const bySymbol = new Map<string, string>()
  for (const t of tickers) if (!bySymbol.has(t.s)) bySymbol.set(t.s, t.cik)
  const unmapped: string[] = []
  const out = rows.map(r => {
    if (r.cik) return r
    const cik = bySymbol.get(r.s) ?? null
    if (!cik) unmapped.push(r.s)
    return { ...r, cik }
  })
  return { rows: out, unmapped }
}

/** SEC SIC code → GICS sector, for names outside the S&P lists (A: SEC Division ranges, coarse; the user can override). */
export function sicToSector(sic: number | null | undefined): string | null {
  if (typeof sic !== 'number' || !Number.isInteger(sic) || sic <= 0) return null
  const r: [number, number, string][] = [
    [100, 999, 'Consumer Staples'], [1000, 1299, 'Materials'], [1300, 1399, 'Energy'], [1400, 1499, 'Materials'],
    [1500, 1799, 'Industrials'], [2000, 2199, 'Consumer Staples'], [2200, 2399, 'Consumer Discretionary'],
    [2400, 2699, 'Materials'], [2700, 2799, 'Communication Services'], [2800, 2829, 'Materials'], [2830, 2836, 'Health Care'],
    [2837, 2899, 'Materials'], [2900, 2999, 'Energy'], [3000, 3299, 'Materials'], [3300, 3499, 'Materials'],
    [3500, 3569, 'Industrials'], [3570, 3579, 'Information Technology'], [3580, 3599, 'Industrials'],
    [3600, 3699, 'Information Technology'], [3700, 3709, 'Consumer Discretionary'], [3710, 3716, 'Consumer Discretionary'],
    [3717, 3799, 'Industrials'], [3800, 3839, 'Information Technology'], [3840, 3851, 'Health Care'],
    [3852, 3999, 'Consumer Discretionary'], [4000, 4799, 'Industrials'], [4800, 4899, 'Communication Services'],
    [4900, 4999, 'Utilities'], [5000, 5199, 'Industrials'], [5200, 5999, 'Consumer Discretionary'],
    [6000, 6499, 'Financials'], [6500, 6553, 'Real Estate'], [6700, 6797, 'Financials'], [6798, 6798, 'Real Estate'],
    [6799, 6799, 'Financials'], [7000, 7369, 'Consumer Discretionary'], [7370, 7379, 'Information Technology'],
    [7380, 7799, 'Industrials'], [7800, 7999, 'Communication Services'], [8000, 8099, 'Health Care'],
    [8100, 8999, 'Industrials'],
  ]
  return r.find(([lo, hi]) => sic >= lo && sic <= hi)?.[2] ?? null
}
