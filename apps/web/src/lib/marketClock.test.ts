import { describe, expect, it } from 'vitest'
import {
  addSessions, calendarKnown, etDay, etInstant, etParts, etToIsrael, exitByTime, firstSessionOfYear, isSessionDay, israelTime,
  minToTime, nextSessionDay, NYSE_CALENDAR, NYSE_CLOSED, NYSE_EARLY, phaseAt, prevSession, prevSessionDay, session, sessionInfo,
  sessionsBetween, timeToMin, zonedInstant, zoneParts, zoneTime, ET_ZONE, ISRAEL_ZONE,
} from './marketClock'

const at = (iso: string) => Date.parse(iso)

// Independent NYSE Rule 7.2 derivation, used to check the hand-written tables.
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10)
const dow = (day: string) => new Date(day + 'T00:00:00Z').getUTCDay()
const shift = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)
const nthWeekday = (y: number, m: number, wd: number, n: number) => { const first = dow(iso(y, m, 1)); return iso(y, m, 1 + ((wd - first + 7) % 7) + 7 * (n - 1)) }
const lastWeekday = (y: number, m: number, wd: number) => { const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); const d = iso(y, m, last); return shift(d, -((dow(d) - wd + 7) % 7)) }
function easter(y: number): string {           // anonymous Gregorian computus
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  return iso(y, Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1)
}
const observed = (day: string) => (dow(day) === 6 ? shift(day, -1) : dow(day) === 0 ? shift(day, 1) : day)
function nyseRules(y: number): { closed: string[]; early: string[] } {
  const newYear = iso(y, 1, 1)
  const closed = [
    ...(dow(newYear) === 6 ? [] : [observed(newYear)]),   // Saturday New Year's Day: no Friday closure
    nthWeekday(y, 1, 1, 3), nthWeekday(y, 2, 1, 3), shift(easter(y), -2), lastWeekday(y, 5, 1),
    observed(iso(y, 6, 19)), observed(iso(y, 7, 4)), nthWeekday(y, 9, 1, 1), nthWeekday(y, 11, 4, 4), observed(iso(y, 12, 25)),
  ].sort()
  const weekdaySession = (d: string) => dow(d) !== 0 && dow(d) !== 6 && !closed.includes(d)
  const early = [iso(y, 7, 3), shift(nthWeekday(y, 11, 4, 4), 1), iso(y, 12, 24)].filter(weekdaySession).sort()
  return { closed, early }
}

const HOLIDAYS_2026_27 = [
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
]

describe('marketClock: day-plan spec §6', () => {
  it('closes on the 20 holidays of 2026–27 and keeps 2027-12-31 open', () => {
    expect(Object.keys(NYSE_CLOSED).sort()).toEqual(HOLIDAYS_2026_27)
    for (const d of HOLIDAYS_2026_27) {
      const s = sessionInfo(d)
      expect(s.open, d).toBe(false)
      expect(s.holiday, d).toBeTruthy()
      expect(isSessionDay(d), d).toBe(false)
    }
    expect(sessionInfo('2026-12-25').holiday).toBe('Christmas')
    expect(sessionInfo('2027-12-31')).toMatchObject({ open: true, early: false, closeEt: '16:00', covered: true })
  })

  it('closes at 13:00 ET on 2026-11-27, 2026-12-24 and 2027-11-26', () => {
    expect(Object.keys(NYSE_EARLY).sort()).toEqual(['2026-11-27', '2026-12-24', '2027-11-26'])
    for (const d of ['2026-11-27', '2026-12-24', '2027-11-26']) {
      expect(sessionInfo(d), d).toMatchObject({ open: true, early: true, openEt: '09:30', closeEt: '13:00', closeMin: 780, sessionMin: 210 })
      expect(exitByTime(d), d).toBe('12:55')
    }
    expect(sessionInfo('2026-11-27').earlyReason).toBe('Day after Thanksgiving')
    expect(sessionInfo('2026-12-24').earlyReason).toBe('Christmas Eve')
  })

  it('finds the next session across holidays and weekends', () => {
    expect(nextSessionDay('2026-12-24')).toBe('2026-12-28')
    expect(nextSessionDay('2027-07-02')).toBe('2027-07-06')
    expect(nextSessionDay('2026-11-30')).toBe('2026-12-01')
  })

  it('shows 09:30 NY as 15:30 Israel in the DST gap weeks and 16:30 otherwise', () => {
    for (const d of ['2026-03-16', '2026-10-27', '2027-03-17', '2027-11-03']) expect(israelTime(d, '09:30'), d).toBe('15:30')
    expect(israelTime('2026-12-01', '09:30')).toBe('16:30')
    expect(sessionInfo('2026-12-01')).toMatchObject({ openIsrael: '16:30', closeIsrael: '23:00' })
    expect(sessionInfo('2026-03-16')).toMatchObject({ openIsrael: '15:30', closeIsrael: '22:00' })
  })

  it('does not know 2028 and falls back to weekdays', () => {
    expect(calendarKnown(2028)).toBe(false)
    expect(calendarKnown('2028-01-03')).toBe(false)
    expect(calendarKnown(2026)).toBe(true)
    expect(calendarKnown('2027-12-31')).toBe(true)
    expect(calendarKnown(2025)).toBe(false)
    expect(sessionInfo('2028-07-04')).toMatchObject({ open: true, covered: false, holiday: null, early: false })   // weekday fallback (A)
    expect(sessionInfo('2028-01-01')).toMatchObject({ open: false, weekend: true, covered: false })
    expect(nextSessionDay('2027-12-31')).toBe('2028-01-03')
  })
})

describe('marketClock: long-term spec §6 (marketCalendar names)', () => {
  it('closes on holidays', () => {
    for (const d of ['2026-04-03', '2026-07-03', '2027-03-26', '2027-06-18', '2027-07-05', '2027-12-24']) {
      expect(session(d), d).toMatchObject({ open: false, early: false, closeEt: null, covered: true })
    }
  })

  it('early closes at 13:00', () => {
    expect(session('2026-11-27')).toMatchObject({ open: true, early: true, closeEt: '13:00', closeIsrael: '20:00', covered: true })
    expect(session('2026-12-24')).toMatchObject({ open: true, early: true, closeEt: '13:00', closeIsrael: '20:00' })
    expect(session('2027-11-26')).toMatchObject({ open: true, early: true, closeEt: '13:00', closeIsrael: '20:00' })
    expect(session('2026-11-25')).toMatchObject({ open: true, early: false, closeEt: '16:00' })
  })

  it('2027-12-31 is a session', () => {
    expect(session('2027-12-31')).toMatchObject({ open: true, early: false, closeEt: '16:00', covered: true })
  })

  it('prevSession skips Thanksgiving', () => {
    expect(prevSession('2026-11-27')).toBe('2026-11-25')
    expect(prevSession('2027-11-26')).toBe('2027-11-24')
    expect(prevSession('2026-12-01')).toBe('2026-11-30')
  })

  it('Israel time follows both DST rules', () => {
    for (const d of ['2026-03-09', '2026-10-26', '2027-03-15', '2027-11-01']) expect(etToIsrael(d, '09:30'), d).toBe('15:30')
    for (const d of ['2026-03-30', '2026-11-30']) expect(etToIsrael(d, '09:30'), d).toBe('16:30')
    // Edges: Israel springs forward Fri 2026-03-27 and falls back Sun 2026-10-25; the US on 2026-03-08 and 2026-11-01.
    expect(etToIsrael('2026-03-06', '09:30')).toBe('16:30')
    expect(etToIsrael('2026-03-26', '09:30')).toBe('15:30')
    expect(etToIsrael('2026-03-27', '09:30')).toBe('16:30')
    expect(etToIsrael('2026-10-23', '09:30')).toBe('16:30')
    expect(etToIsrael('2026-10-30', '09:30')).toBe('15:30')
    expect(etToIsrael('2026-11-02', '09:30')).toBe('16:30')
  })

  it('firstSessionOfYear(2027) = 01-04', () => {
    expect(firstSessionOfYear(2027)).toBe('2027-01-04')
    expect(firstSessionOfYear(2026)).toBe('2026-01-02')
  })

  it('2028 uncovered', () => {
    expect(session('2028-03-01')).toMatchObject({ open: true, covered: false })
    expect(calendarKnown(2028)).toBe(false)
    expect(firstSessionOfYear(2028)).toBe('2028-01-03')
  })

  it('long-term names are the same functions', () => {
    expect(session).toBe(sessionInfo)
    expect(prevSession).toBe(prevSessionDay)
    expect(etToIsrael).toBe(israelTime)
    expect(etDay(at('2026-12-01T04:30:00Z'))).toBe('2026-11-30')
  })
})

describe('marketClock: NYSE rules and helpers', () => {
  it('matches NYSE Rule 7.2 derived from scratch for 2026 and 2027', () => {
    expect(easter(2026)).toBe('2026-04-05')
    expect(easter(2027)).toBe('2027-03-28')
    for (const y of [2026, 2027]) {
      const r = nyseRules(y)
      expect(Object.keys(NYSE_CLOSED).filter(d => d.startsWith(`${y}`)).sort(), `${y}`).toEqual(r.closed)
      expect(Object.keys(NYSE_EARLY).filter(d => d.startsWith(`${y}`)).sort(), `${y}`).toEqual(r.early)
    }
  })

  it('lists no weekend and no early close on a closed day', () => {
    for (const d of [...Object.keys(NYSE_CLOSED), ...Object.keys(NYSE_EARLY)]) expect([0, 6], d).not.toContain(dow(d))
    for (const d of Object.keys(NYSE_EARLY)) expect(NYSE_CLOSED[d], d).toBeUndefined()
  })

  it('keeps the days around Independence Day and New Year 2028 as full sessions', () => {
    for (const d of ['2026-07-02', '2027-07-02', '2027-12-23', '2027-12-31']) expect(sessionInfo(d), d).toMatchObject({ open: true, early: false })
  })

  it('reports weekends without a holiday name', () => {
    expect(sessionInfo('2026-12-05')).toMatchObject({ open: false, weekend: true, holiday: null, sessionMin: 0, openIsrael: null })
    expect(exitByTime('2026-12-05')).toBeNull()
    expect(exitByTime('2026-12-25')).toBeNull()
    expect(exitByTime('2026-12-01')).toBe('15:55')
  })

  it('counts sessions after the first day up to and including the second', () => {
    expect(sessionsBetween('2026-11-30', '2026-11-30')).toBe(0)
    expect(sessionsBetween('2026-11-30', '2026-12-01')).toBe(1)
    expect(sessionsBetween('2026-11-25', '2026-11-27')).toBe(1)          // Thanksgiving skipped (Day After count across a holiday)
    expect(sessionsBetween('2026-12-24', '2026-12-28')).toBe(1)
    expect(sessionsBetween('2026-12-04', '2026-12-07')).toBe(1)          // Fri → Mon
    expect(sessionsBetween('2026-12-05', '2026-12-06')).toBe(0)          // weekend only
    expect(sessionsBetween('2026-12-28', '2026-12-24')).toBe(-1)
    expect(sessionsBetween('2025-12-31', '2026-12-31')).toBe(251)        // 2026: 261 weekdays − 10 holidays
    expect(sessionsBetween('2026-01-01', '2026-12-31')).toBe(251)        // Jan 1 is a holiday, so the same count
    expect(sessionsBetween('2026-12-31', '2027-12-31')).toBe(251)        // 2027: 261 weekdays − 10 holidays
  })

  it('steps whole sessions forwards and backwards', () => {
    expect(addSessions('2026-11-24', 3)).toBe('2026-11-30')
    expect(addSessions('2026-11-30', -3)).toBe('2026-11-24')
    expect(addSessions('2026-12-25', 0)).toBe('2026-12-25')
    expect(prevSessionDay('2027-01-04')).toBe('2026-12-31')
  })

  it('reads ET and Israel wall clocks from an instant, across DST changes', () => {
    expect(etParts(at('2026-12-01T14:30:00Z'))).toEqual({ day: '2026-12-01', time: '09:30', min: 570, sec: 0, weekday: 2 })
    expect(etParts(new Date('2026-12-02T04:30:15Z'))).toEqual({ day: '2026-12-01', time: '23:30', min: 1410, sec: 15, weekday: 2 })
    expect(etParts(at('2026-03-08T07:00:00Z')).time).toBe('03:00')         // spring forward: 02:00 EST → 03:00 EDT
    expect(etParts(at('2026-11-01T05:30:00Z')).time).toBe('01:30')         // 01:30 EDT
    expect(etParts(at('2026-11-01T06:30:00Z')).time).toBe('01:30')         // 01:30 EST, an hour later
    expect(etParts(at('2026-12-01T05:00:00Z')).time).toBe('00:00')         // midnight is 00, not 24
    expect(zoneParts(at('2026-11-30T21:15:00Z'), ISRAEL_ZONE)).toMatchObject({ day: '2026-11-30', time: '23:15' })
  })

  it('converts wall times between zones, including a date roll-over', () => {
    expect(etInstant('2026-12-01', '09:30')).toBe(at('2026-12-01T14:30:00Z'))
    expect(etInstant('2026-07-01', '09:30')).toBe(at('2026-07-01T13:30:00Z'))
    expect(zonedInstant('2026-12-01', '16:30', ISRAEL_ZONE)).toBe(at('2026-12-01T14:30:00Z'))
    expect(zoneTime('2026-12-01', '16:30', ISRAEL_ZONE, ET_ZONE)).toBe('09:30')
    expect(zoneTime('2026-12-01', '18:00', ET_ZONE, ISRAEL_ZONE)).toBe('01:00')
    expect(zoneParts(zonedInstant('2026-12-01', '18:00', ET_ZONE), ISRAEL_ZONE).day).toBe('2026-12-02')
    expect(israelTime('2026-12-01', '16:30')).toBe('23:30')                // the evening scan
  })

  it('gives the phase and the next open or close', () => {
    const pre = phaseAt(at('2026-12-01T12:20:00Z'))
    expect(pre).toMatchObject({ phase: 'pre', day: '2026-12-01', et: '07:20', israel: '14:20' })
    expect(pre.next).toEqual({ kind: 'open', day: '2026-12-01', et: '09:30', israel: '16:30', at: at('2026-12-01T14:30:00Z'), inMin: 130 })

    const open = phaseAt(new Date('2026-12-01T15:05:00Z'))
    expect(open).toMatchObject({ phase: 'open', et: '10:05', minEt: 605, israel: '17:05' })
    expect(open.next).toMatchObject({ kind: 'close', day: '2026-12-01', et: '16:00', israel: '23:00', inMin: 355 })

    const tonight = phaseAt(at('2026-11-30T21:15:00Z'))                   // Mon 30 Nov, 23:15 Israel
    expect(tonight).toMatchObject({ phase: 'post', day: '2026-11-30', et: '16:15', israel: '23:15' })
    expect(tonight.next).toMatchObject({ kind: 'open', day: '2026-12-01', et: '09:30', israel: '16:30', inMin: 1035 })

    const xmas = phaseAt(at('2026-12-25T15:00:00Z'))
    expect(xmas).toMatchObject({ phase: 'closed', day: '2026-12-25' })
    expect(xmas.session.holiday).toBe('Christmas')
    expect(xmas.next).toMatchObject({ kind: 'open', day: '2026-12-28', israel: '16:30' })

    expect(phaseAt(at('2026-12-05T15:00:00Z'))).toMatchObject({ phase: 'closed', next: { day: '2026-12-07' } })
  })

  it('switches phase on the exact minute and at the early close', () => {
    expect(phaseAt(at('2026-12-01T14:29:59Z')).phase).toBe('pre')
    expect(phaseAt(at('2026-12-01T14:30:00Z')).phase).toBe('open')
    expect(phaseAt(at('2026-12-01T20:59:59Z')).phase).toBe('open')
    expect(phaseAt(at('2026-12-01T21:00:00Z')).phase).toBe('post')
    const half = phaseAt(at('2026-11-27T17:59:00Z'))
    expect(half).toMatchObject({ phase: 'open', next: { kind: 'close', et: '13:00', israel: '20:00', inMin: 1 } })
    expect(phaseAt(at('2026-11-27T18:00:00Z'))).toMatchObject({ phase: 'post', next: { day: '2026-11-30' } })
    expect(phaseAt(at('2026-03-16T13:30:00Z'))).toMatchObject({ phase: 'open', israel: '15:30' })   // DST gap week
  })

  it('serialises the calendar for the worker', () => {
    const json = JSON.parse(JSON.stringify(NYSE_CALENDAR))
    expect(json).toEqual({ v: 1, tz: 'America/New_York', years: [2026, 2027], open: '09:30', close: '16:00', earlyClose: '13:00', closed: { ...NYSE_CLOSED }, early: { ...NYSE_EARLY } })
    expect(Object.keys(json.closed)).toHaveLength(20)
  })

  it('parses times and rejects malformed input', () => {
    expect(timeToMin('09:30')).toBe(570)
    expect(timeToMin('9:30')).toBe(570)
    expect(minToTime(775)).toBe('12:55')
    expect(() => timeToMin('24:00')).toThrow(RangeError)
    expect(() => minToTime(1440)).toThrow(RangeError)
    expect(() => sessionInfo('2026-02-30')).toThrow(RangeError)
    expect(() => nextSessionDay('2026/12/01')).toThrow(RangeError)
    expect(() => etParts(Number.NaN)).toThrow(RangeError)
    expect(() => addSessions('2026-12-01', 1.5)).toThrow(RangeError)
  })
})
