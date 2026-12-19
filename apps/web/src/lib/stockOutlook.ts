import { isDemo, supabase } from './data'
import { assess, positive, type Draft, type Policy } from './research/engine'
export type EntryMarket = {symbol:string; profile:{currency?:string|null}|null;bars:ReadonlyArray<{date:string;close:number}>}
import type { StockOutlook } from './outlookTypes'
export type { StockOutlook }

const HOUR = 3600_000, DAY = 24 * HOUR
const cache = new Map<string, { until: number; value: Promise<StockOutlook> }>()

/** Dedupe StrictMode mounts and rapid route changes. Never cache a transport error. */
export function fetchStockOutlook(symbol: string) {
  if (isDemo || !supabase) return Promise.reject(new Error('Unavailable'))
  const hit = cache.get(symbol)
  if (hit && hit.until > Date.now()) return hit.value
  const value = supabase.functions.invoke<StockOutlook>('market-data', { body: { outlook: symbol } })
    .then(({ data, error }) => {
      if (error || !data?.analysts || !data.company) throw new Error('Unavailable')
      if (data.analysts.state === 'unavailable' || data.company.state === 'unavailable') cache.delete(symbol)
      return data
    }).catch(e => { cache.delete(symbol); throw e })
  if (cache.size >= 30) cache.delete(cache.keys().next().value!)
  cache.set(symbol, { value, until: Date.now() + HOUR })
  return value
}

export type EntryCheck =
  | { status: 'missing' }
  | { status: 'terms-missing' | 'wait' | 'review'; close: number; day: string; threshold: number; currency: string }

/** Decision support only: analyst ratings never choose an entry. Compare a dated close with the owner's
 * saved conservative fair value, with no new buffer assumed by the app. Even a match warrants review. */
export function entryCheck(draft: Draft | null, policy: Policy | null, market: EntryMarket | null, now = Date.now()): EntryCheck {
  const bar = market?.bars[(market?.bars.length ?? 0) - 1]
  const currency = market?.profile?.currency?.toUpperCase()
  const dayMs = Date.parse((bar?.date ?? '').slice(0, 10))
  const draftDay = Date.parse(draft?.asOf ?? '')
  const bear = positive(draft?.bear), base = positive(draft?.base), bull = positive(draft?.bull)
  // Research draft values are denominated in USD; don't compare other reported currencies.
  if (!draft || draft.isDemo || draft.mode !== 'investment' || draft.ticker.toUpperCase() !== market?.symbol ||
      !policy || !bear || !base || !bull || bear > base || base > bull || !draft.valuationNotes?.trim() ||
      !bar || !Number.isFinite(bar.close) || bar.close <= 0 || currency !== 'USD' ||
      !(now - dayMs >= 0 && now - dayMs <= 5 * DAY) || !(now - draftDay >= 0 && now - draftDay <= 90 * DAY)) return { status: 'missing' }

  const basis = { close: bar.close, day: bar.date.slice(0, 10), threshold: bear, currency }
  if (bar.close > bear) return { status: 'wait', ...basis }
  if (!assess(draft, policy, now).complete) return { status: 'terms-missing', ...basis }
  return { status: 'review', ...basis }
}
