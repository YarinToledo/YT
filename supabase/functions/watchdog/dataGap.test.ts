import { describe, expect, it } from 'vitest'
import { dataGap, SILENT_AFTER_MIN, type GapBeat } from './dataGap.ts'

// December 2026: New York is UTC-5, so 09:30 ET = 14:30Z and 16:00 ET = 21:00Z. 2026-12-14 is a Monday session.
const DAY = '2026-12-14'
const et = (hhmm: string, day = DAY) => {
  const [h, m] = hhmm.split(':').map(Number)
  return Date.parse(`${day}T00:00:00Z`) + ((h + 5) * 60 + m) * 60_000
}
const ok = (hhmm: string, day = DAY): GapBeat => ({ at: new Date(et(hhmm, day)).toISOString(), connected: true })
const bad = (hhmm: string, extra: Partial<GapBeat>): GapBeat => ({ ...ok(hhmm), connected: false, ...extra })
const every = (from: string, to: string, step: number, day = DAY): GapBeat[] => {
  const out: GapBeat[] = []
  for (let t = et(from, day); t <= et(to, day); t += step * 60_000) out.push({ at: new Date(t).toISOString(), connected: true })
  return out
}

describe('dataGap', () => {
  it('counts nothing for a session with a beat every 5 minutes', () => {
    const g = dataGap(every('09:25', '16:00', 5), DAY, et('16:30'))
    expect(g).toMatchObject({ day: DAY, sessionMin: 390, minutes: 0, spans: [] })
  })

  it('counts nothing on a closed day', () => {
    expect(dataGap([], '2026-12-12', et('12:00', '2026-12-12'))).toMatchObject({ sessionMin: 0, minutes: 0, spans: [] })
  })

  it('counts a whole silence once it is longer than SILENT_AFTER_MIN (the Mac asleep)', () => {
    // 14.12: last beat 09:29 ET (16:29 Israel), the Mac slept, next beat 12:34 ET (19:34 Israel)
    const beats = [...every('09:14', '09:29', 15), ...every('12:34', '16:00', 5)]
    const g = dataGap(beats, DAY, et('16:30'))
    expect(g.spans).toEqual([{ from: et('09:30'), to: et('12:34'), reason: 'silent' }])
    expect(g.minutes).toBe(184)
  })

  it('does not count a quiet stretch up to SILENT_AFTER_MIN', () => {
    expect(SILENT_AFTER_MIN).toBe(17)
    const beats = [ok('09:25'), ...every('09:42', '15:57', 15), ok('16:00')]  // 17 minutes apart, then every 15
    expect(dataGap(beats, DAY, et('16:30')).minutes).toBe(0)
  })

  it('counts a block from its first beat to the first good one', () => {
    const beats = [...every('09:25', '12:45', 5), bad('12:46', { blocked: true }), bad('13:01', { blocked: true }),
      ...every('13:05', '16:00', 5)]
    const g = dataGap(beats, DAY, et('16:30'))
    expect(g.spans).toEqual([{ from: et('12:46'), to: et('13:05'), reason: 'blocked' }])
    expect(g.minutes).toBe(19)
  })

  it('names the reason of each bad stretch', () => {
    const beats = [...every('09:25', '10:00', 5), bad('10:05', {}), ok('10:10'), bad('10:15', { liveAccount: true }),
      ok('10:20'), { ...ok('10:25'), stale: true }, ...every('10:30', '16:00', 5)]
    const g = dataGap(beats, DAY, et('16:30'))
    expect(g.spans.map((s) => [s.reason, (s.to - s.from) / 60_000])).toEqual([
      ['disconnected', 5], ['live_account', 5], ['stale', 5]])
    expect(g.minutes).toBe(15)
  })

  it('follows an early close (day after Thanksgiving, 13:00 ET)', () => {
    const day = '2026-11-27'
    const g = dataGap([], day, et('15:00', day))
    expect(g).toMatchObject({ sessionMin: 210, minutes: 210 })
    expect(g.spans).toEqual([{ from: et('09:30', day), to: et('13:00', day), reason: 'silent' }])
  })

  it('counts only up to now during the session', () => {
    const beats = every('09:25', '11:00', 5)
    expect(dataGap(beats, DAY, et('11:05')).minutes).toBe(0)
    // nothing since 11:00 and it is 11:30: the silence is longer than SILENT_AFTER_MIN, so it counts to now
    expect(dataGap(beats, DAY, et('11:30')).minutes).toBe(30)
  })

  it('ignores beats out of order and beats from other days', () => {
    const beats = [...every('09:25', '16:00', 5)].reverse()
    beats.push({ at: new Date(et('10:00', '2026-12-11')).toISOString(), connected: false })  // Friday, not this day
    expect(dataGap(beats, DAY, et('16:30')).minutes).toBe(0)
  })

  it('treats a beat without connected (old heartbeats) as fine', () => {
    const beats = every('09:25', '16:00', 5).map((b) => ({ ...b, connected: null }))
    expect(dataGap(beats, DAY, et('16:30')).minutes).toBe(0)
  })
})
