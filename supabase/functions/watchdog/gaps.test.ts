import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { etInstant } from '../_shared/scan/marketClock.ts'
import { RETENTION } from '../ingest/run.ts'
import {
  gapDaysToWrite, gapRow, heartbeatCutoff, HEARTBEAT_CYCLE_MIN, HEARTBEAT_KEEP_DAYS, parseGapBeat, recordGaps, SILENT_AFTER_MIN,
  type GapBeat, type GapIo, type GapRow,
} from './gaps.ts'

const DAY = '2026-12-14'           // a Monday, regular session 09:30–16:00 ET
const EARLY = '2026-11-27'         // the day after Thanksgiving, 13:00 close
const at = (day: string, hm: string) => etInstant(day, hm)
const MIN = 60_000
const beat = (day: string, hm: string, conn: string | null = 'ok', connected = true): GapBeat => ({ atMs: at(day, hm), conn, connected })
/** A healthy worker: a beat every cycle from `from` to `to` (ET, inclusive). */
const steady = (day: string, from: string, to: string, conn = 'ok'): GapBeat[] => {
  const out: GapBeat[] = []
  for (let t = at(day, from); t <= at(day, to); t += HEARTBEAT_CYCLE_MIN * MIN) out.push({ atMs: t, conn, connected: conn === 'ok' })
  return out
}
const zero = { silent_min: 0, tws_down_min: 0, ibkr_link_min: 0, other_ip_min: 0, live_account_min: 0 }

describe('the heartbeat cycle the threshold is built on', () => {
  it('SILENT_AFTER_MIN is the cycle plus 2, from one place', () => {
    expect(SILENT_AFTER_MIN).toBe(HEARTBEAT_CYCLE_MIN + 2)
  })

  it("matches the worker's own beat every HEARTBEAT_CYCLE_MIN minutes (worker.py main loop)", () => {
    const src = readFileSync(new URL('../../../worker/ibkr/worker.py', import.meta.url), 'utf8')
    const m = /if now - last_beat >= timedelta\(minutes=(\d+)\)/.exec(src)
    expect(m, 'the worker no longer beats on a fixed cycle: update HEARTBEAT_CYCLE_MIN').not.toBeNull()
    expect(Number(m![1])).toBe(HEARTBEAT_CYCLE_MIN)
  })

  it('HEARTBEAT_KEEP_DAYS is the days ingest keeps heartbeats (RETENTION)', () => {
    const keep = RETENTION.find(([kinds]) => kinds.includes('heartbeat'))
    expect(keep?.[1]).toBe(HEARTBEAT_KEEP_DAYS)
  })
})

describe('parseGapBeat', () => {
  it('reads conn, connected and the server time', () => {
    expect(parseGapBeat({ conn: 'ibkr_link', connected: false }, '2026-12-14T15:00:00Z')).toEqual({ atMs: Date.parse('2026-12-14T15:00:00Z'), conn: 'ibkr_link', connected: false })
    expect(parseGapBeat({ connected: true }, '2026-12-14T15:00:00+00:00')).toEqual({ atMs: Date.parse('2026-12-14T15:00:00Z'), conn: null, connected: true })
  })
  it('a beat without a time, or not an object, is skipped; connected must be true to count as connected', () => {
    expect(parseGapBeat({ conn: 'ok' }, 'not a time')).toBeNull()
    expect(parseGapBeat(null, '2026-12-14T15:00:00Z')).toBeNull()
    expect(parseGapBeat({ connected: 'yes', conn: 7 }, '2026-12-14T15:00:00Z')).toEqual({ atMs: Date.parse('2026-12-14T15:00:00Z'), conn: null, connected: false })
  })
})

describe('gapRow: minutes without data in the regular session', () => {
  it('a healthy day: 0 of 390', () => {
    expect(gapRow(DAY, steady(DAY, '09:20', '16:00'))).toEqual({ trading_day: DAY, session_min: 390, gap_min: 0, ...zero, beats: 27 })
  })

  it('no beat at all: every minute is silent', () => {
    expect(gapRow(DAY, [])).toEqual({ trading_day: DAY, session_min: 390, gap_min: 390, ...zero, silent_min: 390, beats: 0 })
  })

  it('not a session day: no row', () => {
    expect(gapRow('2026-12-13', [])).toBeNull()        // Sunday
    expect(gapRow('2026-12-25', [])).toBeNull()        // Christmas
  })

  it(`a minute is silent only when the last beat is more than ${SILENT_AFTER_MIN} minutes old`, () => {
    // beats at 09:30 and 10:00; nothing between: 10:00 − 09:30 = 30 min. Minutes 09:48 … 09:59 are > 17 min after 09:30.
    const r = gapRow(DAY, [beat(DAY, '09:30'), ...steady(DAY, '10:00', '16:00')])!
    expect(r.silent_min).toBe(12)
    expect(r.gap_min).toBe(12)
    // the boundary: a beat exactly 17 minutes before a minute still covers it
    const edge = gapRow(DAY, [beat(DAY, '09:30'), ...steady(DAY, '09:48', '16:00')])!
    expect(edge.silent_min).toBe(0)
    const over = gapRow(DAY, [beat(DAY, '09:30'), ...steady(DAY, '09:49', '16:00')])!
    expect(over.silent_min).toBe(1)
  })

  it('the open is covered by a beat up to 17 minutes before it, not by an older one', () => {
    expect(gapRow(DAY, steady(DAY, '09:13', '16:00'))!.silent_min).toBe(0)
    // the last beat before the open at 09:12 (18 min): 09:30 is silent until the 09:31 beat
    expect(gapRow(DAY, [beat(DAY, '09:12'), ...steady(DAY, '09:31', '16:00')])!.silent_min).toBe(1)
  })

  it('a bad connection counts under its cause from the beat that reports it until the next good beat', () => {
    const beats = [
      ...steady(DAY, '09:20', '09:50'),
      beat(DAY, '10:00', 'ibkr_link', false), beat(DAY, '10:15', 'ibkr_link', false),
      beat(DAY, '10:20', 'ok'), ...steady(DAY, '10:35', '16:00'),
    ]
    expect(gapRow(DAY, beats)).toEqual({ trading_day: DAY, session_min: 390, gap_min: 20, ...zero, ibkr_link_min: 20, beats: beats.length })
  })

  it('a bad state that began before the open counts from the first minute; each cause apart', () => {
    const r = gapRow(DAY, [
      beat(DAY, '09:25', 'tws_down', false), beat(DAY, '09:40', 'other_ip', true), beat(DAY, '09:50', 'live_account', false),
      beat(DAY, '10:00', 'no_slot', true), ...steady(DAY, '10:15', '16:00'),
    ])!
    expect(r).toEqual({ trading_day: DAY, session_min: 390, gap_min: 30, ...zero, tws_down_min: 10, other_ip_min: 10, live_account_min: 10, beats: 4 + 24 })
  })

  it('a bad state that goes silent counts as silent once the beat is too old', () => {
    const r = gapRow(DAY, [beat(DAY, '15:00', 'tws_down', false), ...steady(DAY, '09:20', '14:50')])!   // last steady beat 14:50
    // 15:00–15:17 tws_down (18 minutes: 15:00 … 15:17), 15:18–15:59 silent (42)
    expect([r.tws_down_min, r.silent_min, r.gap_min]).toEqual([18, 42, 60])
  })

  it('an old beat without conn: connected false counts as TWS down; an unknown conn reads connected', () => {
    const r = gapRow(DAY, [...steady(DAY, '09:20', '09:50'), beat(DAY, '10:00', null, false), beat(DAY, '10:05', 'weird', false),
      beat(DAY, '10:10', 'weird', true), ...steady(DAY, '10:25', '16:00')])!
    expect([r.tws_down_min, r.gap_min]).toEqual([10, 10])
  })

  it('an early close counts 210 minutes; beats after the close do not matter', () => {
    expect(gapRow(EARLY, [])).toMatchObject({ session_min: 210, gap_min: 210, silent_min: 210 })
    expect(gapRow(EARLY, [...steady(EARLY, '09:20', '13:00'), beat(EARLY, '13:00', 'tws_down', false)])).toMatchObject({ session_min: 210, gap_min: 0 })
  })

  it('the order of the beats given does not matter; the causes always add up to gap_min', () => {
    const beats = [beat(DAY, '11:00', 'ibkr_link', false), ...steady(DAY, '09:20', '10:45'), beat(DAY, '12:00'), beat(DAY, '14:00', 'other_ip')]
    const a = gapRow(DAY, beats)!, b = gapRow(DAY, [...beats].reverse())!
    expect(a).toEqual(b)
    expect(a.silent_min + a.tws_down_min + a.ibkr_link_min + a.other_ip_min + a.live_account_min).toBe(a.gap_min)
    expect(a.gap_min).toBeGreaterThan(0)
  })
})

describe('gapDaysToWrite: which closed sessions to record now', () => {
  const utc = (iso: string) => Date.parse(iso)

  it('heartbeatCutoff is the day ingest deletes below (same formula as ingest run.ts)', () => {
    const now = utc('2026-12-15T01:30:00Z')   // Monday 20:30 ET, already Tuesday in UTC
    expect(heartbeatCutoff(now)).toBe(new Date(now - HEARTBEAT_KEEP_DAYS * 86_400_000).toISOString().slice(0, 10))
    expect(heartbeatCutoff(now)).toBe('2026-12-12')
  })

  it('a session is written once it has closed, not before', () => {
    expect(gapDaysToWrite(at(DAY, '15:59'), new Set())).not.toContain(DAY)
    expect(gapDaysToWrite(at(DAY, '16:00'), new Set())).toContain(DAY)
    expect(gapDaysToWrite(at(EARLY, '13:00'), new Set())).toContain(EARLY)
  })

  it('a day that has its row is not written again', () => {
    expect(gapDaysToWrite(at(DAY, '16:05'), new Set([DAY]))).not.toContain(DAY)
  })

  it("Friday's heartbeats: written from Friday's close, and still written on Monday while ingest keeps them", () => {
    const FRI = '2026-12-11'
    expect(gapDaysToWrite(at(FRI, '16:05'), new Set())).toContain(FRI)
    // Saturday, Sunday and Monday until 19:00 ET (Tuesday 00:00 UTC): the cutoff is at most Friday, so Friday is kept
    expect(gapDaysToWrite(utc('2026-12-12T15:00:00Z'), new Set())).toContain(FRI)
    expect(gapDaysToWrite(at('2026-12-14', '09:00'), new Set())).toContain(FRI)
    expect(gapDaysToWrite(utc('2026-12-14T23:59:00Z'), new Set())).toContain(FRI)
    // from Tuesday 00:00 UTC ingest may delete Friday (trading_day < cutoff): it is no longer written, never as "silent"
    expect(heartbeatCutoff(utc('2026-12-15T00:00:00Z'))).toBe('2026-12-12')
    expect(gapDaysToWrite(utc('2026-12-15T00:00:00Z'), new Set())).not.toContain(FRI)
  })

  it('only session days from the cutoff on, oldest first; watchdog every 5 minutes reaches every one', () => {
    // Monday 16:05 ET: Friday and Monday (the weekend is not a session)
    expect(gapDaysToWrite(at('2026-12-14', '16:05'), new Set())).toEqual(['2026-12-11', '2026-12-14'])
    // every 5-minute run from Friday's close to Monday's close finds Friday at least once
    let seen = false
    for (let t = at('2026-12-11', '16:00'); t <= at('2026-12-14', '16:00'); t += 5 * MIN) if (gapDaysToWrite(t, new Set()).includes('2026-12-11')) seen = true
    expect(seen).toBe(true)
  })
})

describe('recordGaps: read, count, store', () => {
  const MON = '2026-12-14', FRI = '2026-12-11'
  const io = (o: Partial<GapIo> = {}) => {
    const inserted: GapRow[] = [], asked: string[] = [], cutoffs: string[] = []
    const base: GapIo = {
      haveDays: async c => { cutoffs.push(c); return [] },
      beats: async day => { asked.push(day); return steady(day, '09:20', '16:00').map(b => ({ payload: { conn: b.conn, connected: b.connected }, created_at: new Date(b.atMs).toISOString() })) },
      insert: async r => { inserted.push(r) },
    }
    return { io: { ...base, ...o }, inserted, asked, cutoffs }
  }

  it('writes each closed session without a row, from its own heartbeats', async () => {
    const t = io()
    const r = await recordGaps(at(MON, '16:05'), t.io)
    expect(r).toEqual({ written: [FRI, MON], errors: [] })
    expect(t.cutoffs).toEqual([heartbeatCutoff(at(MON, '16:05'))])
    expect(t.asked).toEqual([FRI, MON])
    expect(t.inserted.map(x => [x.trading_day, x.gap_min, x.beats])).toEqual([[FRI, 0, 27], [MON, 0, 27]])
  })

  it('skips the days already stored; a bad heartbeat row is left out', async () => {
    const t = io({
      haveDays: async () => [FRI],
      beats: async day => [{ payload: null, created_at: 'x' }, { payload: { conn: 'ok', connected: true }, created_at: new Date(at(day, '09:30')).toISOString() }],
    })
    expect((await recordGaps(at(MON, '16:05'), t.io)).written).toEqual([MON])
    expect(t.inserted).toHaveLength(1)
    expect(t.inserted[0]).toMatchObject({ trading_day: MON, beats: 1, silent_min: 390 - 18 })
  })

  it('a day that fails is reported and the next still written; a failed haveDays writes nothing; never throws', async () => {
    const t = io({ beats: async day => { if (day === FRI) throw new Error('DB 500'); return [] } })
    expect(await recordGaps(at(MON, '16:05'), t.io)).toEqual({ written: [MON], errors: [`${FRI}: DB 500`] })
    const u = io({ haveDays: async () => { throw new Error('down') } })
    expect(await recordGaps(at(MON, '16:05'), u.io)).toEqual({ written: [], errors: ['down'] })
    expect(u.inserted).toEqual([])
    const v = io({ insert: async () => { throw new Error('conflict') } })
    expect((await recordGaps(at(MON, '16:05'), v.io)).errors).toEqual([`${FRI}: conflict`, `${MON}: conflict`])
  })

  it('before any close since the cutoff: nothing read', async () => {
    const t = io()
    expect(await recordGaps(at(MON, '10:00'), { ...t.io, haveDays: async () => [FRI] })).toEqual({ written: [], errors: [] })
    expect(t.asked).toEqual([])
  })
})
