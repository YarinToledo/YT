// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Share classes and ticker spellings for the long-term planner. Pure (synced to Deno): no imports, no clock.
 * App spelling is the dot form used by the Wikipedia S&P tables ('BRK.B'); SEC company_tickers uses a dash ('BRK-B');
 * IBKR contracts use a space ('BRK B').
 * The Top-10 lesson counts the share classes of one company once (GOOGL and GOOG: top10@09:13–09:17). */

const SYMBOL_RE = /^[A-Z0-9.\-]{1,12}$/
/** Upper-case ticker of 1–12 letters, digits, dots or dashes (the app's stored form). */
export const isSymbol = (s: unknown): s is string => typeof s === 'string' && SYMBOL_RE.test(s)

/** Normalise any spelling to the app's dot form: trims, upper-cases, and turns '-', '/' or a space between the base
 * and the class letter into '.'. Footnote marks such as '[1]' are dropped. */
export function toAppSymbol(s: string): string {
  return s.replace(/\[[^\]]*\]/g, '').trim().toUpperCase().replace(/\s+/g, ' ').replace(/[\s/-]/g, '.')
}

/** Class → the class used as the company key. GOOG→GOOGL, BRK.A→BRK.B, FOX→FOXA and NWS→NWSA were already in
 * top10.ts; the rest are the other dual-class names in the S&P 1500 (A: the class in the index is the key). */
export const SAME_COMPANY: Readonly<Record<string, string>> = Object.freeze({
  GOOG: 'GOOGL',
  'BRK.A': 'BRK.B',
  FOX: 'FOXA',
  NWS: 'NWSA',
  UA: 'UAA',
  'BF.A': 'BF.B',
  'HEI.A': 'HEI',
  'LEN.B': 'LEN',
  'MOG.B': 'MOG.A',
  LBRDA: 'LBRDK',
  FWONA: 'FWONK',
  ZG: 'Z',
  'BIO.B': 'BIO',
  'UHAL.B': 'UHAL',
  'GEF.B': 'GEF',
  'CWEN.A': 'CWEN',
})

/** One key per company, whatever the class or spelling: companyKey('GOOG') = companyKey('GOOGL') = 'GOOGL',
 * companyKey('BRK-B') = companyKey('BRK B') = 'BRK.B'. */
export function companyKey(s: string): string {
  const k = toAppSymbol(s)
  return SAME_COMPANY[k] ?? k
}

export const sameCompany = (a: string, b: string) => companyKey(a) === companyKey(b)

/** Wikipedia S&P 500/400/600 'Symbol' cell → app symbol. */
export const wikiToApp = (s: string) => toAppSymbol(s)
/** App symbol → SEC company_tickers spelling ('BRK.B' → 'BRK-B'). */
export const appToSec = (s: string) => toAppSymbol(s).replace(/\./g, '-')
/** SEC company_tickers spelling → app symbol ('BRK-B' → 'BRK.B'). */
export const secToApp = (s: string) => toAppSymbol(s)
/** App symbol → IBKR contract symbol ('BRK.B' → 'BRK B'). */
export const appToIb = (s: string) => toAppSymbol(s).replace(/\./g, ' ')
/** IBKR contract symbol → app symbol ('BRK B' → 'BRK.B'). */
export const ibToApp = (s: string) => toAppSymbol(s)
