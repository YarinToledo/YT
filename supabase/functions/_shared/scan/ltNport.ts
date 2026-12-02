// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** QQQ holdings from the trust's newest N-PORT-P filing (final spec v1 §3.2), for the Top-10 suggestion and the
 * priority-0 extras. Pure (synced to Deno): the caller fetches the fixed SEC URLs of spec §2.5 and passes the text in.
 * Weights are percent units as filed (0.19 means 0.19% of net assets). Names that do not match exactly one SEC
 * company are listed as unmatched, never guessed. */
import { companyKey } from './shareClass.ts'
import { decodeEntities, type SecTicker } from './ltWiki.ts'

export const QQQ_CIK = '0001067839'
const ACCN_RE = /^\d{10}-\d{2}-\d{6}$/
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

export interface NportHolding {
  name: string
  title: string
  cusip: string | null
  balance: number | null
  units: string | null
  valUSD: number | null
  pctVal: number | null
  /** EC = equity common; STIV, DE … are cash vehicles and futures. */
  assetCat: string | null
}
export interface NportParse { asOf: string | null; fund: string | null; holdings: NportHolding[] }

const tagText = (xml: string, tag: string): string | null => {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml)
  return m ? decodeEntities(m[1]).trim() : null
}
const num = (s: string | null): number | null => {
  if (s === null || s === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}
const na = (s: string | null) => (s && s !== 'N/A' ? s : null)

/** primary_doc.xml of an NPORT-P filing → holdings (`asOf` = repPdDate, the date the holdings are reported for). */
export function parseNport(xml: string): NportParse {
  const asOf = tagText(xml, 'repPdDate')
  const holdings: NportHolding[] = []
  for (const m of xml.matchAll(/<invstOrSec>([\s\S]*?)<\/invstOrSec>/g)) {
    const b = m[1]
    const title = tagText(b, 'title') ?? ''
    holdings.push({
      name: na(tagText(b, 'name')) ?? title, title, cusip: na(tagText(b, 'cusip')),
      balance: num(tagText(b, 'balance')), units: tagText(b, 'units'), valUSD: num(tagText(b, 'valUSD')),
      pctVal: num(tagText(b, 'pctVal')), assetCat: tagText(b, 'assetCat'),
    })
  }
  return { asOf: asOf && DAY_RE.test(asOf) ? asOf : null, fund: tagText(xml, 'seriesName') ?? tagText(xml, 'regName'), holdings }
}

/** The newest NPORT-P in a submissions JSON (data.sec.gov/submissions/CIK0001067839.json). */
export function newestNport(sub: unknown): { accn: string; filed: string; reportDate: string } | null {
  const r = (sub as { filings?: { recent?: Record<string, unknown> } } | null)?.filings?.recent
  if (!r) return null
  const forms = r.form, accns = r.accessionNumber, filed = r.filingDate, rep = r.reportDate
  if (![forms, accns, filed, rep].every(Array.isArray)) return null
  let best: { accn: string; filed: string; reportDate: string } | null = null
  for (let i = 0; i < (forms as unknown[]).length; i++) {
    const accn = (accns as unknown[])[i], day = (filed as unknown[])[i], report = (rep as unknown[])[i]
    if ((forms as unknown[])[i] !== 'NPORT-P' || typeof accn !== 'string' || !ACCN_RE.test(accn) || typeof day !== 'string' || !DAY_RE.test(day)) continue
    if (!best || day > best.filed) best = { accn, filed: day, reportDate: typeof report === 'string' ? report : '' }
  }
  return best
}

const SUFFIX = new Set(['inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'ltd', 'limited', 'plc', 'the', 'nv'])
/** Lower case, punctuation stripped, legal suffixes, "Class X" and SEC state tags ("/DE", "/MD/") removed:
 * "NVIDIA Corp." and "NVIDIA CORP" → "nvidia"; "COSTCO WHOLESALE CORP /NEW" → "costco wholesale". */
export function normName(name: string): string {
  const words = decodeEntities(name).replace(/\s*\/.*$/, '').toLowerCase().replace(/\bn\.\s?v\b\.?/g, ' nv ').replace(/\bclass [a-z]\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
  return words.filter(w => w && !SUFFIX.has(w)).join(' ')
}

export interface NportMatch {
  /** App symbol: the company's first ticker in the SEC file, folded to its company key (GOOG → GOOGL). */
  s: string
  cik: string
  names: string[]
  balance: number | null
  valUSD: number | null
  pctVal: number | null
}

const addNum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b)

/** Equity holdings → SEC companies by normName; several classes of one company merge into one row (Alphabet A + C).
 * Sorted by value, largest first. */
export function matchHoldings(holdings: NportHolding[], tickers: SecTicker[]): { matched: NportMatch[]; unmatched: string[] } {
  const byName = new Map<string, Map<string, string>>()
  for (const t of tickers) {
    const k = normName(t.name)
    if (!k) continue
    const ciks = byName.get(k) ?? new Map<string, string>()
    if (!ciks.has(t.cik)) ciks.set(t.cik, companyKey(t.s))
    byName.set(k, ciks)
  }
  const merged = new Map<string, NportMatch>()
  const unmatched: string[] = []
  for (const h of holdings) {
    if (h.assetCat !== 'EC') continue
    const ciks = byName.get(normName(h.name)) ?? byName.get(normName(h.title))
    if (!ciks || ciks.size !== 1) { unmatched.push(h.name); continue }
    const [[cik, s]] = [...ciks]
    const prior = merged.get(cik)
    merged.set(cik, prior
      ? { ...prior, names: [...prior.names, h.name], balance: addNum(prior.balance, h.balance), valUSD: addNum(prior.valUSD, h.valUSD), pctVal: addNum(prior.pctVal, h.pctVal) }
      : { s, cik, names: [h.name], balance: h.balance, valUSD: h.valUSD, pctVal: h.pctVal })
  }
  const matched = [...merged.values()].sort((a, b) => (b.valUSD ?? -1) - (a.valUSD ?? -1))
  return { matched, unmatched }
}

export interface RepricedWeight { s: string; valUSD: number; pct: number; repriced: boolean }

/** Weights within the given rows at today's closes: balance × close where a close is known, else the filed value
 * (`repriced: false`). Rows without either are left out. Sorted by weight. */
export function repriceWeights(rows: NportMatch[], closes: Readonly<Record<string, number>>): RepricedWeight[] {
  const vals = rows.flatMap(r => {
    const c = closes[r.s]
    if (typeof c === 'number' && Number.isFinite(c) && c > 0 && r.balance !== null && r.balance > 0) return [{ s: r.s, valUSD: r.balance * c, repriced: true }]
    return r.valUSD !== null && r.valUSD > 0 ? [{ s: r.s, valUSD: r.valUSD, repriced: false }] : []
  })
  const total = vals.reduce((t, v) => t + v.valUSD, 0)
  return vals.map(v => ({ ...v, pct: total > 0 ? (v.valUSD / total) * 100 : 0 })).sort((a, b) => b.pct - a.pct)
}
