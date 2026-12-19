import type { Grade, GuidanceTable, Guidance, OutlookPart, StockOutlook } from './outlookTypes.ts'
import { fmpSymbol } from './quotes.ts'
import { getSecJson, getSecText, resolveSecTicker } from './sec.ts'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const ACC = /^\d{10}-\d{2}-\d{6}$/
const HOUR = 3600_000
const STRONG = ['strongBuy', 'buy', 'hold', 'sell', 'strongSell'] as const

const part = <T,>(v: T | null): OutlookPart<T> => ({ data: v, state: v == null ? 'missing' : 'ready' })
const unavailable = (): OutlookPart<never> => ({ data: null, state: 'unavailable' })

export function parseGrade(raw: unknown, symbol: string, retrieved: string): Grade | null {
  const r = Array.isArray(raw) ? raw.find(x => x?.symbol === fmpSymbol(symbol)) : null
  if (!r || !STRONG.every(k => Number.isSafeInteger(r[k]) && r[k] >= 0)) return null
  const counts = Object.fromEntries(STRONG.map(k => [k, r[k]])) as Grade['counts']
  if (Object.values(counts).every(x => x === 0)) return null
  const consensus = typeof r.consensus === 'string' && /^(strong buy|buy|hold|sell|strong sell)$/i.test(r.consensus) ? r.consensus : null
  return { counts, consensus, retrieved }
}

/** Latest US earnings-results 8-K with the relevant item. Other filings aren't assumed to convey guidance. */
export function latestEarnings(raw: unknown, today: string) {
  const r = (raw as { filings?: { recent?: Record<string, unknown[]> } } | null)?.filings?.recent
  if (!r || !Array.isArray(r.accessionNumber)) return null
  return r.accessionNumber.slice(0, 120).flatMap((accession, i) => {
    const date = r.filingDate?.[i], items = r.items?.[i], primary = r.primaryDocument?.[i]
    return r.form?.[i] === '8-K' && typeof accession === 'string' && ACC.test(accession) && typeof date === 'string' &&
      DAY.test(date) && date <= today && typeof items === 'string' && items.split(/[\s,]+/).includes('2.02')
      && typeof primary === 'string' && /^[a-z0-9_.-]+\.htm[l]?$/i.test(primary) ? [{ accession, date, primary }] : []
  }).sort((a, b) => b.date.localeCompare(a.date) || b.accession.localeCompare(a.accession))[0] ?? null
}

/** SEC index: find an explicitly labelled 99.1 exhibit and construct a fixed, same-directory SEC URL. */
export function earningsExhibit(indexHtml: string, directory: string): string | null {
  for (const row of indexHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    if (!/<td\b[^>]*>\s*EX-99\.1\s*<\/td>/i.test(row[1])) continue
    const link = /href="([^"]+)"/i.exec(row[1])?.[1]
    const path = link?.replace(/^\/ix(?:viewer\/doc\/action)?\?doc=/, '')
    if (!path?.startsWith(directory)) continue
    const file = path.slice(directory.length)
    if (/^[a-z0-9_.-]+\.htm[l]?$/i.test(file)) return `https://www.sec.gov${directory}${file}`
  }
  return null
}

function plain(html: string) {
  const entities: Record<string, string> = { amp: '&', quot: '"', apos: "'", nbsp: ' ', lt: '<', gt: '>', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘' }
  return html.replace(/<[^>]*>/g, '').replace(/&(#\d+|#x[\da-f]+|[a-z]+);/gi, (orig, entity: string) => {
    if (!entity.startsWith('#')) return entities[entity.toLowerCase()] ?? orig
    const point = /^#x/i.test(entity) ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1))
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : orig
  }).replace(/\s+/g, ' ').trim()
}

/** Quote only explicit forward numerical statements, not legal disclaimers, retrospective results or unlabeled numbers.
 * Table-only guidance remains unread and the exhibit link is shown. */
export function guidanceExcerpt(html: string): string | null {
  const stripped = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
  for (const p of stripped.matchAll(/<(p|div)\b[^>]*>((?:(?!<(?:p|div)\b)[\s\S])*?)<\/\1>/gi)) {
    const content = plain(p[2])
    for (const raw of content.split(/(?<=[.!?])\s+(?=[A-Z“])/)) {
      const s = raw.trim()
      if (s.length < 45 || s.length > 390 || !/\b(expect(?:s|ed)?|forecast(?:s)?|guides?|guidance|outlook|project(?:s|ed)?)\b/i.test(s)) continue
      if (!/\b(revenue|sales|earnings|eps|cash flow|gross margin|operating margin|capex|capital expenditures)\b/i.test(s)) continue
      if (!/(?:\$\s*\d|\d\s*%|\d\s*(?:billion|million))/i.test(s)) continue
      if (!/\b(quarter|fiscal|full[- ]year|financial year|fy\s*\d|20\d{2})\b/i.test(s)) continue
      if (/\b(previous(?:ly)?|prior guidance|forward-looking statement|subject to risks|actual results may|consensus|analysts? expect|was expected|in line with|we reported)\b/i.test(s)) continue
      return s
    }
  }
  return null
}

/** Constrain extraction to the first table explicitly introduced as the issuer's guidance.
 * Require a forecast period and separate labelled GAAP/non-GAAP columns. Keep values in original
 * units, including ranges/±. Never pick a neighbouring historical table as guidance. */
export function guidanceTable(html: string): GuidanceTable | null {
  for (const candidate of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
    const end = candidate.index!
    const before = plain(html.slice(Math.max(0, end - 3_000), end))
    if (!/(?:following table|table below)[^.!?:]{0,155}\b(guidance|outlook)\b[^.?!:]{0,100}:\s*$/i.test(before) &&
        !/\b(?:guidance|outlook)\b[^.!?:]{0,120}(?:following table|table below)[^.!?:]{0,35}:\s*$/i.test(before)) continue

    const rows = [...candidate[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(row =>
      [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => plain(c[1])).filter(Boolean))
    const header = rows.findIndex(r => r.length === 3 &&
      /^(?:F?Q[1-4]\s*[-’']?\s*(?:20)?\d{2}|(?:fiscal )?20\d{2}|(?:first|second|third|fourth) quarter.*20\d{2})$/i.test(r[0]) &&
      /^GAAP\b/i.test(r[1]) && /^Non[- ]GAAP\b/i.test(r[2]))
    if (header < 0) continue
    const vals = rows.slice(header + 1).flatMap(r => {
      if (r.length !== 3 || !/^(?:Revenue|Sales|Gross margin|Operating (?:margin|expenses)|(?:Diluted )?Earnings per share|EPS|Cash flow)$/i.test(r[0])
          || [r[1], r[2]].some(v => v.length > 65 || !/\d/.test(v))) return []
      return [{ label: r[0], gaap: r[1], adjusted: r[2] }]
    })
    if (vals.length >= 2) return { period: rows[header][0], rows: vals.slice(0, 10) }
  }
  return null
}

export async function loadStockOutlook(symbol: string, key?: string, userAgent?: string, fetcher: typeof fetch = fetch, now = new Date(), fhKey?: string): Promise<StockOutlook> {
  const primary = async () => {
    if (!key) return unavailable()
    const query = new URLSearchParams({ symbol: fmpSymbol(symbol), apikey: key })
    const fetched = await fetcher(`https://financialmodelingprep.com/stable/grades-consensus?${query}`, { signal: AbortSignal.timeout(7000), redirect: 'error' })
    if (!fetched.ok) return unavailable()
    const raw: unknown = await fetched.json()
    return Array.isArray(raw) ? part(parseGrade(raw, symbol, now.toISOString())) : unavailable()
  }
  const analysts = async () => {
    const first = await primary().catch(unavailable)
    if (first.data || !fhKey) return first
    try {
      const response = await fetcher('https://finnhub.io/api/v1/stock/recommendation?symbol=' + encodeURIComponent(fmpSymbol(symbol)),
        { headers: { 'X-Finnhub-Token': fhKey }, signal: AbortSignal.timeout(4500), redirect: 'error' })
      if (!response.ok) return first
      const data: unknown = await response.json()
      if (!Array.isArray(data)) return first
      const valid = data.filter(r => typeof r?.period === 'string' && DAY.test(r.period) &&
        Date.parse(r.period) <= now.getTime() && now.getTime() - Date.parse(r.period) <= 62 * 86400000 &&
        new Date(r.period).toISOString().slice(0,10) === r.period).sort((a,b) => b.period.localeCompare(a.period))
      for (const row of valid) {
        const grade = parseGrade([row],symbol,now.toISOString())
        if (grade) return part<Grade>({ ...grade, provider: 'Finnhub', period: row.period })
      }
      return first
    } catch { return first }
  }
  const company = async () => {
    if (!userAgent) return unavailable()
    const get = (url: string, ttl: number) => getSecJson(url, ttl, fetcher, userAgent)
    const issuer = resolveSecTicker(await get('https://www.sec.gov/files/company_tickers.json', 6 * HOUR), symbol)
    if (!issuer) return part<Guidance>(null)
    const submissions = await get(`https://data.sec.gov/submissions/CIK${issuer.cik}.json`, HOUR)
    const found = latestEarnings(submissions, now.toISOString().slice(0, 10))
    if (!found) return part<Guidance>(null)
    const directory = `/Archives/edgar/data/${Number(issuer.cik)}/${found.accession.replaceAll('-', '')}/`
    const reportUrl = `https://www.sec.gov${directory}${found.accession}-index.htm`
    const index = await getSecText(reportUrl, HOUR, fetcher, userAgent).catch(() => null)
    const url = (index && earningsExhibit(index, directory)) || `https://www.sec.gov${directory}${found.primary}`
    const text = await getSecText(url, HOUR, fetcher, userAgent).catch(() => null)
    return part<Guidance>({ filed: found.date, url, excerpt: text ? guidanceExcerpt(text) : null, table: text ? guidanceTable(text) : null, reportUrl })
  }
  const [a, c] = await Promise.all([analysts().catch(unavailable), company().catch(unavailable)])
  return { analysts: a, company: c }
}
