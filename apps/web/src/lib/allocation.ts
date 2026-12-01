/** Long-term portfolio model from the diversification lesson, compared with the long-term holdings in the journal.
 * Core index ETFs at fixed weights (QQQ 15%, S&P 500 15%, IWM 10%, SMH 10%), individual stocks from the Top 10
 * list at about 5% each, at most 6–7% in one stock and 2.5–3% in a small cap, spread across sectors.
 * Every number is editable; this measures the gap to the user's chosen rules and recommends nothing. */
import type { Trade } from './types'
import { companyKey } from './shareClass'

export interface CoreSlot { symbol: string; pct: number }
export interface AllocModel {
  /** Share of account equity the long-term plan covers (the rest stays for short-term trading and cash). */
  basePct: number
  core: CoreSlot[]
  /** Target weight of each stock from the Top 10 list. */
  stockPct: number
  /** Cap on any single stock. */
  maxStockPct: number
  /** Cap on a small company. */
  smallCapPct: number
  /** Market cap below which a company counts as small (USD). */
  smallCapUnder: number
  /** Cap on one sector across the individual stocks. */
  maxSectorPct: number
  /** Number of single-stock slots (lesson: 10). Optional: models saved before the long-term planner lack it. */
  slots?: number
  /** Weight of a high-conviction stock (lesson: 6–7%; default 6.5). */
  convictionPct?: number
  /** Options sleeve taken out of the single stocks (lesson: optional, 15–20%; default 0). */
  optionsPct?: number
}

export const LESSON_MODEL: AllocModel = {
  basePct: 75,
  core: [{ symbol: 'QQQ', pct: 15 }, { symbol: 'SPY', pct: 15 }, { symbol: 'IWM', pct: 10 }, { symbol: 'SMH', pct: 10 }],
  // Small company: under $1B (risk-diversification@02:54–03:11); saved models keep their own line.
  stockPct: 5, maxStockPct: 7, smallCapPct: 3, smallCapUnder: 1e9, maxSectorPct: 30,
  slots: 10, convictionPct: 6.5, optionsPct: 0,
}

const SYMBOL_RE = /^[A-Z0-9.\-]{1,12}$/
const pctOk = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 100
export function isAllocModel(v: unknown): v is AllocModel {
  const m = v as AllocModel | null
  return !!m && pctOk(m.basePct) && m.basePct > 0 && pctOk(m.stockPct) && pctOk(m.maxStockPct) && pctOk(m.smallCapPct) && pctOk(m.maxSectorPct) &&
    typeof m.smallCapUnder === 'number' && m.smallCapUnder >= 0 && Array.isArray(m.core) && m.core.length <= 12 &&
    m.core.every(c => c && typeof c.symbol === 'string' && SYMBOL_RE.test(c.symbol) && pctOk(c.pct)) &&
    (m.slots === undefined || (Number.isInteger(m.slots) && m.slots >= 0 && m.slots <= 50)) &&
    (m.convictionPct === undefined || pctOk(m.convictionPct)) && (m.optionsPct === undefined || pctOk(m.optionsPct))
}

export interface Held { symbol: string; quantity: number; value: number; price: number | null }

/** Open long positions marked long term, merged per company, valued at the quote when there is one, else at cost. */
export function longTermHoldings(trades: Trade[], prices: Record<string, number | null | undefined>): Map<string, Held> {
  const m = new Map<string, Held>()
  for (const t of trades) {
    if (t.status !== 'OPEN' || t.direction !== 'LONG' || t.investment_horizon !== 'LONG_TERM') continue
    const k = companyKey(t.symbol), price = prices[t.symbol] ?? null
    const h = m.get(k) ?? { symbol: t.symbol, quantity: 0, value: 0, price }
    h.quantity += t.quantity
    h.value += (price ?? t.entry_price) * t.quantity
    m.set(k, h)
  }
  return m
}

export type RowStatus = 'missing' | 'under' | 'ok' | 'over' | 'outside'
export interface PlanRow {
  symbol: string
  kind: 'core' | 'stock' | 'other'
  targetPct: number | null
  target: number | null
  held: number
  heldPct: number
  /** Held minus target, in dollars (negative = below the model). */
  diff: number | null
  /** Approximate shares to reach the target when below it. */
  shares: number | null
  status: RowStatus
  /** Cap that applies to this stock, when it is above it. */
  overCap: number | null
  sector: string | null
  smallCap: boolean
}

export interface Profile { sector: string | null; marketCap: number | null }

export interface PlanInput {
  model: AllocModel
  equity: number
  top10: string[]
  holdings: Map<string, Held>
  prices: Record<string, number | null | undefined>
  profiles?: Record<string, Profile | undefined>
  fractional?: boolean
  /** Share of the base within which a weight counts as on target (0.01 = 1 percentage point). */
  tolerance?: number
  /** Stock slots and their target % of the base (ltPlan.proposeSlots). When set, they replace the Top 10 list at
   * stockPct each. */
  stockTargets?: Record<string, number>
}

export interface Plan {
  base: number
  rows: PlanRow[]
  plannedPct: number
  /** Options sleeve, % of the base (model.optionsPct; not modeled per position). Only with stockTargets: the Top 10 path
   * sizes its stocks at stockPct without room for a sleeve, so it reports 0 there. */
  optionsPct: number
  heldTotal: number
  /** Planned cash / unallocated share of the base after the options sleeve (negative when the model adds up to more
   * than 100%). */
  unplannedPct: number
  sectors: { sector: string; pct: number; over: boolean }[]
  /** Individual stocks whose sector or size is unknown (company data not loaded). */
  unknownProfiles: number
}

export function buildPlan(p: PlanInput): Plan {
  const { model } = p
  const tol = p.tolerance ?? 0.01
  const base = Math.max(0, p.equity) * model.basePct / 100
  const coreKeys = new Set(model.core.map(c => companyKey(c.symbol)))
  const prof = (s: string) => p.profiles?.[s] ?? p.profiles?.[companyKey(s)]
  const isSmall = (s: string) => { const mc = prof(s)?.marketCap; return mc != null && mc > 0 && mc < model.smallCapUnder }
  const used = new Set<string>()

  const row = (symbol: string, kind: PlanRow['kind'], targetPct: number | null): PlanRow => {
    const k = companyKey(symbol); used.add(k)
    const h = p.holdings.get(k)
    const held = h?.value ?? 0
    const heldPct = base > 0 ? held / base : 0
    const target = targetPct == null ? null : base * targetPct / 100
    const diff = target == null ? null : held - target
    const price = h?.price ?? p.prices[symbol] ?? null
    let shares: number | null = null
    if (diff != null && diff < 0 && price && price > 0) { const raw = -diff / price; shares = p.fractional ? Math.round(raw * 100) / 100 : Math.floor(raw) }
    const small = kind !== 'core' && isSmall(symbol)
    const cap = kind === 'core' ? null : small ? model.smallCapPct : model.maxStockPct
    const overCap = cap != null && heldPct > cap / 100 + 1e-9 ? cap : null
    let status: RowStatus
    if (kind === 'other') status = overCap != null ? 'over' : 'outside'
    else if (held <= 0) status = 'missing'
    else if (overCap != null || (target != null && base > 0 && diff! / base > tol)) status = 'over'
    else if (target != null && base > 0 && diff! / base < -tol) status = 'under'
    else status = 'ok'
    return { symbol: h?.symbol ?? symbol, kind, targetPct, target, held, heldPct, diff, shares, status, overCap, sector: prof(symbol)?.sector ?? null, smallCap: small }
  }

  const rows: PlanRow[] = model.core.map(c => row(c.symbol, 'core', c.pct))
  if (p.stockTargets) {
    for (const [s, pct] of Object.entries(p.stockTargets)) {
      if (used.has(companyKey(s)) || coreKeys.has(companyKey(s)) || !Number.isFinite(pct)) continue
      rows.push(row(s, 'stock', pct))
    }
  } else {
    for (const s of p.top10) {
      if (used.has(companyKey(s)) || coreKeys.has(companyKey(s))) continue
      rows.push(row(s, 'stock', isSmall(s) ? Math.min(model.stockPct, model.smallCapPct) : model.stockPct))
    }
  }
  for (const [k, h] of [...p.holdings.entries()].sort((a, b) => b[1].value - a[1].value)) if (!used.has(k)) rows.push(row(h.symbol, 'other', null))

  const plannedPct = rows.reduce((s, r) => s + (r.targetPct ?? 0), 0)
  // A: the options sleeve (risk-diversification@04:34–05:21) is part of the long-term plan, whose slots (proposeSlots) leave
  // room for it. The Top 10 path (Research Desk builder) has no options field and no room for it, so it leaves it out.
  const optionsPct = p.stockTargets ? model.optionsPct ?? 0 : 0
  const stocks = rows.filter(r => r.kind !== 'core' && r.held > 0)
  const bySector = new Map<string, number>()
  for (const r of stocks) if (r.sector) bySector.set(r.sector, (bySector.get(r.sector) ?? 0) + r.heldPct)
  return {
    base, rows, plannedPct, optionsPct,
    heldTotal: rows.reduce((s, r) => s + r.held, 0),
    unplannedPct: 100 - plannedPct - optionsPct,
    sectors: [...bySector.entries()].sort((a, b) => b[1] - a[1]).map(([sector, pct]) => ({ sector, pct, over: pct > model.maxSectorPct / 100 + 1e-9 })),
    unknownProfiles: stocks.filter(r => !prof(r.symbol)).length,
  }
}
