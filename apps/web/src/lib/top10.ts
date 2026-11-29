/** "Top 10" annual review from the index lesson: hold the ten largest Nasdaq-100 (QQQ) weights for a calendar year,
 * then at the start of the next year replace names that left the ten. The list is entered by the user from a holdings
 * page; nothing here recommends a purchase. */
import type { Trade } from './types'

export interface Top10List { symbols: string[]; asOf: string }

const SYMBOL_RE = /^[A-Z0-9.\-]{1,12}$/
/** Share classes of one company count as one name (the lesson keeps only one of GOOGL/GOOG). */
const SAME_COMPANY: Record<string, string> = { GOOG: 'GOOGL', 'BRK.A': 'BRK.B', 'BRK-A': 'BRK.B', 'BRK-B': 'BRK.B', FOX: 'FOXA', NWS: 'NWSA' }
export const companyKey = (s: string) => SAME_COMPANY[s] ?? s

/** Parse a pasted list (commas, spaces or new lines). Returns the symbols or an error message key. */
export function parseTop10(text: string): { symbols: string[]; error: string | null; vars?: Record<string, string> } {
  const raw = text.toUpperCase().split(/[\s,;]+/).map(s => s.trim()).filter(Boolean)
  const bad = raw.filter(s => !SYMBOL_RE.test(s))
  if (bad.length) return { symbols: [], error: 'Not a valid symbol: {s}', vars: { s: bad[0] } }
  const seen = new Set<string>(), symbols: string[] = []
  for (const s of raw) { const k = companyKey(s); if (!seen.has(k)) { seen.add(k); symbols.push(s) } }
  if (!symbols.length) return { symbols, error: 'Enter at least one symbol.' }
  if (symbols.length > 10) return { symbols: [], error: 'Enter at most 10 symbols.' }
  return { symbols, error: null }
}

/** Compare the list with open long holdings. Only holdings marked long term count as the strategy's portfolio. */
export function compareTop10(list: string[], trades: Trade[]) {
  const open = trades.filter(t => t.status === 'OPEN' && t.direction === 'LONG')
  const longTerm = new Set(open.filter(t => t.investment_horizon === 'LONG_TERM').map(t => companyKey(t.symbol)))
  const anyHorizon = new Set(open.map(t => companyKey(t.symbol)))
  const keys = list.map(companyKey), inList = new Set(keys)
  return {
    held: list.filter(s => longTerm.has(companyKey(s))),
    /** In the list and held, but not marked long term. */
    otherHorizon: list.filter(s => !longTerm.has(companyKey(s)) && anyHorizon.has(companyKey(s))),
    notHeld: list.filter(s => !anyHorizon.has(companyKey(s))),
    /** Long-term holdings that are not in the current list (candidates for the annual review). */
    outside: [...new Set(open.filter(t => t.investment_horizon === 'LONG_TERM' && !inList.has(companyKey(t.symbol))).map(t => t.symbol))].sort(),
  }
}

/** The lesson refreshes the list once a year, at the start of the year. Due when the list is from an earlier year. */
export function reviewDue(asOf: string, now = new Date()): boolean {
  const y = Number(asOf.slice(0, 4))
  return !Number.isFinite(y) || y < now.getFullYear()
}

const KEY = 'tradepilot-top10'
export function loadTop10(): Top10List | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (v && Array.isArray(v.symbols) && v.symbols.every((s: unknown) => typeof s === 'string' && SYMBOL_RE.test(s)) &&
      typeof v.asOf === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.asOf)) return { symbols: v.symbols.slice(0, 10), asOf: v.asOf }
  } catch { /* private mode or bad data */ }
  return null
}
export function saveTop10(v: Top10List | null) {
  try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY) } catch { /* private mode */ }
}
