// Fixed source URLs of the long-term function (lt spec §2.5) and the one fetcher that may call them. Nothing here takes a
// URL from a caller: every URL is built from a template below and checked against FIXED before it is fetched.
// No Deno APIs: index.ts passes the User-Agent (secret SEC_USER_AGENT) and fetch, so vitest runs this file.
import { conceptTags } from '../_shared/scan/ltFacts.ts'
import { QQQ_CIK } from '../_shared/scan/ltNport.ts'
import type { SpIndex } from '../_shared/scan/ltWiki.ts'

export const WIKI_URLS: Readonly<Record<SpIndex, string>> = {
  sp500: 'https://en.wikipedia.org/wiki/List_of_S%26P_500_companies',
  sp400: 'https://en.wikipedia.org/wiki/List_of_S%26P_400_companies',
  sp600: 'https://en.wikipedia.org/wiki/List_of_S%26P_600_companies',
}
export const SEC_TICKERS_URL = 'https://www.sec.gov/files/company_tickers_exchange.json'
export const FETCH_TIMEOUT_MS = 8_000
/** SEC asks for at most 10 requests a second; calls are spaced this far apart (spec §2.5). */
export const SEC_GAP_MS = 150

const ACCN_RE = /^\d{10}-\d{2}-\d{6}$/
const CONCEPTS = new Set(conceptTags().map(t => `${t.taxonomy}/${t.tag}`))

/** A SEC CIK as 10 digits; null for anything else. */
export function cik10(cik: string | number | null | undefined): string | null {
  const s = String(cik ?? '').trim()
  return /^\d{1,10}$/.test(s) && Number(s) > 0 ? s.padStart(10, '0') : null
}
const needCik = (cik: string | number) => {
  const c = cik10(cik)
  if (!c) throw new SourceError('Invalid CIK', 'bad_cik', 400)
  return c
}

export const factsUrl = (cik: string | number) => `https://data.sec.gov/api/xbrl/companyfacts/CIK${needCik(cik)}.json`
export const submissionsUrl = (cik: string | number) => `https://data.sec.gov/submissions/CIK${needCik(cik)}.json`
/** Only the tags ltFacts.TAGS reads. */
export function conceptUrl(cik: string | number, taxonomy: string, tag: string): string {
  if (!CONCEPTS.has(`${taxonomy}/${tag}`)) throw new SourceError('Tag not in ltFacts.TAGS', 'bad_tag', 400)
  return `https://data.sec.gov/api/xbrl/companyconcept/CIK${needCik(cik)}/${taxonomy}/${tag}.json`
}
/** QQQ's N-PORT primary document; EDGAR folders use the accession number without dashes. */
export function nportUrl(accn: string): string {
  if (!ACCN_RE.test(accn)) throw new SourceError('Invalid accession number', 'bad_accession', 400)
  return `https://www.sec.gov/Archives/edgar/data/${Number(QQQ_CIK)}/${accn.replace(/-/g, '')}/primary_doc.xml`
}
export const qqqSubmissionsUrl = () => submissionsUrl(QQQ_CIK)

/** Every URL the function may fetch, as patterns of the templates above. */
const FIXED: readonly RegExp[] = [
  /^https:\/\/en\.wikipedia\.org\/wiki\/List_of_S%26P_(500|400|600)_companies$/,
  /^https:\/\/www\.sec\.gov\/files\/company_tickers_exchange\.json$/,
  /^https:\/\/data\.sec\.gov\/api\/xbrl\/companyfacts\/CIK\d{10}\.json$/,
  /^https:\/\/data\.sec\.gov\/api\/xbrl\/companyconcept\/CIK\d{10}\/(us-gaap|ifrs-full|dei)\/[A-Za-z]+\.json$/,
  /^https:\/\/data\.sec\.gov\/submissions\/CIK\d{10}\.json$/,
  /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/1067839\/\d{18}\/primary_doc\.xml$/,
]
export function isFixedUrl(url: string): boolean {
  if (!FIXED.some(r => r.test(url))) return false
  const m = /companyconcept\/CIK\d{10}\/([^/]+)\/([^/]+)\.json$/.exec(url)
  return !m || CONCEPTS.has(`${m[1]}/${m[2]}`)
}
const isSec = (url: string) => /^https:\/\/(www|data)\.sec\.gov\//.test(url)

export class SourceError extends Error {
  constructor(message: string, public key: string, public status = 502) { super(message) }
}

export interface Got {
  status: number
  /** Body text; empty when not OK or too large. */
  text: string
  /** Body characters read (0 when too large by Content-Length). */
  chars: number
  ms: number
  tooLarge: boolean
}

export interface FetcherDeps {
  /** SEC_USER_AGENT; without it nothing is fetched (spec §2.5). */
  userAgent: string | undefined
  fetch?: typeof fetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  timeoutMs?: number
  /** Spacing of SEC calls; default SEC_GAP_MS. */
  secGapMs?: number
}

/** GET one fixed URL: User-Agent from SEC_USER_AGENT, 8 s timeout, redirect 'error', SEC calls SEC_GAP_MS (or secGapMs) apart.
 * A body over maxChars is reported tooLarge and not kept. Network errors and timeouts throw SourceError. */
export function makeFetcher(d: FetcherDeps): (url: string, opts?: { maxChars?: number }) => Promise<Got> {
  const doFetch = d.fetch ?? fetch
  const now = d.now ?? Date.now
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)))
  let lastSec = -Infinity
  return async (url, opts = {}) => {
    if (!d.userAgent || d.userAgent.trim().length < 5) throw new SourceError('SEC_USER_AGENT is not set', 'sec_user_agent_missing', 500)
    if (!isFixedUrl(url)) throw new SourceError('URL is not one of the fixed sources', 'bad_url', 500)
    if (isSec(url)) {
      const wait = lastSec + (d.secGapMs ?? SEC_GAP_MS) - now()
      if (wait > 0) await sleep(wait)
      lastSec = now()
    }
    const t0 = now()
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), d.timeoutMs ?? FETCH_TIMEOUT_MS)
    try {
      const r = await doFetch(url, { headers: { 'User-Agent': d.userAgent, Accept: 'application/json, text/html, application/xml;q=0.9' }, redirect: 'error', signal: ctl.signal })
      const max = opts.maxChars ?? Infinity
      const declared = Number(r.headers.get('content-length') ?? NaN)
      if (!r.ok || declared > max) {
        await r.body?.cancel().catch(() => {})
        return { status: r.status, text: '', chars: 0, ms: now() - t0, tooLarge: r.ok && declared > max }
      }
      const text = await r.text()
      const tooLarge = text.length > max
      return { status: r.status, text: tooLarge ? '' : text, chars: text.length, ms: now() - t0, tooLarge }
    } catch (e) {
      const why = ctl.signal.aborted ? `timed out after ${d.timeoutMs ?? FETCH_TIMEOUT_MS} ms` : String((e as Error)?.message ?? e).slice(0, 120)
      throw new SourceError(`Fetch failed (${new URL(url).host}): ${why}`, 'fetch_failed')
    } finally {
      clearTimeout(timer)
    }
  }
}
