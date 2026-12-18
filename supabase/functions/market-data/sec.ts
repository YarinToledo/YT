/** Public SEC filing fallback. No quote data, guessed ratios or browser requests. */
export interface SecYear {
  year: string; periodEnd: string; periodStart: string; currency: string
  revenue: number | null; netIncome: number | null; eps: number | null
  sources: { metric: string; url: string; filed: string }[]
}
export interface SecData {
  cik: string; name: string; symbol: string; fetchedAt: string; url: string; years: SecYear[]
}
type Fact = { start?: string; end?: string; val?: number; filed?: string; form?: string; accn?: string }
type Concept = { units?: Record<string, Fact[]> }
type Facts = { entityName?: string; facts?: Record<string, Record<string, Concept>> }
const annualForms = new Set(['10-K', '10-K/A', '20-F', '20-F/A', '40-F', '40-F/A'])
const dateRE = /^\d{4}-\d{2}-\d{2}$/
export function filingUrl(cik: string, accession?: string): string {
  return /^\d{10}-\d{2}-\d{6}$/.test(accession ?? '')
    ? `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession!.replaceAll('-', '')}/${accession}-index.html`
    : `https://www.sec.gov/edgar/browse/?CIK=${cik}&owner=exclude`
}
/** Match an exact ticker. A hyphen is an SEC share-class separator, never a fuzzy company match. */
export function resolveSecTicker(index: unknown, symbol: string): { cik: string; name: string } | null {
  if (!index || typeof index !== 'object') return null
  const canonical = symbol.replaceAll('.', '-').toUpperCase()
  const matches = Object.values(index).filter((row): row is { ticker: string; cik_str: number; title: string } => {
    if (!row || typeof row !== 'object') return false
    const r = row as Record<string, unknown>
    return typeof r.ticker === 'string' && r.ticker.toUpperCase() === canonical && Number.isInteger(r.cik_str) && Number(r.cik_str) > 0 && typeof r.title === 'string'
  })
  if (matches.length !== 1) return null
  return { cik: String(matches[0].cik_str).padStart(10, '0'), name: matches[0].title }
}
/** Use standard consolidated tags, full-year durations, exact periods and a single currency. */
export function parseSecYears(raw: unknown, cik: string, now = new Date()): SecYear[] {
  const facts = (raw as Facts | null)?.facts ?? {}
  const us = facts['us-gaap'] ?? {}, ifrs = facts['ifrs-full'] ?? {}
  const tags: Record<string, Concept[]> = {
    revenue: [us.RevenueFromContractWithCustomerExcludingAssessedTax, us.RevenueFromContractWithCustomerIncludingAssessedTax, us.Revenues, us.SalesRevenueNet, ifrs.Revenue].filter(Boolean),
    netIncome: [us.NetIncomeLoss, us.ProfitLoss, ifrs.ProfitLoss].filter(Boolean),
    eps: [us.EarningsPerShareDiluted, ifrs.DilutedEarningsLossPerShare].filter(Boolean),
  }
  const today = now.toISOString().slice(0, 10)
  const periods = new Map<string, Map<string, { fact: Fact; currency: string; priority: number }>>()
  for (const [metric, concepts] of Object.entries(tags)) concepts.forEach((concept, priority) => {
    for (const [unit, values] of Object.entries(concept.units ?? {})) {
      if (!(metric === 'eps' ? /^[A-Z]{3}\/shares$/ : /^[A-Z]{3}$/).test(unit)) continue
      for (const fact of values) {
        if (!annualForms.has(fact.form ?? '') || !dateRE.test(fact.start ?? '') || !dateRE.test(fact.end ?? '') || !dateRE.test(fact.filed ?? '') || typeof fact.val !== 'number' || !Number.isFinite(fact.val)) continue
        const days = (Date.parse(fact.end!) - Date.parse(fact.start!)) / 86400000
        if (days < 330 || days > 400 || fact.end! > today || fact.filed! > today) continue
        const key = `${fact.start}/${fact.end}`
        const bucket = periods.get(key) ?? new Map()
        const currency = unit.slice(0, 3)
        const metricKey = `${metric}/${currency}`
        const prior = bucket.get(metricKey)
        // Latest restatement wins; canonical tag priority resolves same-filing duplicates.
        if (!prior || fact.filed! > prior.fact.filed! || (fact.filed === prior.fact.filed && priority < prior.priority)) bucket.set(metricKey, { fact, currency, priority })
        periods.set(key, bucket)
      }
    }
  })
  const result: SecYear[] = []
  for (const [period, bucket] of periods) {
    const currencies = [...new Set([...bucket.values()].map(v => v.currency))]
    // An ambiguous currency is left unavailable, never silently converted or mixed.
    if (currencies.length !== 1) continue
    const currency = currencies[0]
    const get = (metric: string) => bucket.get(`${metric}/${currency}`)?.fact
    const revenue = get('revenue'), netIncome = get('netIncome'), eps = get('eps')
    const [periodStart, periodEnd] = period.split('/')
    result.push({ year: periodEnd.slice(0, 4), periodEnd, periodStart, currency,
      revenue: revenue?.val ?? null, netIncome: netIncome?.val ?? null, eps: eps?.val ?? null,
      sources: [['revenue', revenue], ['netIncome', netIncome], ['eps', eps]].flatMap(([metric, fact]) => fact ? [{ metric: String(metric), url: filingUrl(cik, (fact as Fact).accn), filed: (fact as Fact).filed! }] : []),
    })
  }
  return result.sort((a, b) => a.periodEnd.localeCompare(b.periodEnd)).slice(-5)
}

/** Bounded isolate-local cache and single flight; not a persistent/global cache. Every SEC request, JSON or filing
 *  page, waits its turn in one queue (one request per 200ms per instance). */
const cache = new Map<string, { expires: number; value: unknown; bytes: number }>()
const MAX_CACHE_BYTES = 16 * 1024 * 1024
const MAX_PAGE_BYTES = 3 * 1024 * 1024
const pending = new Map<string, Promise<unknown>>()
let queue: Promise<void> = Promise.resolve()
export function resetSecCache() { cache.clear(); pending.clear() }

async function secCached<T>(key: string, ttl: number, load: () => Promise<{ value: T; bytes: number }>): Promise<T> {
  const hit = cache.get(key)
  if (hit && hit.expires > Date.now()) return hit.value as T
  if (pending.has(key)) return pending.get(key)! as Promise<T>
  const request = (async () => {
    const slot = queue.then(() => new Promise<void>(resolve => setTimeout(resolve, 200)))
    queue = slot.catch(() => {})
    await slot
    const { value, bytes } = await load()
    if (bytes <= MAX_CACHE_BYTES) {
      cache.delete(key)
      let used = [...cache.values()].reduce((sum, item) => sum + item.bytes, 0)
      while (cache.size && (used + bytes > MAX_CACHE_BYTES || cache.size >= 32)) {
        const oldest = cache.keys().next().value!
        used -= cache.get(oldest)!.bytes
        cache.delete(oldest)
      }
      cache.set(key, { expires: Date.now() + ttl, value, bytes })
    }
    return value
  })()
  pending.set(key, request)
  try { return await request } finally { pending.delete(key) }
}

export function getSecJson(url: string, ttl: number, fetcher: typeof fetch, userAgent: string): Promise<unknown> {
  return secCached(url, ttl, async () => {
    const response = await fetcher(url, { headers: { 'User-Agent': userAgent, Accept: 'application/json' }, signal: AbortSignal.timeout(8000), redirect: 'error' })
    if (!response.ok) throw new Error(`SEC request failed (${response.status})`)
    const value: unknown = await response.json()
    return { value, bytes: JSON.stringify(value).length * 2 }
  })
}

/** A filing page as text, through the same queue and cache. A page over 3MB is not kept: the answer is null,
 *  and that null is remembered for the ttl so the page is not downloaded again. */
export function getSecText(url: string, ttl: number, fetcher: typeof fetch, userAgent: string): Promise<string | null> {
  return secCached<string | null>(`text:${url}`, ttl, async () => {
    const response = await fetcher(url, { headers: { 'User-Agent': userAgent, Accept: 'text/html' }, signal: AbortSignal.timeout(8000), redirect: 'error' })
    if (!response.ok || !response.body) throw new Error(`SEC request failed (${response.status})`)
    const reader = response.body.getReader(), decoder = new TextDecoder()
    let bytes = 0, html = ''
    try {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        bytes += chunk.value.length
        if (bytes > MAX_PAGE_BYTES) return { value: null, bytes: 0 }
        html += decoder.decode(chunk.value, { stream: true })
      }
      html += decoder.decode()
      return { value: html, bytes: html.length * 2 }
    } finally { void reader.cancel().catch(() => {}) }
  })
}
export async function fetchSecData(symbol: string, fetcher: typeof fetch = fetch, userAgent = 'TradePilot/1.0 (+https://github.com/YarinToledo/YT)'): Promise<SecData> {
  const get = (url: string, ttl: number) => getSecJson(url, ttl, fetcher, userAgent)
  const index = await get('https://www.sec.gov/files/company_tickers.json', 6 * 3600000)
  const match = resolveSecTicker(index, symbol)
  if (!match) throw new Error('No exact SEC ticker match; company research is still available')
  const raw = await get(`https://data.sec.gov/api/xbrl/companyfacts/CIK${match.cik}.json`, 6 * 3600000)
  return { ...match, symbol, fetchedAt: new Date().toISOString(), url: filingUrl(match.cik), years: parseSecYears(raw, match.cik) }
}
