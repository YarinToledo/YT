/** Symbols from the IBKR worker's TWS market scanners (worker/ibkr), read from `market_signals`.
 * hot_snapshot rows come every 10 minutes in the session (TOP_PERC_GAIN, HOT_BY_VOLUME); orb rows hold the
 * opening-range candidates (TOP_OPEN_PERC_GAIN, HOT_BY_VOLUME, TOP_PERC_GAIN, MOST_ACTIVE). */
import type { SupabaseClient } from '@supabase/supabase-js'
import { isDemo, supabase } from './data'
import type { ScanRaw } from './market'
import type { RawBar } from './hotstocks'
import { openingCandles, type OpeningCandles, type RawBar as AlertBar } from './alerts'

export interface TwsPick { symbol: string; sources: string[]; changePct: number | null; day: string }
export interface TwsScan { picks: TwsPick[]; at: string | null; lastBeat: string | null }

interface Row { kind: string; trading_day: string; symbol: string | null; payload: Record<string, unknown>; created_at: string }

/** The kinds parseTws reads. market_signals also holds daily_scan, opening_bars, session_bars and day_plan rows (one per
 * symbol, hundreds a day), which would push the snapshots out of the 200-row window, so the query filters by kind. */
export const TWS_SCAN_KINDS = ['hot_snapshot', 'orb', 'heartbeat'] as const

/** Latest TWS scanner symbols from the last `days` calendar days, newest first. Null when unavailable. */
export async function loadTwsScan(days = 5, now = new Date()): Promise<TwsScan | null> {
  if (isDemo || !supabase) return null
  return fetchTwsScan(supabase, days, now)
}

/** The query behind loadTwsScan, with the client passed in (tests use a stub). */
export async function fetchTwsScan(db: Pick<SupabaseClient, 'from'>, days = 5, now = new Date()): Promise<TwsScan | null> {
  const since = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10)
  const { data, error } = await db.from('market_signals').select('kind, trading_day, symbol, payload, created_at')
    .in('kind', [...TWS_SCAN_KINDS]).gte('trading_day', since).order('created_at', { ascending: false }).limit(200)
  if (error || !data) return null
  return parseTws(data as Row[])
}

export function parseTws(rows: Row[]): TwsScan {
  const picks = new Map<string, TwsPick>()
  const ok = (s: unknown): s is string => typeof s === 'string' && /^[A-Z]{1,5}$/.test(s)
  let at: string | null = null
  // Rows are newest first: the first snapshot wins for each symbol.
  for (const r of rows) {
    if (r.kind === 'hot_snapshot') {
      at ??= r.created_at
      const items = Array.isArray(r.payload?.items) ? (r.payload.items as Record<string, unknown>[]) : []
      for (const it of items) if (ok(it.symbol) && !picks.has(it.symbol)) picks.set(it.symbol, { symbol: it.symbol, sources: Array.isArray(it.sources) ? (it.sources as string[]).map(String) : [], changePct: typeof it.change_pct === 'number' ? it.change_pct : null, day: r.trading_day })
    } else if (r.kind === 'orb' && ok(r.symbol) && !picks.has(r.symbol)) {
      at ??= r.created_at
      picks.set(r.symbol, { symbol: r.symbol, sources: ['ORB'], changePct: null, day: r.trading_day })
    }
  }
  const beat = rows.find(r => r.kind === 'heartbeat')
  return { picks: [...picks.values()], at, lastBeat: beat?.created_at ?? null }
}

export interface DailyScan { day: string; at: string | null; scan: ScanRaw }

/** Rows read per scan day: the database's page size (Supabase returns at most 1000 rows a request). A scan is about
 * 100 symbols plus up to 30 movers; scan-alert pages through any size. */
const SCAN_ROWS_MAX = 1000

/** The worker's latest after-close scan ('daily_scan' rows: TWS scanner symbols with a year of daily bars),
 * shaped like the FMP scan so the same strategy screens run on it. Null when there is none. */
export async function loadDailyScan(): Promise<DailyScan | null> {
  if (isDemo || !supabase) return null
  const latest = await supabase.from('market_signals').select('trading_day').eq('kind', 'daily_scan').order('trading_day', { ascending: false }).limit(1)
  const day = (latest.data?.[0] as { trading_day?: string } | undefined)?.trading_day
  // A failed query is not "no scan": throw so the screen shows the failure instead of "not run yet".
  if (latest.error) throw new Error(latest.error.message)
  if (!day) return null
  const { data, error } = await supabase.from('market_signals').select('symbol, payload, created_at').eq('kind', 'daily_scan').eq('trading_day', day).order('symbol').limit(SCAN_ROWS_MAX)
  if (error) throw new Error(error.message)
  if (!data) return null
  return toDailyScan(day, data as { symbol: string | null; payload: Record<string, unknown>; created_at: string }[])
}

export function toDailyScan(day: string, rows: { symbol: string | null; payload: Record<string, unknown>; created_at: string }[]): DailyScan {
  const candidates: ScanRaw['candidates'] = []
  let at: string | null = null
  for (const r of rows) {
    const bars = r.payload?.bars
    if (!r.symbol || !Array.isArray(bars)) continue
    const at2 = typeof r.payload.at === 'string' ? r.payload.at : r.created_at
    if (!at || at2 > at) at = at2
    const ok = (bars as unknown[]).filter((b): b is RawBar => Array.isArray(b) && b.length >= 6 && typeof b[0] === 'string' && (b as unknown[]).slice(1, 6).every(x => typeof x === 'number' && Number.isFinite(x)))
    candidates.push({ symbol: r.symbol, name: null, source: Array.isArray(r.payload.sources) ? (r.payload.sources as unknown[]).map(String) : ['tws'], bars: ok })
  }
  candidates.sort((a, b) => a.symbol.localeCompare(b.symbol))
  return { day, at, scan: { fetchedAt: at ?? new Date().toISOString(), candidates, errors: {}, requests: 0 } }
}

/** First 30 minutes of the latest session for the last after-close scan's symbols (the worker sends them at 10:01 ET). */
export interface OpeningData { day: string; candles: Map<string, OpeningCandles> }

export async function loadOpening(): Promise<OpeningData | null> {
  if (isDemo || !supabase) return null
  const latest = await supabase.from('market_signals').select('trading_day').eq('kind', 'opening_bars').order('trading_day', { ascending: false }).limit(1)
  const day = (latest.data?.[0] as { trading_day?: string } | undefined)?.trading_day
  if (latest.error || !day) return null
  const { data, error } = await supabase.from('market_signals').select('symbol, payload').eq('kind', 'opening_bars').eq('trading_day', day).order('symbol').limit(SCAN_ROWS_MAX)
  if (error || !data) return null
  return toOpening(day, data as { symbol: string | null; payload: Record<string, unknown> }[])
}

export function toOpening(day: string, rows: { symbol: string | null; payload: Record<string, unknown> }[]): OpeningData {
  const candles = new Map<string, OpeningCandles>()
  for (const r of rows) {
    if (!r.symbol || !Array.isArray(r.payload?.bars)) continue
    const c = openingCandles(r.payload.bars as AlertBar[])
    if (c) candles.set(r.symbol, c)
  }
  return { day, candles }
}
