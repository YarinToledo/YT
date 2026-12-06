/** View model for the top of "התיק שלי" (UX review §5 א): the source line, the one-panel header, the long-term /
 * short-term split and the "needs attention" strip.
 *
 * Pure. It only composes outputs that already exist: portfolioSnapshot (portfolio.ts), the net deposited capital
 * (calc.ts contributedCapital, as the store's `capital`), the quotes the screen fetched (market.ts fetchQuotes), the
 * long-term plan's AllocModel basePct ('allocModel' pref, the same value /long-term edits) and the SystemStatus model. No
 * financial formula is changed or re-derived here: the only new numbers are display sums and differences of existing
 * outputs (realized + unrealized, a percent of the net deposited capital, actual minus target share points).
 *
 * Text is English i18n keys plus vars, as in systemStatus.ts. Numbers in vars stay raw; the components format them. */
import type { Trade } from './types'
import type { Quote } from './market'
import { portfolioSnapshot } from './portfolio'
import type { Line, SystemStatusModel } from './systemStatus'
import type { IbkrPrice } from './ibkrPrices'
import { staleExchangeDay } from './quoteTime'

export type PortfolioSnapshot = ReturnType<typeof portfolioSnapshot>

/** Quote lifetime used by portfolioSnapshot (portfolio.ts: `now - q.at <= 15 * 60000`). Mirrored for display only. */
export const QUOTE_VALID_MIN = 15
/** Display threshold for "price close to a recorded stop / target": within 2% of the price. Not an alert rule. */
export const ATTENTION_THRESHOLD = 0.02
/** Shown when no long-term plan is saved. */
export const DEFAULT_TARGET = Object.freeze({ longPct: 75, shortPct: 25 })

// ------------------------------------------------------------------------------------------------ per-symbol quote

export type QuoteProblem = 'no-quote' | 'no-price' | 'expired' | 'future' | 'old-exchange'
export interface QuoteCheck { price: number | null; at: number | null; problem: QuoteProblem | null }

/** The same validity rule as portfolioSnapshot, with the reason a price is not usable (for "אין מחיר" + why). A price
 * retrieved just now that last traded before the latest session (halted, delisted, a stuck feed) is 'old-exchange'. */
export function checkQuote(q: (Quote & { at?: number }) | undefined, now: number): QuoteCheck {
  if (!q) return { price: null, at: null, problem: 'no-quote' }
  const at = typeof q.at === 'number' && Number.isFinite(q.at) ? q.at : null
  if (q.price == null || !Number.isFinite(q.price) || q.price <= 0 || at == null) return { price: null, at, problem: 'no-price' }
  if (at > now) return { price: null, at, problem: 'future' }
  if (now - at > QUOTE_VALID_MIN * 60_000) return { price: null, at, problem: 'expired' }
  if (staleExchangeDay(q, now) != null) return { price: null, at, problem: 'old-exchange' }
  return { price: q.price, at, problem: null }
}

export const QUOTE_PROBLEM_KEYS: Readonly<Record<QuoteProblem, string>> = Object.freeze({
  'no-quote': 'No price: not retrieved yet',
  'no-price': 'No price: the price service returned none for this symbol',
  expired: 'No price: the price expired (valid {min} min)',
  future: 'No price: the price time is later than this device clock',
  'old-exchange': 'No price: the last trade is from an earlier session',
})

// ------------------------------------------------------------------------------------------------ model types

export type ReasonCode = 'shorts' | 'demo' | 'loading' | 'expired' | 'failed' | 'missing'
export interface Reason { code: ReasonCode; symbols?: string[] }
/** A number, or null with the reason it is missing (never a bare "—"). */
export interface Amount { value: number | null; reason: Reason | null }

export const REASON_KEYS: Readonly<Record<ReasonCode, string>> = Object.freeze({
  shorts: 'Not shown: open short sales are not valued on this screen.',
  demo: 'Not shown: the demo has no market prices.',
  loading: 'Loading prices…',
  expired: 'Prices expired. Refresh to update.',
  failed: 'Prices could not be loaded. Refresh to try again.',
  missing: 'No price for {symbols}.',
})

export type QuotesState = 'demo' | 'none' | 'loading' | 'expired' | 'failed' | 'partial' | 'fresh'
export interface QuotesView {
  /** 'FMP + Finnhub' when at least one held symbol is priced by the Finnhub fallback. */
  source: 'FMP' | 'FMP + Finnhub' | 'demo'
  state: QuotesState
  /** Oldest retrieval time (epoch ms) among the held symbols' prices: the time the whole valuation depends on. This is
   * when the app fetched the price, not the exchange time (FMP's timestamp is not kept, review §4.5). */
  fetchedAt: number | null
  validMin: number
  expired: boolean
  /** Held symbols with no usable price for a reason other than expiry. */
  missing: string[]
  /** The last quote request failed. When every held symbol still has a valid earlier price the state stays 'fresh' /
   * 'partial' (the shown value uses those prices) and this flag adds "the last refresh failed" to the source line. */
  refreshFailed: boolean
  /** Held symbols priced from IBKR because FMP gave no price (ibkrPrices.ts), with their data time; by symbol. */
  ibkr: IbkrPrice[]
  /** Held symbols with a usable FMP price. `fetchedAt` is the oldest of their retrieval times. */
  fmpPriced: number
  /** The clock the view was built for (tells a delayed bar of today from one of an earlier session). */
  now: number
}

export interface Sleeve {
  value: number
  /** Share of the open long holdings (portfolioSnapshot buckets), not of total equity. */
  pctOfHoldings: number | null
}
export interface TargetSleeve extends Sleeve {
  targetPct: number
  /** Actual minus target, in percentage points; null when there are no holdings. */
  vsTargetPts: number | null
}
export interface SleevesView {
  /** LONG_TERM horizon holdings. */
  long: TargetSleeve
  /** SHORT_TERM horizon holdings (short-term trading sleeve, not short sales). */
  short: TargetSleeve
  unclassified: Sleeve
  cash: Amount
  /** 'value' = latest prices; 'cost' = entry cost for every holding because a price is missing (portfolio.ts). */
  basis: 'value' | 'cost'
  holdingsTotal: number
  hasHoldings: boolean
  target: { longPct: number; shortPct: number; source: 'model' | 'default' }
}

export type AttentionKind = 'quotes-expired' | 'worker-silent' | 'stop-reached' | 'near-stop' | 'target-reached' | 'near-target' | 'no-horizon'
export interface AttentionItem {
  kind: AttentionKind
  symbol?: string
  key: string
  vars: Record<string, string | number | Line>
  /** The price in a stop / target item is an IBKR fallback (FMP gave none): its data time, so the item names its
   * source (a close is not a live price). `now` is the view's clock (tells a bar of today from an earlier one). */
  ibkr?: { price: IbkrPrice; now: number }
}

export const ATTENTION_KEYS: Readonly<Record<AttentionKind, string>> = Object.freeze({
  'quotes-expired': 'Prices expired, so the value and the stop and target checks are paused. Refresh prices.',
  'worker-silent': 'The service on the computer is not reporting: {status}',
  'stop-reached': '{symbol} at {price} has reached the recorded stop {level}',
  'near-stop': '{symbol} at {price} is {distance} from the recorded stop {level}',
  'target-reached': '{symbol} at {price} has reached the recorded target {level}',
  'near-target': '{symbol} at {price} is {distance} from the recorded target {level}',
  'no-horizon': '{n} holdings without a horizon (long or short term): {symbols}',
})
/** Singular form of the 'no-horizon' item (Hebrew needs its own wording for one holding). */
export const NO_HORIZON_ONE_KEY = '1 holding without a horizon (long or short term): {symbols}'

/** How the net deposited capital is made up, so the header never claims deposits it could not load. */
export interface CapitalBasis {
  /** 'recorded' = deposits/withdrawals loaded and present; 'none' = loaded, none recorded; 'unavailable' = the cash-flow
   * table could not be loaded, so the figure is the starting capital alone. */
  flows: 'recorded' | 'none' | 'unavailable'
  startingCapital: number | null
  /** Net deposited capital minus starting capital (the same difference CashFlowsCard shows); null when unknown. */
  netFlows: number | null
}

export interface PortfolioView {
  value: Amount
  netDeposited: number
  capitalBasis: CapitalBasis
  /** Realized P&L of closed trades with a known exit price (portfolioSnapshot `realized`). */
  realized: number
  /** Closed trades without an exit price: unknown result, left out of `realized` and `marketPnl` (review §4.6). */
  missingExit: Trade[]
  unrealized: Amount
  /** realized + unrealized (equals value − net deposited when there are no open shorts). */
  marketPnl: Amount
  /** marketPnl / netDeposited; null when either is unknown or netDeposited ≤ 0. Not a cash-flow-adjusted return. */
  pnlPctOfNetDeposited: number | null
  quotes: QuotesView
  sleeves: SleevesView
  attention: AttentionItem[]
  /** The portfolioSnapshot the numbers come from (rows per lot, for the holdings list). */
  snapshot: PortfolioSnapshot
}

export interface PortfolioViewInput {
  trades: Trade[]
  /** The store's `capital`: calc.ts contributedCapital (starting capital + net deposits), i.e. the net deposited capital. */
  capital: number
  /** settings.starting_capital; informational only (the net deposited figure is `capital`). */
  startingCapital?: number
  /** store.flowsAvailable: false when the cash-flow table is missing or could not be loaded. Default true. */
  flowsAvailable?: boolean
  /** store.cashFlows.length: how many deposits / withdrawals are recorded. */
  flowCount?: number
  /** The quotes the screen fetched (market.ts fetchQuotes), each with its retrieval time `at`. */
  quotes: Record<string, Quote & { at?: number }>
  now: number
  /** When the screen last fetched; used only when no held quote carries its own `at`. */
  fetchedAt?: number | null
  quotesFailed?: boolean
  /** A quote fetch is in progress. */
  refreshing?: boolean
  /** basePct of the long-term plan's saved AllocModel pref ('allocModel'); null / absent / invalid → default 75/25. */
  targetLongPct?: number | null
  /** systemStatus(...) as the SystemStatus component builds it; null when not available. */
  system: SystemStatusModel | null
  demo: boolean
}

// ------------------------------------------------------------------------------------------------ builders

interface Ctx extends PortfolioViewInput { snapshot: PortfolioSnapshot }

/** Symbols whose price the screen depends on: every open trade (long holdings for the value, and open shorts too, since
 * their recorded stop / target are checked against the price). */
function pricedSymbols(i: Ctx): string[] {
  return [...new Set([...i.snapshot.rows.map(r => r.trade.symbol), ...i.trades.filter(t => t.status === 'OPEN').map(t => t.symbol)])].sort()
}

function quotesView(i: Ctx): QuotesView {
  const symbols = pricedSymbols(i)
  let fetchedAt: number | null = null
  let expired = false
  const missing: string[] = []
  const ibkr: IbkrPrice[] = []
  let fmpPriced = 0
  let finnhub = false
  for (const s of symbols) {
    const q = i.quotes[s]
    const c = checkQuote(q, i.now)
    if (c.problem === 'expired') expired = true
    else if (c.problem) { missing.push(s); continue }
    // An IBKR fallback price is listed with its own data time, not counted as an FMP retrieval.
    if (!c.problem && q?.source === 'IBKR' && q.ibkr) { ibkr.push(q.ibkr); continue }
    if (!c.problem) fmpPriced++
    if (q?.source === 'Finnhub') finnhub = true
    if (c.at != null) fetchedAt = fetchedAt == null ? c.at : Math.min(fetchedAt, c.at)
  }
  if (fetchedAt == null && symbols.length && !missing.length && !expired && !ibkr.length && i.fetchedAt != null) fetchedAt = i.fetchedAt
  // A failed refresh only matters as the state when it left a held symbol without a price; otherwise the earlier,
  // still-valid prices are what the value uses, and the source line keeps their retrieval time.
  const state: QuotesState = i.demo ? 'demo'
    : symbols.length === 0 ? 'none'
      : i.refreshing ? 'loading'
        : expired ? 'expired'
          : i.quotesFailed && missing.length ? 'failed'
            : missing.length ? 'partial'
              : 'fresh'
  return { source: i.demo ? 'demo' : finnhub ? 'FMP + Finnhub' : 'FMP', state, fetchedAt, validMin: QUOTE_VALID_MIN, expired, missing, refreshFailed: !i.demo && !!i.quotesFailed, ibkr, fmpPriced, now: i.now }
}

/** Why the priced numbers are missing, in order of what the user can do about it. */
function priceReason(i: Ctx, q: QuotesView): Reason {
  if (i.demo) return { code: 'demo' }
  if (q.state === 'loading') return { code: 'loading' }
  if (q.expired) return { code: 'expired' }
  if (i.quotesFailed) return { code: 'failed' }
  return { code: 'missing', symbols: q.missing }
}

const has = (n: number | null | undefined): n is number => n != null && Number.isFinite(n)

function targetFrom(p: number | null | undefined): SleevesView['target'] {
  // Same bounds as allocation.ts isAllocModel for basePct.
  if (has(p) && p > 0 && p <= 100) return { longPct: p, shortPct: 100 - p, source: 'model' }
  return { ...DEFAULT_TARGET, source: 'default' }
}

function sleevesView(i: Ctx): SleevesView {
  const s = i.snapshot
  const target = targetFrom(i.targetLongPct)
  const [lt, st, un] = s.buckets
  const withTarget = (b: typeof lt, pct: number): TargetSleeve => ({
    value: b.amount, pctOfHoldings: b.share, targetPct: pct,
    vsTargetPts: b.share == null ? null : b.share * 100 - pct,
  })
  return {
    long: withTarget(lt, target.longPct),
    short: withTarget(st, target.shortPct),
    unclassified: { value: un.amount, pctOfHoldings: un.share },
    cash: s.cash != null ? { value: s.cash, reason: null } : { value: null, reason: { code: 'shorts' } },
    basis: s.basis as 'value' | 'cost',
    holdingsTotal: s.invested,
    hasHoldings: s.rows.length > 0,
    target,
  }
}

function attentionItems(i: Ctx, q: QuotesView): AttentionItem[] {
  const out: AttentionItem[] = []
  if (!i.demo && q.expired) out.push({ kind: 'quotes-expired', key: ATTENTION_KEYS['quotes-expired'], vars: {} })

  if (i.system?.kind === 'status') {
    const service = i.system.rows.find(r => r.id === 'service')
    if (service?.mark === 'warn') out.push({ kind: 'worker-silent', key: ATTENTION_KEYS['worker-silent'], vars: { status: service.text } })
  }

  // Price vs the stop and target recorded on each open trade, by the quote the screen already has.
  const levels: AttentionItem[] = []
  const seen = new Set<string>()
  for (const t of i.trades) {
    if (t.status !== 'OPEN') continue
    const quote = i.quotes[t.symbol]
    const { price } = checkQuote(quote, i.now)
    if (price == null) continue
    const ibkr = quote?.source === 'IBKR' && quote.ibkr ? { ibkr: { price: quote.ibkr, now: i.now } } : {}
    const long = t.direction === 'LONG'
    const check = (level: number | null | undefined, side: 'stop' | 'target') => {
      if (!has(level) || level <= 0) return
      // Distance the price still has to move to reach the level, as a share of the price.
      const toGo = (side === 'stop' ? (long ? price - level : level - price) : (long ? level - price : price - level)) / price
      const kind: AttentionKind | null = toGo <= 0 ? (side === 'stop' ? 'stop-reached' : 'target-reached')
        : toGo <= ATTENTION_THRESHOLD ? (side === 'stop' ? 'near-stop' : 'near-target') : null
      if (!kind) return
      const id = `${kind}|${t.symbol}|${t.direction}|${level}`
      if (seen.has(id)) return
      seen.add(id)
      levels.push({ kind, symbol: t.symbol, key: ATTENTION_KEYS[kind], vars: { symbol: t.symbol, price, level, distance: Math.max(0, toGo) }, ...ibkr })
    }
    check(t.stop_loss, 'stop')
    check(t.take_profit, 'target')
  }
  const order: AttentionKind[] = ['stop-reached', 'near-stop', 'target-reached', 'near-target']
  levels.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || (a.symbol ?? '').localeCompare(b.symbol ?? ''))
  out.push(...levels)

  const noHorizon = [...new Set(i.snapshot.rows.filter(r => (r.trade.investment_horizon ?? null) === null).map(r => r.trade.symbol))].sort()
  if (noHorizon.length) out.push({ kind: 'no-horizon', key: noHorizon.length === 1 ? NO_HORIZON_ONE_KEY : ATTENTION_KEYS['no-horizon'], vars: { n: noHorizon.length, symbols: noHorizon.join(', ') } })
  return out
}

/** Builds the view from the screen's inputs. The snapshot is the same portfolioSnapshot call the screen made before
 * (net deposited capital as the base, the fetched quotes, `now`). */
export function buildPortfolioView(input: PortfolioViewInput): PortfolioView {
  const s = portfolioSnapshot(input.trades, input.capital, input.quotes, input.now)
  const i: Ctx = { ...input, snapshot: s }
  const q = quotesView(i)
  const shorts: Reason = { code: 'shorts' }
  const value: Amount = has(s.equity) ? { value: s.equity, reason: null }
    : { value: null, reason: s.hasShorts ? shorts : priceReason(i, q) }
  // With open shorts the snapshot's unrealized covers the long holdings only, so it is not the account's figure.
  const unrealized: Amount = s.hasShorts ? { value: null, reason: shorts }
    : has(s.unrealized) ? { value: s.unrealized, reason: null } : { value: null, reason: priceReason(i, q) }
  const marketPnl: Amount = unrealized.value == null ? { value: null, reason: unrealized.reason }
    : { value: s.realized + unrealized.value, reason: null }
  const pnlPctOfNetDeposited = marketPnl.value != null && i.capital > 0 ? marketPnl.value / i.capital : null
  const startingCapital = has(i.startingCapital) ? i.startingCapital : null
  const capitalBasis: CapitalBasis = {
    flows: i.flowsAvailable === false ? 'unavailable' : (i.flowCount ?? 0) > 0 ? 'recorded' : 'none',
    startingCapital,
    netFlows: startingCapital == null ? null : i.capital - startingCapital,
  }
  return {
    value, netDeposited: i.capital, capitalBasis, realized: s.realized, missingExit: s.missingExit, unrealized, marketPnl, pnlPctOfNetDeposited,
    quotes: q, sleeves: sleevesView(i), attention: attentionItems(i, q), snapshot: s,
  }
}

/** Every key this module emits (for Hebrew coverage). */
export const PORTFOLIO_VIEW_KEYS: readonly string[] = Object.freeze([
  ...Object.values(QUOTE_PROBLEM_KEYS), ...Object.values(REASON_KEYS), ...Object.values(ATTENTION_KEYS), NO_HORIZON_ONE_KEY,
])
