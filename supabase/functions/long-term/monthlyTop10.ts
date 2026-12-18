// One immutable QQQ snapshot per New York calendar month; failed refreshes leave
// earlier snapshots intact. No user preferences, allocations, or orders are written.
import { companyKey, isSymbol } from '../_shared/scan/shareClass.ts'
import type { Store } from './store.ts'

const PREFIX = 'qqq_top10:'
const DAY = /^\d{4}-\d{2}-\d{2}$/
type Holding = { symbol: string; weight: number }
type Source = 'fmp' | 'sec'
export type MonthlyList = { source: Source; asOf: string; holdings: Holding[] }
const validDay = (v: string) => DAY.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v
const daysOld = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000

/** Keep all classes in company weight but display the canonical app ticker. */
export function parseFmpQqq(raw: unknown, today: string): MonthlyList | null {
  if (!Array.isArray(raw) || raw.length < 50 || raw.length > 500) return null
  const weights = new Map<string, number>()
  const assets = new Set<string>()
  let asOf: string | null = null
  let total = 0
  for (const item of raw) {
    if (!item || item.symbol !== 'QQQ' || typeof item.weightPercentage !== 'number' ||
      !Number.isFinite(item.weightPercentage) || item.weightPercentage < 0) return null
    const day = typeof item.updatedAt === 'string' ? item.updatedAt.slice(0, 10) : ''
    if (!validDay(day) || day > today || daysOld(day, today) > 10 || (asOf && day !== asOf)) return null
    asOf = day
    total += item.weightPercentage
    const s = typeof item.asset === 'string' ? item.asset.trim().toUpperCase() : ''
    if (!isSymbol(s) || !item.weightPercentage) continue
    if (assets.has(s)) return null
    assets.add(s)
    const key = companyKey(s)
    weights.set(key, (weights.get(key) ?? 0) + item.weightPercentage)
  }
  if (!asOf || total < 95 || total > 105 || weights.size < 50) return null
  const holdings = [...weights].sort(([a, w], [b, v]) => v - w || a.localeCompare(b)).slice(0, 10).map(([symbol, weight]) => ({ symbol, weight }))
  // Even if all unmapped positions belonged to one issuer, the top ten must still be identifiable.
  if (total - [...weights.values()].reduce((a, b) => a + b, 0) >= holdings[9].weight) return null
  return { source: 'fmp', asOf, holdings }
}

export function fromSec(asOf: string | null, today: string, entries: readonly { s: string; pctVal: number | null }[], totalUnmatchedWeight: number): MonthlyList | null {
  if (!asOf || !validDay(asOf) || asOf > today || daysOld(asOf, today) > 150 || !Number.isFinite(totalUnmatchedWeight)) return null
  const weights = new Map<string, number>()
  for (const { s, pctVal } of entries) {
    if (!isSymbol(s) || pctVal == null || !Number.isFinite(pctVal) || pctVal <= 0) continue
    const key = companyKey(s)
    weights.set(key, (weights.get(key) ?? 0) + pctVal)
  }
  if (weights.size < 10) return null
  const holdings = [...weights].sort(([a, w], [b, v]) => v - w || a.localeCompare(b)).slice(0, 10).map(([symbol, weight]) => ({ symbol, weight }))
  if (totalUnmatchedWeight >= holdings[9].weight) return null
  return { source: 'sec', asOf, holdings }
}

const STATUS_KEY = 'qqq_top10_status'
type FmpReason = 'no_key' | 'request_failed' | `http_${number}` | 'invalid'

async function fromFmp(fetcher: typeof fetch, fmpKey: string | undefined, today: string): Promise<{ list: MonthlyList | null; why: FmpReason | null }> {
  const key = fmpKey?.trim()
  if (!key) return { list: null, why: 'no_key' }
  const url = new URL('https://financialmodelingprep.com/stable/etf/holdings')
  url.searchParams.set('symbol', 'QQQ')
  url.searchParams.set('apikey', key)
  // redirect:'error' keeps the key, which rides in the URL, from following a redirect to another host.
  const r = await fetcher(url, { signal: AbortSignal.timeout(8000), redirect: 'error' }).catch(() => null)
  if (!r) return { list: null, why: 'request_failed' }
  if (!r.ok) return { list: null, why: `http_${r.status}` }
  const list = parseFmpQqq(await r.json().catch(() => null), today)
  return list ? { list, why: null } : { list: null, why: 'invalid' }
}

/** Once a month: FMP when it answers with a valid list, else the SEC N-PORT list. Both failing writes no list (never an
 * empty one) and returns no_data. Every attempt that reaches a source records qqq_top10_status, so a stale list shows. */
export async function refreshMonthlyTop10(store: Store, today: string, fetcher: typeof fetch, fmpKey: string | undefined, sec: MonthlyList | null) {
  const key = PREFIX + today.slice(0, 7)
  const rows = await store.select<{ key: string; as_of: string }>(`lt_reference?select=key,as_of&key=like.${PREFIX}*&key=lte.${key}&order=key.desc&limit=1`)
  if (rows[0]?.key === key) return { state: 'already_saved' } as const
  const saved = rows[0]?.as_of ?? null
  const newer = (l: MonthlyList | null) => l != null && !(saved && saved > l.asOf)
  const fmp = await fromFmp(fetcher, fmpKey, today)
  const secWhy = !sec ? 'unavailable' : newer(sec) ? null : 'older_than_saved'
  const fmpWhy = fmp.why ?? (newer(fmp.list) ? null : 'older_than_saved')
  const list = !fmpWhy ? fmp.list : !secWhy ? sec : null
  // The status row only explains the last check. If it fails to write, the snapshot still counts; the row stays
  // as it was, so the failure is logged (state only, never the key or the response).
  const status = (data: { state: string } & Record<string, unknown>) => store.upsert('lt_reference', [{ key: STATUS_KEY, as_of: today, data: { checkedOn: today, fmp: fmpWhy, sec: list?.source === 'sec' ? null : secWhy, ...data } }], 'key')
    .catch(() => console.warn(`${STATUS_KEY} upsert failed (state ${data.state}); the row may be stale`))
  if (!list) {
    await status({ state: 'no_data' })
    return { state: 'no_data', reason: `fmp:${fmpWhy},sec:${secWhy}` } as const
  }
  const written = await store.insertNew('lt_reference', [{ key, as_of: list.asOf, data: { ...list, checkedOn: today, fmpError: fmpWhy } }], 'key')
  await status({ state: 'saved', source: list.source, asOf: list.asOf })
  return { state: written.length ? 'saved' : 'already_saved', source: list.source, asOf: list.asOf } as const
}
