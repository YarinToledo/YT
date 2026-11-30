/** Symbols from the IBKR worker's TWS market scanners (worker/ibkr), read from `market_signals`.
 * hot_snapshot rows come every 10 minutes in the session (TOP_PERC_GAIN, HOT_BY_VOLUME); orb rows hold the
 * opening-range candidates (TOP_OPEN_PERC_GAIN, HOT_BY_VOLUME, TOP_PERC_GAIN, MOST_ACTIVE). */
import { isDemo, supabase } from './data'

export interface TwsPick { symbol: string; sources: string[]; changePct: number | null; day: string }
export interface TwsScan { picks: TwsPick[]; at: string | null; lastBeat: string | null }

interface Row { kind: string; trading_day: string; symbol: string | null; payload: Record<string, unknown>; created_at: string }

/** Latest TWS scanner symbols from the last `days` calendar days, newest first. Null when unavailable. */
export async function loadTwsScan(days = 5, now = new Date()): Promise<TwsScan | null> {
  if (isDemo || !supabase) return null
  const since = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10)
  const { data, error } = await supabase.from('market_signals').select('kind, trading_day, symbol, payload, created_at')
    .gte('trading_day', since).order('created_at', { ascending: false }).limit(200)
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
