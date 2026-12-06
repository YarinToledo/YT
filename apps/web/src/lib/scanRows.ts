import { validLevels } from './resultView'
import type { StrategyHit, StrategyId } from './strategyScan'

/** One stock in the compact strategy list: every strategy it was checked against, best first. */
export interface ScanRow {
  symbol: string
  name: string | null
  /** The stock's hits, passing ones first, then in the strategy order. */
  hits: StrategyHit[]
  /** Strategies whose conditions are all met. */
  passing: StrategyId[]
  /** The first passing hit that has a valid level set (the levels shown in the row), or null. */
  lead: StrategyHit | null
}

/** Groups strategy hits into one row per stock. Rows with more passing strategies come first; near misses only
 * (no passing strategy) go last. Ties keep the strategy order of the best hit, then the symbol. */
export function groupBySymbol(hits: readonly StrategyHit[], order: readonly StrategyId[]): ScanRow[] {
  const rank = (s: StrategyId) => { const i = order.indexOf(s); return i < 0 ? order.length : i }
  const by = new Map<string, StrategyHit[]>()
  for (const h of hits) {
    const list = by.get(h.symbol)
    if (list) list.push(h)
    else by.set(h.symbol, [h])
  }
  const rows: ScanRow[] = [...by.entries()].map(([symbol, list]) => {
    const sorted = [...list].sort((a, b) => Number(b.pass) - Number(a.pass) || rank(a.strategy) - rank(b.strategy))
    return {
      symbol,
      name: sorted.find(h => h.name)?.name ?? null,
      hits: sorted,
      passing: sorted.filter(h => h.pass).map(h => h.strategy),
      lead: sorted.find(h => h.pass && validLevels(h.levels)) ?? null,
    }
  })
  return rows.sort((a, b) =>
    b.passing.length - a.passing.length
    || rank(a.hits[0].strategy) - rank(b.hits[0].strategy)
    || a.symbol.localeCompare(b.symbol))
}
