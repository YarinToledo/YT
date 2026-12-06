// Quotes mode of market-data: FMP first, Finnhub for the symbols FMP does not price (its free plan answers 402 for most
// small caps). Both keys stay on the server; the browser only sees prices and where they came from.

const FMP = 'https://financialmodelingprep.com/stable'
const FINNHUB = 'https://finnhub.io/api/v1'

export interface QuoteOut {
  symbol: string
  price?: number | null
  change?: number | null
  changePct?: number | null
  /** Exchange time of the price, Unix seconds. */
  timestamp?: number | null
  /** Set when the price did not come from FMP. */
  source?: 'Finnhub'
  error?: string
}

/** FMP spells share classes with a dash (BRK-B); the app stores the dot form (BRK.B). Finnhub takes the dot form. */
export const fmpSymbol = (sym: string) => sym.replace(/\./g, '-')

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** An error's text without credentials. Deno's fetch errors quote the full request URL, so a failed FMP call would
 * carry `apikey=…` back to the browser: query keys are masked, and so is any secret passed in. */
export function redact(text: string, secrets: (string | undefined)[] = []): string {
  let out = text.replace(/([?&](?:apikey|api_key|token|key)=)[^&\s)"'\]]+/gi, '$1[redacted]')
  for (const s of secrets) if (s && s.length >= 6) out = out.split(s).join('[redacted]')
  return out
}

/** The message of a caught error, redacted. */
export const errorText = (e: unknown, secrets: (string | undefined)[] = []) => redact(String((e as Error)?.message ?? e), secrets)

export async function fmpQuote(sym: string, key: string, fetcher: typeof fetch = fetch): Promise<QuoteOut> {
  try {
    const r = await fetcher(`${FMP}/quote?symbol=${encodeURIComponent(fmpSymbol(sym))}&apikey=${key}`)
    const d = await r.json().catch(() => null)
    const q = Array.isArray(d) ? d[0] : null
    if (!r.ok || !q) return { symbol: sym, error: String(r.status) }
    return {
      symbol: sym,
      price: q.price ?? null,
      change: q.change ?? null,
      changePct: q.changePercentage ?? q.changesPercentage ?? null,
      timestamp: q.timestamp ?? null,
    }
  } catch (e) {
    return { symbol: sym, error: errorText(e, [key]) }
  }
}

/** Finnhub /quote: {c, d, dp, pc, t}. An unknown symbol answers 200 with c = 0 and t = 0, which counts as no price. */
export async function finnhubQuote(sym: string, key: string, fetcher: typeof fetch = fetch): Promise<QuoteOut> {
  try {
    const r = await fetcher(`${FINNHUB}/quote?symbol=${encodeURIComponent(sym)}`, { headers: { 'X-Finnhub-Token': key } })
    const d = await r.json().catch(() => null)
    const price = num(d?.c)
    if (!r.ok || price == null || price <= 0 || !num(d?.t)) return { symbol: sym, error: `Finnhub ${r.ok ? 'no price' : r.status}` }
    return { symbol: sym, price, change: num(d.d), changePct: num(d.dp), timestamp: num(d.t), source: 'Finnhub' }
  } catch (e) {
    return { symbol: sym, error: `Finnhub ${errorText(e, [key])}` }
  }
}

const priced = (q: QuoteOut) => !q.error && typeof q.price === 'number' && q.price > 0

/** Finnhub's free plan allows 60 calls a minute and 30 a second. A request prices up to 30 symbols and the app may send
 * two at once, so the fallback calls go out a few at a time, and a 429 is retried once after a pause. */
export const FINNHUB_CONCURRENCY = 4
export const FINNHUB_RETRY_MS = 1500

/** Runs at most `n` tasks at a time. */
export function gate(n: number) {
  let active = 0
  const waiting: (() => void)[] = []
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>(resolve => waiting.push(resolve))
    active++
    try { return await task() } finally { active--; waiting.shift()?.() }
  }
}

export interface FallbackOptions {
  /** Limits concurrent Finnhub calls (shared by every symbol of one request). */
  finnhubGate?: ReturnType<typeof gate>
  /** Pause before the one retry after a Finnhub 429. */
  sleep?: (ms: number) => Promise<void>
}
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/** One symbol: FMP, then Finnhub when FMP gave no price. With neither priced, FMP's error is kept (plus Finnhub's). */
export async function quoteWithFallback(sym: string, keys: { fmp?: string; finnhub?: string }, fetcher: typeof fetch = fetch, o: FallbackOptions = {}): Promise<QuoteOut> {
  const first = keys.fmp ? await fmpQuote(sym, keys.fmp, fetcher) : null
  if (first && priced(first)) return first
  if (!keys.finnhub) return first ?? { symbol: sym, error: 'no market-data key' }
  const fhKey = keys.finnhub
  const run = o.finnhubGate ?? (<T>(task: () => Promise<T>) => task())
  let second = await run(() => finnhubQuote(sym, fhKey, fetcher))
  if (second.error === 'Finnhub 429') {
    await (o.sleep ?? pause)(FINNHUB_RETRY_MS)
    second = await run(() => finnhubQuote(sym, fhKey, fetcher))
  }
  if (priced(second)) return second
  return first ? { symbol: sym, error: `${first.error ?? 'no price'}; ${second.error}` } : second
}

/** Every symbol of one request: FMP calls in parallel, Finnhub fallbacks at most FINNHUB_CONCURRENCY at a time. */
export function quotesWithFallback(symbols: string[], keys: { fmp?: string; finnhub?: string }, fetcher: typeof fetch = fetch, o: Omit<FallbackOptions, 'finnhubGate'> = {}): Promise<QuoteOut[]> {
  const finnhubGate = gate(FINNHUB_CONCURRENCY)
  return Promise.all(symbols.map(sym => quoteWithFallback(sym, keys, fetcher, { ...o, finnhubGate })))
}
