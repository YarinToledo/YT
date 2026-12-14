// New SEC filings of the long-term holdings (mode 'filings', cron): which 10-K, 10-Q, 8-K, 20-F and 6-K filings in the
// company's EDGAR submissions are new since the last run, and the Telegram message listing them.
// Pure: no Deno, no fetch, no wall clock. index.ts reads the holdings and CIKs, fetches submissionsUrl (sources.ts, a
// fixed SEC URL), stores the accession numbers already sent in lt_filings_seen and sends the message.
// It reports that a filing exists; it does not read or judge it. Not a recommendation.
import { esc } from '../_shared/scan/planAlerts.ts'

/** Forms that are reported (amendments too). */
export const FORMS: readonly string[] = ['10-K', '10-K/A', '10-Q', '10-Q/A', '8-K', '8-K/A', '20-F', '20-F/A', '6-K', '6-K/A']
/** SEC answered with a rate limit (429) or a block (403): stop the run's requests, as the facts job does. */
export const secLimited = (status: number) => status === 429 || status === 403

/** Filings older than this many days are never sent: the first run, or a long pause, does not flood the chat. */
export const LOOKBACK_DAYS = 3
/** Spacing of this job's SEC calls: at most ~3.3 a second, so even with a facts run (up to 100 s, SEC_GAP_MS) still
 * going at :07 or :37 the two stay under SEC's 10 a second. 25 companies take about 7.5 s. */
export const FILINGS_SEC_GAP_MS = 300
/** Holdings checked per run (SEC calls are spaced FILINGS_SEC_GAP_MS apart). */
export const MAX_COMPANIES = 25
/** A submissions JSON over this many characters is skipped (the Edge CPU limit). */
export const SUBMISSIONS_MAX_CHARS = 4_000_000
/** Rows in lt_filings_seen are deleted after this many days. */
export const SEEN_KEEP_DAYS = 180

/** 8-K items worth naming (Form 8-K instructions). */
export const ITEM_HE: Readonly<Record<string, string>> = {
  '1.01': 'הסכם מהותי', '1.03': 'פשיטת רגל', '2.01': 'רכישה או מכירה של נכסים', '2.02': 'תוצאות כספיות', '2.05': 'עלויות ארגון מחדש',
  '2.06': 'ירידת ערך', '3.01': 'הודעה על מחיקה מהמסחר', '4.02': 'אין להסתמך על דוחות קודמים', '5.02': 'שינוי בהנהלה או בדירקטוריון',
  '7.01': 'Regulation FD', '8.01': 'אירועים אחרים',
}

export interface Filing { accession: string; form: string; filed: string; doc: string | null; items: string[] }

const ACCN = /^\d{10}-\d{2}-\d{6}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const DOC = /^[A-Za-z0-9._\-]{1,120}$/

/** filings.recent of a submissions JSON, as rows of the reported forms; malformed entries are skipped. */
export function parseRecent(json: unknown): Filing[] {
  const r = (json as { filings?: { recent?: Record<string, unknown> } } | null)?.filings?.recent
  if (!r || typeof r !== 'object') return []
  const col = (k: string) => (Array.isArray(r[k]) ? (r[k] as unknown[]) : [])
  const acc = col('accessionNumber'), form = col('form'), filed = col('filingDate'), doc = col('primaryDocument'), items = col('items')
  const out: Filing[] = []
  for (let i = 0; i < acc.length; i++) {
    const a = acc[i], f = form[i], d = filed[i]
    if (typeof a !== 'string' || !ACCN.test(a) || typeof f !== 'string' || !FORMS.includes(f) || typeof d !== 'string' || !DATE.test(d)) continue
    const p = doc[i]
    const it = typeof items[i] === 'string' ? (items[i] as string).split(',').map(s => s.trim()).filter(s => /^\d\.\d{2}$/.test(s)) : []
    out.push({ accession: a, form: f, filed: d, doc: typeof p === 'string' && DOC.test(p) ? p : null, items: it })
  }
  return out
}

const dayMinus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)

/** Filings filed within LOOKBACK_DAYS of `today` whose accession is not in `seen`, oldest first. */
export function newFilings(all: readonly Filing[], seen: ReadonlySet<string>, today: string): Filing[] {
  const since = dayMinus(today, LOOKBACK_DAYS)
  return all.filter(f => f.filed >= since && f.filed <= today && !seen.has(f.accession)).sort((a, b) => (a.filed < b.filed ? -1 : a.filed > b.filed ? 1 : 0))
}

/** The filing's page on EDGAR (the primary document when known, else the filing index). Built from checked parts. */
export function filingUrl(cik: string, f: Filing): string {
  const folder = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${f.accession.replace(/-/g, '')}`
  return f.doc ? `${folder}/${f.doc}` : `${folder}/${f.accession}-index.htm`
}

export interface FoundFiling extends Filing { symbol: string; cik: string }

/** lt_filings_seen rows. */
export const seenRows = (xs: readonly FoundFiling[]) => xs.map(f => ({ accession: f.accession, cik: f.cik, symbol: f.symbol, form: f.form, filed: f.filed }))
/** The date before which lt_filings_seen rows are deleted. */
export const seenCutoff = (today: string) => dayMinus(today, SEEN_KEEP_DAYS)

/** One Telegram message (HTML) for the new filings, or none. */
export function filingsMessage(xs: readonly FoundFiling[]): string[] {
  if (!xs.length) return []
  const lines = xs.map(f => {
    const items = f.items.map(i => ITEM_HE[i] ? `${i} ${ITEM_HE[i]}` : i).join(', ')
    return `• <b>${esc(f.symbol)}</b> · ${esc(f.form)} · ${f.filed}${items ? ` · ${esc(items)}` : ''}\n  <a href="${esc(filingUrl(f.cik, f))}">EDGAR</a>`
  })
  return [`📄 <b>TOLEDO TRADING TEAM</b>: דיווח חדש ל־SEC על מניה שאתה מחזיק לטווח ארוך\n${lines.join('\n')}\n\nזו הודעה שהדיווח פורסם, לא ניתוח שלו ולא המלצה.`]
}
