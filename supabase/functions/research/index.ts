// Supabase Edge Function: research
// Company search and reported financials from SEC EDGAR, plus an optional price from FMP.
// Only fixed, server-owned endpoints are called; the client sends a search string or a (cik, ticker) pair, never a URL.
// Secrets: FMP_API_KEY (optional; without it the price stays manual), SEC_USER_AGENT (optional; SEC asks for an identifying agent).
// Only signed-in users of this project can call it. The request logic is in run.ts.

import { DataError, normalizeCatalog, normalizeCompany, type CatalogEntry, type Quote } from '../_shared/sec.ts'
import { fmpQuoteResult, handleResearch, makeCache, SEC_TICKERS, secStatusError } from './run.ts'

const SEC_AGENT = Deno.env.get('SEC_USER_AGENT') || 'TradePilot/1.0 (personal financial research; https://yt-esuv.vercel.app)'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } })

async function signedInUser(req: Request): Promise<boolean> {
  const auth = req.headers.get('Authorization')
  const url = Deno.env.get('SUPABASE_URL')
  const anon = Deno.env.get('SUPABASE_ANON_KEY')
  if (!auth || !url || !anon) return false
  const r = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey: anon } })
  return r.ok
}

// In-memory cache (per function instance).
const cached = makeCache()

async function secJson(url: string) {
  let res: Response
  try {
    res = await fetch(url, { headers: { 'User-Agent': SEC_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(18_000) })
  } catch {
    throw new DataError('The SEC filings source cannot be reached right now. Try again later.')
  }
  if (!res.ok) throw secStatusError(res.status)
  try { return await res.json() } catch { throw new DataError('The SEC filings source returned unreadable data.') }
}

const catalog = () => cached<CatalogEntry[]>('catalog', 86_400_000, async () => normalizeCatalog(await secJson(SEC_TICKERS)))

const company = (chosen: CatalogEntry) => cached(`company:${chosen.cik}:${chosen.ticker}`, 900_000, async () => {
  const entity = await secJson(`https://data.sec.gov/submissions/CIK${chosen.cik}.json`)
  let facts = null
  try { facts = await secJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${chosen.cik}.json`) } catch { /* company shown without financials, with a warning */ }
  return normalizeCompany(entity, facts, chosen)
})

async function quote(symbol: string): Promise<Quote> {
  const key = Deno.env.get('FMP_API_KEY')
  if (!key) return { available: false, reason: 'price_source_required', message: 'Automatic price needs a price source. Enter the price and its date manually.' }
  return cached(`quote:${symbol}`, 600_000, async () => {
    let res: Response
    try {
      res = await fetch(`https://financialmodelingprep.com/stable/quote?symbol=${encodeURIComponent(symbol)}&apikey=${key}`, { signal: AbortSignal.timeout(12_000) })
    } catch {
      return { available: false, reason: 'quote_unavailable', message: 'The price source is unavailable right now.' }
    }
    return fmpQuoteResult(symbol, res.status, await res.json().catch(() => null))
  })
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const r = await handleResearch({ method: req.method, signedIn: () => signedInUser(req), body: () => req.json() }, { catalog, company, quote })
  return json(r.body, r.status)
})
