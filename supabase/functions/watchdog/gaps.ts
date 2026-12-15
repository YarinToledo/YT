// Minutes without data in a regular session (the worker's 31.12 measure: under 5 a session). Pure, no Deno, so vitest
// runs it. watchdog/index.ts reads the day's heartbeats (market_signals kind 'heartbeat') and stores gapRow's result in
// worker_data_gaps, once a session has closed and before ingest deletes its heartbeats.
//
// Each minute of the regular session (sessionInfo: 09:30 to the close) takes the state of the last heartbeat at or
// before it, by the server's created_at:
//   - no beat, or the last one more than SILENT_AFTER_MIN minutes old: silent (the Mac asleep, the worker down, no network);
//   - a beat whose conn is tws_down, ibkr_link, other_ip or live_account: that cause;
//   - ok or no_slot: data.
// A beat without a known conn (older payloads) counts as tws_down when connected is false. Each minute counts once.
import { etDay, etInstant, isSessionDay, sessionInfo } from '../_shared/scan/marketClock.ts'

/** The worker sends a heartbeat at least this often (worker.py main loop), and at once on any change. */
export const HEARTBEAT_CYCLE_MIN = 15
/** A minute is silent when the newest beat is older than this: one cycle plus 2 minutes. */
export const SILENT_AFTER_MIN = HEARTBEAT_CYCLE_MIN + 2
/** ingest deletes heartbeats with trading_day before (now − this many days), by the UTC date (ingest/run.ts RETENTION). */
export const HEARTBEAT_KEEP_DAYS = 3

export type GapCause = 'silent' | 'tws_down' | 'ibkr_link' | 'other_ip' | 'live_account'
const BAD: ReadonlySet<string> = new Set(['tws_down', 'ibkr_link', 'other_ip', 'live_account'])
const GOOD: ReadonlySet<string> = new Set(['ok', 'no_slot'])

export interface GapBeat { atMs: number; conn: string | null; connected: boolean }
export interface GapRow {
  trading_day: string
  session_min: number
  gap_min: number
  silent_min: number
  tws_down_min: number
  ibkr_link_min: number
  other_ip_min: number
  live_account_min: number
  beats: number
}

/** A heartbeat row (payload, created_at); null without a valid time. */
export function parseGapBeat(payload: unknown, createdAt: unknown): GapBeat | null {
  const atMs = typeof createdAt === 'string' ? Date.parse(createdAt) : NaN
  if (!Number.isFinite(atMs) || !payload || typeof payload !== 'object') return null
  const p = payload as { conn?: unknown; connected?: unknown }
  return { atMs, conn: typeof p.conn === 'string' ? p.conn : null, connected: p.connected === true }
}

function causeOf(b: GapBeat): GapCause | null {
  if (b.conn != null && BAD.has(b.conn)) return b.conn as GapCause
  if (b.conn != null && GOOD.has(b.conn)) return null
  return b.connected ? null : 'tws_down'
}

const MIN_MS = 60_000

/** The day's row, or null when the day has no regular session. */
export function gapRow(day: string, beats: GapBeat[]): GapRow | null {
  const s = sessionInfo(day)
  if (!s.open || !s.openEt) return null
  const sorted = [...beats].sort((a, b) => a.atMs - b.atMs)
  const counts: Record<GapCause, number> = { silent: 0, tws_down: 0, ibkr_link: 0, other_ip: 0, live_account: 0 }
  const open = etInstant(day, s.openEt)
  let j = -1
  for (let i = 0; i < s.sessionMin; i++) {
    const m = open + i * MIN_MS
    while (j + 1 < sorted.length && sorted[j + 1].atMs <= m) j++
    const last = j >= 0 ? sorted[j] : null
    const cause: GapCause | null = !last || m - last.atMs > SILENT_AFTER_MIN * MIN_MS ? 'silent' : causeOf(last)
    if (cause) counts[cause]++
  }
  const gap = counts.silent + counts.tws_down + counts.ibkr_link + counts.other_ip + counts.live_account
  return {
    trading_day: day, session_min: s.sessionMin, gap_min: gap, silent_min: counts.silent, tws_down_min: counts.tws_down,
    ibkr_link_min: counts.ibkr_link, other_ip_min: counts.other_ip, live_account_min: counts.live_account, beats: beats.length,
  }
}

/** The oldest trading_day whose heartbeats ingest still keeps at `nowMs` (it deletes trading_day < this). */
export const heartbeatCutoff = (nowMs: number): string => new Date(nowMs - HEARTBEAT_KEEP_DAYS * 86_400_000).toISOString().slice(0, 10)

/** Sessions to record now, oldest first: closed by `nowMs`, on or after the heartbeat cutoff (so a day is never
 * recorded after its heartbeats may have been deleted, which would read as silent), and without a row yet. */
export function gapDaysToWrite(nowMs: number, have: ReadonlySet<string>): string[] {
  const cutoff = heartbeatCutoff(nowMs)
  const out: string[] = []
  for (let d = cutoff; d <= etDay(nowMs); d = new Date(Date.parse(d + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10)) {
    if (have.has(d) || !isSessionDay(d)) continue
    const s = sessionInfo(d)
    if (s.closeEt && nowMs >= etInstant(d, s.closeEt)) out.push(d)
  }
  return out
}

export interface GapIo {
  /** trading_day of the rows already stored, from `cutoff` on. */
  haveDays: (cutoff: string) => Promise<string[]>
  /** The day's heartbeat rows (payload, created_at). */
  beats: (day: string) => Promise<{ payload: unknown; created_at: unknown }[]>
  /** Insert one row; an existing row for the day is left as it is (on conflict do nothing). */
  insert: (row: GapRow) => Promise<void>
}

/** Records every closed session still missing a row. A day that fails is left for the next run (5 minutes); the
 * others go on. Never throws: the watchdog's own alerts must not depend on it. */
export async function recordGaps(nowMs: number, io: GapIo): Promise<{ written: string[]; errors: string[] }> {
  const written: string[] = [], errors: string[] = []
  let have: string[]
  try { have = await io.haveDays(heartbeatCutoff(nowMs)) } catch (e) { return { written, errors: [msg(e)] } }
  for (const day of gapDaysToWrite(nowMs, new Set(have))) {
    try {
      const raw = await io.beats(day)
      const row = gapRow(day, raw.map(r => parseGapBeat(r.payload, r.created_at)).filter((b): b is GapBeat => b !== null))
      if (!row) continue
      await io.insert(row)
      written.push(day)
    } catch (e) { errors.push(`${day}: ${msg(e)}`) }
  }
  return { written, errors }
}

const msg = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 160)
