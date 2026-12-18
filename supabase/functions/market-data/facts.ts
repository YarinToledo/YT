// Batched company facts for the portfolio review: price, latest fiscal-year diluted EPS, sector and size for up to
// eight symbols. Two FMP calls per symbol (profile, income) instead of the six of a full snapshot, cached per
// instance: profile (it carries the price) for an hour, income for a day. SEC filings fill the name and EPS when FMP
// has none. Read-only; no AI and no user data leave the function. `at` is the time of the oldest datum in an answer.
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
// A symbol with neither a profile nor EPS (a typo, a junk symbol) is remembered for ten minutes, so repeating it does
// not reach FMP again. Identical requests that run at the same time share one fetch.
const missing = new Map<string, { at: number; v: true }>()
const MISSING_TTL = 10 * 60_000
const pending = new Map<string, Promise<{ at: number; profile: Profile | null; eps: Eps | null }>>()
// Per-user rate limit for this route: a signed-in user gets twelve requests in ten minutes per instance.
const RATE_MAX = 12
const RATE_WINDOW = 10 * 60_000
const calls = new Map<string, number[]>()
export function resetFactsCache() { profiles.clear(); epsCache.clear(); missing.clear(); pending.clear(); calls.clear() }

/** One slot of the per-user facts limit: true to go on, false when the user is over it or unknown. */
export function takeFactsSlot(user: string, now = Date.now()): boolean {
  if (!user) return false
  const recent = (calls.get(user) ?? []).filter(t => now - t >= 0 && now - t < RATE_WINDOW)
  if (recent.length >= RATE_MAX) { calls.set(user, recent); return false }
  recent.push(now)
  calls.delete(user)
  if (calls.size >= 1024) calls.delete(calls.keys().next().value!)
  calls.set(user, recent)
  return true
}

const put = <T>(m: Map<string, { at: number; v: T }>, k: string, at: number, v: T) => {
  // Replacing a key never evicts another; only a new key in a full map drops the oldest.
  if (!m.delete(k) && m.size >= 256) m.delete(m.keys().next().value!)
  m.set(k, { at, v })
}
const fresh = <T>(m: Map<string, { at: number; v: T }>, k: string, now: number, ttl: number) => {
  const c = m.get(k)
  return c && now - c.at >= 0 && now - c.at < ttl ? c : null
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
  const load = (s: string) => {
    const job = pending.get(s) ?? (async () => {
      const p = fresh(profiles, s, now, H), e = fresh(epsCache, s, now, 24 * H)
      if (!p && !e && fresh(missing, s, now, MISSING_TTL)) return { at: missing.get(s)!.at, profile: null, eps: null }
      const [profile, eps] = await Promise.all([
        p ?? loadProfile(s, key, fetcher).then(v => { if (v) put(profiles, s, now, v); return v ? { at: now, v } : null }),
        e ?? loadEps(s, key, fetcher, sec).then(v => { if (v) put(epsCache, s, now, v); return v ? { at: now, v } : null }),
      ])
      if (!profile && !eps) put(missing, s, now, true as const)
      else missing.delete(s)
      // The answer is as old as its oldest part: a cached price keeps the time it was fetched.
      return { at: Math.min(profile?.at ?? now, eps?.at ?? now), profile: profile?.v ?? null, eps: eps?.v ?? null }
    })()
    if (!pending.has(s)) { pending.set(s, job); void job.finally(() => pending.delete(s)).catch(() => {}) }
    return job
  }
  const entries = await Promise.all(symbols.map(async (s): Promise<[string, Facts]> => {
    const { at, profile, eps } = await load(s)
    return [s, {
      name: profile?.name ?? eps?.name ?? null, price: profile?.price ?? null, eps: eps?.eps ?? null, epsYear: eps?.epsYear ?? null,
      sector: profile?.sector ?? null, cap: profile?.cap ?? null, at: new Date(at).toISOString(), source: { profile: profile ? 'FMP' : null, eps: eps?.src ?? null },
    }]
  }))
  return Object.fromEntries(entries)
}
