// The market-data facts route (backend PR #138): price, EPS, sector and size for up to eight symbols
// per request, in place of a full snapshot per symbol. Pure helpers; the request itself is in ltApi.

import type { SnapFacts } from './ltApi'

/** The server refuses more than this many symbols in one request. */
export const FACTS_PER_REQUEST = 8
const SYMBOL = /^[A-Z0-9.\-]{1,12}$/

/** Upper-cased, de-duplicated, valid symbols, in requests of at most FACTS_PER_REQUEST. */
export function factsChunks(symbols: string[]): string[][] {
  const seen = new Set<string>()
  for (const raw of symbols) {
    const s = raw.trim().toUpperCase()
    if (SYMBOL.test(s)) seen.add(s)
  }
  const all = [...seen], out: string[][] = []
  for (let i = 0; i < all.length; i += FACTS_PER_REQUEST) out.push(all.slice(i, i + FACTS_PER_REQUEST))
  return out
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

/** The facts by symbol, or null when the reply has no facts object (a server without the route). */
export function parseFactsReply(data: unknown): Record<string, SnapFacts> | null {
  const facts = (data as { facts?: unknown } | null)?.facts
  if (!facts || typeof facts !== 'object' || Array.isArray(facts)) return null
  const out: Record<string, SnapFacts> = {}
  for (const [sym, v] of Object.entries(facts as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue
    const f = v as Record<string, unknown>
    out[sym.toUpperCase()] = {
      name: str(f.name), price: num(f.price), eps: num(f.eps), epsYear: str(f.epsYear),
      sector: str(f.sector), cap: num(f.cap), at: str(f.at) ?? new Date().toISOString(),
    }
  }
  return out
}
