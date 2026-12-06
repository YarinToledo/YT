import { fetchSecData, type SecData } from './sec.ts'
import { fmpSymbol } from './quotes.ts'
export type Part = { data?: unknown; error?: string; source?: string }
export type Snapshot = {
  symbol: string; fetchedAt: string; profile: Part; history: Part; ratios: Part; metrics: Part; income: Part; peers: Part
  filings?: SecData; providerErrors?: Record<string, string>
}
const hasRows = (p: Part): boolean => Array.isArray(p.data) && p.data.length > 0 && !p.error
const memory = new Map<string, { at: number; value: Snapshot }>()
const inflight = new Map<string, Promise<Snapshot>>()
export async function loadSnapshot(symbol: string, key: string | undefined, options: {
  fetcher?: typeof fetch; sec?: (symbol: string) => Promise<SecData>; refresh?: boolean; now?: Date; userAgent?: string
} = {}): Promise<Snapshot> {
  if (!/^[A-Z0-9.\-]{1,12}$/.test(symbol)) throw new Error('Invalid symbol')
  const cached = memory.get(symbol)
  if (!options.refresh && cached && Date.now() - cached.at < 10 * 60000) return cached.value
  if (inflight.has(symbol)) return inflight.get(symbol)!
  const work = (async () => {
    const fetcher = options.fetcher ?? fetch
    const now = options.now ?? new Date()
    const from = new Date(now.getTime() - 420 * 86400000).toISOString().slice(0, 10)
    const s = encodeURIComponent(fmpSymbol(symbol))
    const paths = { profile: `profile?symbol=${s}`, history: `historical-price-eod/full?symbol=${s}&from=${from}`, ratios: `ratios-ttm?symbol=${s}`, metrics: `key-metrics-ttm?symbol=${s}`, income: `income-statement?symbol=${s}&limit=5`, peers: `stock-peers?symbol=${s}` }
    const entries = await Promise.all(Object.entries(paths).map(async ([name, path]): Promise<[string, Part]> => {
      if (!key) return [name, { error: 'Market provider is not configured', source: 'FMP' }]
      try {
        const r = await fetcher(`https://financialmodelingprep.com/stable/${path}&apikey=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(8000) })
        const body = await r.json().catch(() => null)
        const message = body && !Array.isArray(body) && typeof body === 'object' ? body['Error Message'] : null
        if (!r.ok || message || body == null) return [name, { error: `${r.status}: ${String(message ?? 'Provider data unavailable').replaceAll(key, '***').slice(0, 180)}`, source: 'FMP' }]
        if (Array.isArray(body) && body.length === 0) return [name, { error: 'No data returned for this symbol', source: 'FMP' }]
        return [name, { data: body, source: 'FMP' }]
      } catch { return [name, { error: 'Provider request failed or timed out', source: 'FMP' }] }
    }))
    const parts = Object.fromEntries(entries) as Record<keyof typeof paths, Part>
    const result: Snapshot = { symbol, fetchedAt: now.toISOString(), ...parts }
    if (!hasRows(parts.income) || !hasRows(parts.profile)) {
      try {
        const sec = await (options.sec ? options.sec(symbol) : fetchSecData(symbol, fetcher, options.userAgent))
        result.filings = sec
        result.providerErrors = Object.fromEntries(entries.filter(([, p]) => p.error).map(([k, p]) => [k, p.error!]))
        if (!hasRows(parts.profile)) result.profile = { source: 'SEC', data: [{ symbol, companyName: sec.name, cik: sec.cik }] }
        if (!hasRows(parts.income) && sec.years.length) result.income = { source: 'SEC', data: sec.years.map(y => ({ ...y, fiscalYear: y.year, epsDiluted: y.eps })) }
      } catch (e) {
        result.providerErrors = { sec: e instanceof Error ? e.message : 'SEC data unavailable' }
      }
    }
    // Only cache usable snapshots; a provider outage must not suppress retries for ten minutes.
    if ((hasRows(result.profile) || hasRows(result.income) || hasRows(result.history)) && JSON.stringify(result).length <= 200000) {
      if (memory.size >= 20) memory.delete(memory.keys().next().value!)
      memory.set(symbol, { at: Date.now(), value: result })
    }
    return result
  })()
  inflight.set(symbol, work)
  try { return await work } finally { inflight.delete(symbol) }
}
