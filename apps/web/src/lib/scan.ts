/** Shared end-of-day scan: the hot-stocks list and the strategy scanner read and refresh the same saved scan. */
import { fetchScan, type ScanRaw } from './market'
import { toBars } from './hotstocks'
import { recentMovers } from './strategyScan'
import type { Bar } from './indicators'

export const SCAN_KEY = 'tradepilot-hot-scan'
const MOVERS_KEY = 'tradepilot-recent-movers'
/** Always scanned for the lesson strategies (Bollinger on the indexes). */
const INDEX_SYMBOLS = ['QQQ', 'SPY']
const MOVER_DAYS = 5

function read<T>(key: string): T | null {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : null } catch { return null }
}
function write(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* storage full or blocked */ }
}

export const loadScan = () => read<ScanRaw>(SCAN_KEY)

/** Run the scan with the watchlist, the index ETFs and recent big movers (kept for a few days, since day-after and
 * SC Swing setups come after the move), then save it and update the movers list. */
export async function runScan(watchlist: string[], tws: string[] = []): Promise<ScanRaw> {
  const now = Date.now()
  const movers = (read<{ symbol: string; at: number }[]>(MOVERS_KEY) ?? []).filter(m => now - m.at < MOVER_DAYS * 86_400_000)
  // TWS scanner symbols first (up to 12), then the index ETFs, recent movers and the watchlist; the function takes 20.
  const extra = [...new Set([...tws.slice(0, 12), ...INDEX_SYMBOLS, ...movers.map(m => m.symbol), ...watchlist])].slice(0, 20)
  const s = await fetchScan(extra)
  write(SCAN_KEY, s)
  const fresh = recentMovers(s.candidates.filter(c => c.bars?.length).map(c => ({ symbol: c.symbol, bars: toBars(c.bars!) })))
  write(MOVERS_KEY, [...fresh.map(symbol => ({ symbol, at: now })), ...movers.filter(m => !fresh.includes(m.symbol))].slice(0, 15))
  return s
}

export function barsOf(scan: ScanRaw | null): Map<string, Bar[]> {
  const m = new Map<string, Bar[]>()
  for (const c of scan?.candidates ?? []) if (c.bars && c.bars.length > 0) m.set(c.symbol, toBars(c.bars))
  return m
}
