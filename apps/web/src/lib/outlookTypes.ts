/** Local copy of the stock-outlook answer shape (the server side, market-data/outlook, goes to backend after qa).
 *  When the server gives no answer, every part is shown as "no data". */
export type Grade = { provider?: 'Finnhub'; period?: string; consensus: string | null; counts: Record<'strongBuy' | 'buy' | 'hold' | 'sell' | 'strongSell', number>; retrieved: string }
export type GuidanceTable = { period: string; rows: { label: string; gaap: string; adjusted: string }[] }
export type Guidance = { filed: string; url: string; excerpt: string | null; reportUrl: string; table?: GuidanceTable | null }
export type OutlookPart<T> = { data: T | null; state: 'ready' | 'missing' | 'unavailable' }
export type StockOutlook = { analysts: OutlookPart<Grade>; company: OutlookPart<Guidance> }
