/**
 * Display grouping for the holdings list on "My portfolio".
 *
 * Pure view helper: it composes the per-trade valuation that portfolioSnapshot() already produced
 * (value, gain, price validity, weight basis) and only sums or groups those outputs. No new financial
 * formula lives here, and nothing is written back: the lots stay separate records in the data.
 */
import type { Trade, Direction } from './types'
import type { Quote } from './market'
import type { portfolioSnapshot } from './portfolio'
import { checkQuote } from './portfolioView'
import type { IbkrPrice } from './ibkrPrices'

type Snapshot = ReturnType<typeof portfolioSnapshot>
type SnapshotRow = Snapshot['rows'][number]

/** Why a lot or group has no usable price. 'ok' means the snapshot priced it. */
export type PriceState =
  | 'ok'
  /** A quote exists but is older than the 15-minute validity of the snapshot. */
  | 'expired'
  /** The quote is dated later than this device's clock, so the snapshot does not use it. */
  | 'future'
  /** Retrieved recently, but the price last traded before the latest session (portfolioView.checkQuote 'old-exchange'). */
  | 'old-exchange'
  /** No quote came back for this symbol, or it came back without a price. */
  | 'missing'
  /** The quote request failed. */
  | 'error'
  /** Demo mode: no market prices are fetched. */
  | 'demo'
  /** Open short sales are not valued on this screen (portfolioSnapshot covers open long holdings only). */
  | 'short'

/** A stop/target/horizon shown once for the group when every lot agrees, otherwise per lot in the detail. */
export type SharedField<T> = { kind: 'none' } | { kind: 'same'; value: T } | { kind: 'mixed' }

export interface HoldingLot {
  trade: Trade
  /** The snapshot row for this lot (open long lots only). */
  row: SnapshotRow | null
  /** Lot weight in invested holdings, on the same basis the snapshot uses (value when complete, else cost). */
  weight: number | null
}

export interface HoldingGroup {
  key: string
  symbol: string
  company: string | null
  direction: Direction
  lots: HoldingLot[]
  quantity: number
  /** Quantity-weighted average entry price. */
  avgEntry: number
  /** Sum of recorded fees of the open lots. */
  fees: number
  /** Sum of entry × quantity. */
  cost: number
  /** Last valid price (shared by every lot of the symbol), or null. */
  price: number | null
  /** Retrieval time (epoch ms) of that price, or null. */
  at: number | null
  priceState: PriceState
  /** The price is an IBKR fallback (FMP gave none): its source and data time, for the label. Null for an FMP price. */
  ibkr: IbkrPrice | null
  /** Quote error text when the service returned one for this symbol. */
  quoteError: string | null
  /** Sum of the lots' values; null unless every lot is priced. */
  value: number | null
  /** Sum of the lots' gains (after their recorded fees); null unless every lot is priced. */
  gain: number | null
  /** gain / cost, the same ratio the snapshot uses per lot. */
  gainPct: number | null
  /** Sum of the lots' weights; null for shorts or when nothing is invested. */
  weight: number | null
  /** 'value' when the snapshot priced every holding, 'cost' when it fell back to entry costs. */
  weightBasis: 'value' | 'cost'
  stop: SharedField<number>
  target: SharedField<number>
  horizon: SharedField<'LONG_TERM' | 'SHORT_TERM' | null>
}

export interface HoldingsViewOptions {
  /** The quotes the snapshot was computed from, used only to explain a missing price. */
  quotes?: Record<string, Quote>
  /** The quote request failed. */
  quoteFailed?: boolean
  demo?: boolean
  /** The clock the snapshot used; lets a quote dated in the future be told apart from an expired one. */
  now?: number
}

/** The stop, or null when none is recorded. Long-term lots without a stop are saved with stop_loss null; a value of 0 or
 * less (rows from before the null convention, 196fc99) is read the same way. */
export const recordedStop = (t: Pick<Trade, 'stop_loss'>): number | null =>
  t.stop_loss != null && Number.isFinite(t.stop_loss) && t.stop_loss > 0 ? t.stop_loss : null
export const recordedTarget = (t: Pick<Trade, 'take_profit'>): number | null =>
  t.take_profit != null && Number.isFinite(t.take_profit) && t.take_profit > 0 ? t.take_profit : null

export function sharedField<T>(values: (T | null)[], noneWhenAllNull = true): SharedField<T> {
  if (values.length === 0) return { kind: 'none' }
  const first = values[0]
  if (values.every(v => v === first)) return first == null && noneWhenAllNull ? { kind: 'none' } : { kind: 'same', value: first as T }
  return { kind: 'mixed' }
}

function explain(symbol: string, direction: Direction, opts: HoldingsViewOptions): { state: PriceState; error: string | null } {
  if (direction === 'SHORT') return { state: 'short', error: null }
  if (opts.demo) return { state: 'demo', error: null }
  const q = opts.quotes?.[symbol]
  if (q && q.price != null && Number.isFinite(q.price) && q.price > 0 && q.at != null) {
    // Same validity rule as the snapshot (portfolioView.checkQuote), so the list and the header give the same reason.
    const problem = opts.now != null ? checkQuote(q, opts.now).problem : null
    if (problem === 'future' || problem === 'old-exchange') return { state: problem, error: null }
    return { state: 'expired', error: null }
  }
  if (q?.error) return { state: 'missing', error: q.error }
  if (opts.quoteFailed) return { state: 'error', error: null }
  return { state: 'missing', error: null }
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const time = (t: Trade) => Date.parse(t.opened_at ?? t.created_at) || 0

/**
 * Group the open trades by symbol and side. Long lots take their numbers from the snapshot rows;
 * short lots are listed with no valuation (state 'short'), as the snapshot does not value them.
 */
export function holdingsView(trades: Trade[], snapshot: Snapshot, opts: HoldingsViewOptions = {}): HoldingGroup[] {
  const rowById = new Map(snapshot.rows.map(r => [r.trade.id, r]))
  const weightOf = (r: SnapshotRow | null) =>
    r == null || !(snapshot.invested > 0) ? null : (snapshot.complete ? r.value! : r.cost) / snapshot.invested
  const groups = new Map<string, Trade[]>()
  for (const t of trades) {
    if (t.status !== 'OPEN') continue
    const key = `${t.symbol}:${t.direction}`
    const list = groups.get(key)
    if (list) list.push(t); else groups.set(key, [t])
  }
  const out: HoldingGroup[] = []
  for (const [key, list] of groups) {
    const sorted = [...list].sort((a, b) => time(a) - time(b))
    const lots: HoldingLot[] = sorted.map(trade => {
      const row = trade.direction === 'LONG' ? rowById.get(trade.id) ?? null : null
      return { trade, row, weight: weightOf(row) }
    })
    const { symbol, direction } = sorted[0]
    const quantity = sum(sorted.map(t => t.quantity))
    const cost = sum(sorted.map(t => t.entry_price * t.quantity))
    const rows = lots.map(l => l.row)
    const allValued = rows.length > 0 && rows.every(r => r != null && r.value != null)
    const priced = rows.find(r => r?.price != null) ?? null
    const why = allValued ? { state: 'ok' as const, error: null } : explain(symbol, direction, opts)
    const gain = allValued ? sum(rows.map(r => r!.gain!)) : null
    const weights = lots.map(l => l.weight)
    const q = opts.quotes?.[symbol]
    out.push({
      key, symbol, direction, lots,
      company: sorted.find(t => t.company)?.company ?? null,
      quantity,
      avgEntry: quantity > 0 ? cost / quantity : 0,
      fees: sum(sorted.map(t => t.fees ?? 0)),
      cost,
      price: allValued ? priced!.price : null,
      at: allValued ? priced!.at : null,
      priceState: why.state,
      ibkr: allValued && q?.source === 'IBKR' && q.ibkr ? q.ibkr : null,
      quoteError: why.error,
      value: allValued ? sum(rows.map(r => r!.value!)) : null,
      gain,
      gainPct: gain == null || cost <= 0 ? null : gain / cost,
      weight: weights.every(w => w != null) ? sum(weights as number[]) : null,
      weightBasis: snapshot.complete ? 'value' : 'cost',
      stop: sharedField(sorted.map(recordedStop)),
      target: sharedField(sorted.map(recordedTarget)),
      horizon: sharedField(sorted.map(t => t.investment_horizon ?? null), false),
    })
  }
  // Largest holdings first on the same basis as the weight column: market value when the snapshot priced every holding,
  // entry cost for every holding when it fell back to cost (never value for some and cost for others). Shorts after
  // longs (they have no value here, so by cost); then by symbol.
  const size = (g: HoldingGroup) => (snapshot.complete && g.value != null ? g.value : g.cost)
  return out.sort((a, b) =>
    (a.direction === b.direction ? 0 : a.direction === 'LONG' ? -1 : 1) ||
    size(b) - size(a) ||
    a.symbol.localeCompare(b.symbol))
}
