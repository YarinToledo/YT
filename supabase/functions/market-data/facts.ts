// Batched company facts for the portfolio review: price, latest fiscal-year diluted EPS, sector and size for up to
// eight symbols. Two FMP calls per symbol (profile, income) instead of the six of a full snapshot, cached per
// instance: profile (it carries the price) for an hour, income for a day. SEC filings fill the name and EPS when FMP
// has none. Read-only; no AI and no user data leave the function.
import { fetchSecData, type SecData } from './sec.ts'
import { fmpSymbol } from './quotes.ts'

export type Facts = {
  name: string | null; price: number | null; eps: number | null; epsYear: string | null; sector: string | null; cap: number | null
  at: string; source: { profile: 'FMP' | null; eps: 'FMP' | 'SEC' | null }
}
type Profile = { name: string | null; price: number | null; sector: string | null; cap: number | null }
type Eps = { name: string | null; eps: number | null; epsYear: string | null; src: 'FMP' | 'SEC' }
const H = 3600_000
const MAX = 8
const SYMBOL = /^[A-Z0-9.\-]{1,12}$/
const profiles = new Map<string, { at: number; v: Profile }>()
const epsCache = new Map<string, { at: number; v: Eps }>()
export function resetFactsCache() { profiles.clear(); epsCache.clear() }

const put = <T>(m: Map<string, { at: number; v: T }>, k: string, at: number, v: T) => {
  if (m.size >= 256) m.delete(m.keys().next().value!)
  m.set(k, { at, v })
}
const fresh = <T>(m: Map<string, { at: number; v: T }>, k: string, now: number, ttl: number) => {
  const c = m.get(k)
  return c && now - c.at >= 0 && now - c.at < ttl ? c.v : null
}
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null
const str = (v: unknown) => typeof v === 'string' && v.trim() ? v.trim() : null

async function fmpRows(path: string, symbol: string, key: string, fetcher: typeof fetch, extra: Record<string, string> = {}) {
  if (!key.trim()) return []
  const url = new URL(`https://financialmodelingprep.com/stable/${path}`)
  url.search = new URLSearchParams({ symbol: fmpSymbol(symbol), ...extra, apikey: key }).toString()
  try {
    // redirect:'error': the key rides in the URL and must not follow a redirect to another host.
    const r = await fetcher(url, { signal: AbortSignal.timeout(7000), redirect: 'error' })
    if (!r.ok) return []
    const body: unknown = await r.json()
    return Array.isArray(body) ? body.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []
  } catch { return [] }
}

async function loadProfile(s: string, key: string, fetcher: typeof fetch): Promise<Profile | null> {
  const p = (await fmpRows('profile', s, key, fetcher))[0]
  if (!p) return null
  return { name: str(p.companyName) ?? str(p.name), price: num(p.price), sector: str(p.sector), cap: num(p.marketCap) ?? num(p.mktCap) }
}

async function loadEps(s: string, key: string, fetcher: typeof fetch, sec: (s: string) => Promise<SecData>): Promise<Eps | null> {
  for (const y of await fmpRows('income-statement', s, key, fetcher, { limit: '5' })) {
    const eps = num(y.epsDiluted) ?? num(y.epsdiluted)
    if (eps != null) return { name: null, eps, epsYear: String(y.fiscalYear ?? y.calendarYear ?? String(y.date ?? '').slice(0, 4)), src: 'FMP' }
  }
  try {
    const d = await sec(s)
    const latest = [...d.years].reverse().find(y => y.eps != null && Number.isFinite(y.eps))
    return latest ? { name: str(d.name), eps: latest.eps, epsYear: latest.year, src: 'SEC' } : null
  } catch { return null }
}

export async function loadFacts(raw: unknown[], key: string, opts: { fetcher?: typeof fetch; sec?: (s: string) => Promise<SecData>; now?: number; userAgent?: string } = {}) {
  const fetcher = opts.fetcher ?? fetch
  const now = opts.now ?? Date.now()
  const sec = opts.sec ?? ((s: string) => fetchSecData(s, fetcher, opts.userAgent))
  const symbols = [...new Set(raw.filter((x): x is string => typeof x === 'string').map(x => x.trim().toUpperCase()).filter(x => SYMBOL.test(x)))].slice(0, MAX)
  const at = new Date(now).toISOString()
  const entries = await Promise.all(symbols.map(async (s): Promise<[string, Facts]> => {
    const [profile, eps] = await Promise.all([
      fresh(profiles, s, now, H) ?? loadProfile(s, key, fetcher).then(v => { if (v) put(profiles, s, now, v); return v }),
      fresh(epsCache, s, now, 24 * H) ?? loadEps(s, key, fetcher, sec).then(v => { if (v) put(epsCache, s, now, v); return v }),
    ])
    return [s, {
      name: profile?.name ?? eps?.name ?? null, price: profile?.price ?? null, eps: eps?.eps ?? null, epsYear: eps?.epsYear ?? null,
      sector: profile?.sector ?? null, cap: profile?.cap ?? null, at, source: { profile: profile ? 'FMP' : null, eps: eps?.src ?? null },
    }]
  }))
  return Object.fromEntries(entries)
}
