// Bounded and cached market prices for the planner. No profile/peer/AI calls.
import { fmpSymbol } from './quotes.ts'

type Series = Record<string, number>
const cache = new Map<string, { at: number; closes: Series }>()
const pending = new Map<string, Promise<Series>>()
const DAY = 86400000
export async function planHistory(raw: unknown[], key: string, fetcher = fetch, now = Date.now()) {
  const symbols = [...new Set(raw.filter((x): x is string => typeof x === 'string').map(x => x.trim().toUpperCase()).filter(x => /^[A-Z0-9.\-]{1,12}$/.test(x)))].slice(0, 8)
  const since = new Date(now - 382 * DAY).toISOString().slice(0, 10)
  const entries = await Promise.all(symbols.map(async s => {
    const stored = cache.get(s)
    if (stored && now - stored.at >= 0 && now - stored.at < 60 * 60 * 1000) return [s, stored.closes] as const
    const inflight = pending.get(s)
    if (inflight) return [s, await inflight] as const
    const job = (async () => {
      const url = new URL('https://financialmodelingprep.com/stable/historical-price-eod/full')
      url.search = new URLSearchParams({ symbol: fmpSymbol(s), from: since, apikey: key }).toString()
      try {
        // redirect:'error': the key rides in the URL and must not follow a redirect to another host.
        const r = await fetcher(url, { signal: AbortSignal.timeout(7000), redirect: 'error' })
        if (!r.ok) return {}
        const data: unknown = await r.json()
        if (!Array.isArray(data)) return {}
        const series: Series = {}
        const until = new Date(now).toISOString().slice(0, 10)
        for (const row of data) {
          if (typeof row?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.date) && row.date >= since && row.date <= until &&
              typeof row.close === 'number' && Number.isFinite(row.close) && row.close > 0) series[row.date] = row.close
        }
        if (Object.keys(series).length) {
          // Refreshing a cached symbol replaces it; only a new symbol in a full cache drops the oldest.
          if (!cache.delete(s) && cache.size >= 128) cache.delete(cache.keys().next().value!)
          cache.set(s, { at: now, closes: series })
        }
        return series
      } catch { return {} }
    })()
    pending.set(s, job)
    try { return [s, await job] as const } finally { pending.delete(s) }
  }))
  return Object.fromEntries(entries)
}
