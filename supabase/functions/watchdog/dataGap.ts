// vitest runs this file. Pure: the minutes of one regular session without usable market data, from the worker's
// heartbeats. The worker's quarterly metric is under 5 such minutes per session day.
//
// A heartbeat (worker.py heartbeat_row) comes at least every 15 minutes and at once when its state changes, and every
// 5-minute cycle sends one too. A beat's state holds until the next beat. A stretch without beats longer than
// SILENT_AFTER_MIN counts as silent from the last beat on, the whole of it (A: pessimistic — the worker may have stopped
// right after it; the Mac asleep on 14.12 had its last beat at 09:29 ET and the next at 12:34 ET).
import { etInstant, sessionInfo } from '../_shared/scan/marketClock.ts'

/** The worker beats every 15 minutes at the latest; 2 more for a slow push. */
export const SILENT_AFTER_MIN = 17

export type GapReason = 'silent' | 'disconnected' | 'blocked' | 'live_account' | 'stale'

export interface GapBeat {
  at: string                 // the row's created_at (ISO)
  connected: boolean | null  // payload.connected; null on old beats counts as fine
  blocked?: boolean          // payload.blocked: another login holds the data
  liveAccount?: boolean      // payload.live_account: the worker refused a live TWS session
  stale?: boolean            // payload.stale: connected, but the bars stopped advancing
}

export interface GapSpan { from: number; to: number; reason: GapReason }

export interface DataGap {
  day: string
  sessionMin: number  // 390, 210 on an early close, 0 when closed
  minutes: number     // rounded sum of the spans
  spans: GapSpan[]    // merged, in time order, clipped to the session up to `now`
}

function reasonOf(b: GapBeat): GapReason | null {
  if (b.blocked === true) return 'blocked'
  if (b.liveAccount === true) return 'live_account'
  if (b.connected === false) return 'disconnected'
  if (b.stale === true) return 'stale'
  return null
}

/** Minutes of `day`'s regular session (ET day 'YYYY-MM-DD') without usable data, counted up to `now` (epoch ms). */
export function dataGap(beats: readonly GapBeat[], day: string, now: number): DataGap {
  const s = sessionInfo(day)
  if (!s.open || !s.openEt || !s.closeEt) return { day, sessionMin: 0, minutes: 0, spans: [] }
  const open = etInstant(day, s.openEt)
  const end = Math.min(etInstant(day, s.closeEt), now)
  const out: GapSpan[] = []
  const add = (from: number, to: number, reason: GapReason | null) => {
    const a = Math.max(from, open), b = Math.min(to, end)
    if (reason === null || b <= a) return
    const last = out[out.length - 1]
    if (last && last.reason === reason && last.to === a) last.to = b
    else out.push({ from: a, to: b, reason })
  }
  if (end > open) {
    const silentMs = SILENT_AFTER_MIN * 60_000
    // beats up to the end, the last one before the open included (it says how the session started)
    const ts = beats.map((b) => ({ b, t: Date.parse(b.at) })).filter((x) => Number.isFinite(x.t) && x.t <= end)
      .sort((x, y) => x.t - y.t)
    const firstIn = ts.findIndex((x) => x.t > open)
    const used = ts.slice(firstIn === -1 ? Math.max(0, ts.length - 1) : Math.max(0, firstIn - 1))
    if (used.length === 0 || used[0].t > open) add(open, used.length ? used[0].t : end, 'silent')
    for (let i = 0; i < used.length; i++) {
      const { b, t } = used[i]
      const next = i + 1 < used.length ? used[i + 1].t : end
      add(t, next, next - t > silentMs ? 'silent' : reasonOf(b))
    }
  }
  const ms = out.reduce((sum, x) => sum + (x.to - x.from), 0)
  return { day, sessionMin: s.sessionMin, minutes: Math.round(ms / 60_000), spans: out }
}
