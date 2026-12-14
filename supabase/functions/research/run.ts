// research's logic, apart from Deno and the network (index.ts injects the SEC and FMP reads and the sign-in check),
// so the whole request path is tested (run.test.ts). Behaviour is unchanged from the handler it was taken out of.
import { DataError, normalizeFmpQuote, searchCompanies, type CatalogEntry, type Quote } from '../_shared/sec.ts'

export const SEC_TICKERS = 'https://www.sec.gov/files/company_tickers_exchange.json'

export interface ResearchDeps {
  /** The SEC company list (cached by the caller). */
  catalog: () => Promise<CatalogEntry[]>
  /** The company's filings, for an entry from the catalog (cached by the caller). */
  company: (chosen: CatalogEntry) => Promise<unknown>
  /** A price for the ticker; never called before the company loaded. */
  quote: (symbol: string) => Promise<Quote>
}

/** signedIn and body are called in this order, only after the method passed (a refused request is never parsed). */
export interface ResearchRequest { method: string; signedIn: () => Promise<boolean>; body: () => Promise<unknown> }
export interface ResearchResponse { status: number; body: Record<string, unknown> }

/** The error for a non-OK SEC response: 429 stays 429 (the caller may back off), everything else is 502. */
export const secStatusError = (status: number) =>
  new DataError(`The SEC filings source is unavailable right now (${status}). Earlier data was not replaced.`, 'sec_unavailable', status === 429 ? 429 : 502)

/** FMP's quote answer as a Quote: a failed call says whether the daily limit was reached. */
export function fmpQuoteResult(symbol: string, status: number, data: unknown): Quote {
  if (status < 200 || status >= 300) {
    const limit = status === 429 || /limit/i.test(JSON.stringify(data ?? ''))
    return { available: false, reason: limit ? 'quota_exceeded' : 'quote_unavailable', message: limit ? 'The price source daily limit was reached. Enter the price manually.' : 'The price source is unavailable right now.' }
  }
  return normalizeFmpQuote(symbol, Array.isArray(data) ? data[0] : null)
}

/** In-memory cache per function instance: a value until `ttl` ms pass, one load shared by concurrent callers, the
 * oldest key dropped past `max` keys. A failed load is not kept. */
export function makeCache(now: () => number = Date.now, max = 80) {
  const memory = new Map<string, { value: unknown; expires: number }>()
  const pending = new Map<string, Promise<unknown>>()
  return function cached<T>(key: string, ttl: number, loader: () => Promise<T>): Promise<T> {
    const old = memory.get(key)
    if (old && old.expires > now()) return Promise.resolve(old.value as T)
    if (pending.has(key)) return pending.get(key) as Promise<T>
    const task = loader()
      .then(value => {
        memory.set(key, { value, expires: now() + ttl })
        if (memory.size > max) memory.delete(memory.keys().next().value!)
        return value
      })
      .finally(() => pending.delete(key))
    pending.set(key, task)
    return task
  }
}

export async function handleResearch(req: ResearchRequest, d: ResearchDeps): Promise<ResearchResponse> {
  const out = (body: Record<string, unknown>, status = 200): ResearchResponse => ({ status, body })
  if (req.method !== 'POST') return out({ error: 'method_not_allowed', message: 'Method not supported.' }, 405)
  if (!(await req.signedIn())) return out({ error: 'Sign in required' }, 401)
  try {
    const body = await req.body().catch(() => null) as { search?: unknown; company?: { cik?: unknown; ticker?: unknown } } | null
    if (typeof body?.search === 'string') {
      const q = body.search.trim()
      if (q.length < 1 || q.length > 100) return out({ results: [] })
      return out({ results: searchCompanies(await d.catalog(), q), provider: 'SEC EDGAR', source: SEC_TICKERS })
    }
    if (body?.company) {
      const cik = String(body.company.cik ?? '')
      const ticker = String(body.company.ticker ?? '').toUpperCase()
      if (!/^\d{10}$/.test(cik) || !/^[A-Z0-9.\-]{1,20}$/.test(ticker)) return out({ error: 'invalid_input', message: 'The company selection is not valid.' }, 400)
      const chosen = (await d.catalog()).find(x => x.cik === cik && x.ticker === ticker)
      if (!chosen) throw new DataError('The selected company is not in the official list. Search and select it again.', 'not_found', 404)
      const data = await d.company(chosen)
      let price: Quote
      try { price = await d.quote(ticker) } catch (e) { price = { available: false, reason: 'quote_unavailable', message: String((e as Error).message) } }
      return out({ company: data, quote: price })
    }
    return out({ error: 'invalid_input', message: 'Send { search } or { company: { cik, ticker } }.' }, 400)
  } catch (e) {
    const err = e instanceof DataError ? e : new DataError('The data did not load. Try again later.', 'data_error')
    return out({ error: err.code, message: err.message }, err.status)
  }
}
