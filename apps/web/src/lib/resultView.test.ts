import { describe, expect, it } from 'vitest'
import { checksStatus, dayLabel, emptyKind, FRESH_SYMBOL, freshLine, freshness, latestClosedSession, hasOpenManualCheck, newestBarDay, QUALITY_KEYS, scanState, sentAt, validLevels, type ScanStateInput } from './resultView'
import { planQuality } from './planRisk'
import { toDailyScan } from './tws'

// 2026-12-02 is a Wednesday. 21:30 UTC = 16:30 ET (after the close); 14:00 UTC = 09:00 ET (before the open).
const afterClose = Date.UTC(2026, 11, 2, 21, 30)
const beforeOpen = Date.UTC(2026, 11, 2, 14, 0)

describe('latestClosedSession', () => {
  it('is today after the close and the previous session before it', () => {
    expect(latestClosedSession(afterClose)).toBe('2026-12-02')
    expect(latestClosedSession(beforeOpen)).toBe('2026-12-01')
  })
  it('skips the weekend and holidays', () => {
    // Monday 2026-11-30 09:00 ET → Friday 2026-11-27 (early close day after Thanksgiving)
    expect(latestClosedSession(Date.UTC(2026, 10, 30, 14, 0))).toBe('2026-11-27')
  })
  it('is null outside the built-in calendar', () => {
    expect(latestClosedSession(Date.UTC(2030, 0, 10, 22, 0))).toBeNull()
  })
})

describe('freshness', () => {
  it('current when computed from the newest closed session', () => {
    expect(freshness('2026-12-02', afterClose)).toMatchObject({ kind: 'current', behind: 0 })
    expect(freshness('2026-12-01', beforeOpen).kind).toBe('current')
  })
  it('counts sessions closed since the bar day', () => {
    expect(freshness('2026-12-01', afterClose)).toMatchObject({ kind: 'behind', behind: 1, expectedDay: '2026-12-02' })
    expect(freshness('2026-11-25', afterClose)).toMatchObject({ kind: 'behind', behind: 4 }) // 27, 30, 1, 2 (26 is Thanksgiving)
    expect(freshLine(freshness('2026-12-01', afterClose)).key).toBe('One newer session closed since')
    expect(freshLine(freshness('2026-11-25', afterClose))).toEqual({ key: '{n} newer sessions closed since', vars: { n: 4 } })
  })
  it('unknown with a reason when there is no date or no calendar', () => {
    expect(freshness(null, afterClose)).toMatchObject({ kind: 'unknown', reason: 'no-date' })
    expect(freshness('not a day', afterClose)).toMatchObject({ kind: 'unknown', reason: 'no-date' })
    expect(freshness('2025-06-02', afterClose)).toMatchObject({ kind: 'unknown', reason: 'calendar', barDay: '2025-06-02' })
    expect(freshLine(freshness(null, afterClose)).key).toBe('Data time unknown')
  })
  it("today's unfinished bar during the session is 'open', never current (review S3-5)", () => {
    const duringSession = Date.UTC(2026, 11, 2, 16, 0) // 11:00 ET
    expect(freshness('2026-12-02', duringSession)).toMatchObject({ kind: 'open', expectedDay: '2026-12-01', behind: 0 })
    expect(freshLine(freshness('2026-12-02', duringSession)).key).toBe('Includes today’s unfinished session')
    expect(FRESH_SYMBOL.open).toBe('!')
  })
})

describe('sentAt', () => {
  it('never takes the device-clock fallback of toDailyScan (tws.ts:79)', () => {
    const empty = toDailyScan('2026-12-01', [])
    expect(empty.at).toBeNull()
    expect(empty.scan.fetchedAt).toBeTruthy() // filled with "now" by tws.ts
    expect(sentAt('ibkr', empty, empty.scan.fetchedAt)).toBeNull()
  })
  it('uses the worker time for IBKR and the function time for FMP', () => {
    expect(sentAt('ibkr', { at: '2026-12-01T21:40:00Z' }, null)).toBe('2026-12-01T21:40:00Z')
    expect(sentAt('fmp', null, '2026-12-01T22:00:00Z')).toBe('2026-12-01T22:00:00Z')
    expect(sentAt('fmp', null, 'garbage')).toBeNull()
    expect(sentAt('ibkr', null, '2026-12-01T22:00:00Z')).toBeNull()
  })
})

describe('newestBarDay / dayLabel', () => {
  it('takes the newest last-bar date', () => {
    expect(newestBarDay([{ bars: [['2026-11-30', 1], ['2026-12-01', 1]] }, { bars: [] }, {}, { bars: [['2026-11-27', 1]] }])).toBe('2026-12-01')
    expect(newestBarDay([])).toBeNull()
    expect(newestBarDay(null)).toBeNull()
  })
  it('formats DD.MM.YYYY', () => {
    expect(dayLabel('2026-12-01')).toBe('01.12.2026')
    expect(dayLabel(null)).toBeNull()
  })
})

describe('validLevels', () => {
  it('accepts a complete long set only', () => {
    const ok = { entry: 10, stop: 9, target: 13, rr: 3 }
    expect(validLevels(ok)).toBe(ok)
    expect(validLevels(null)).toBeNull()
    expect(validLevels({ entry: 10, stop: 0, target: 13 })).toBeNull()
    expect(validLevels({ entry: 10, stop: 11, target: 13 })).toBeNull()
    expect(validLevels({ entry: 10, stop: 9, target: 10 })).toBeNull()
    expect(validLevels({ entry: NaN, stop: 9, target: 13 })).toBeNull()
  })
})

describe('checksStatus', () => {
  it('states what passed, never a grade', () => {
    expect(checksStatus([{ pass: true }, { pass: true }])).toEqual({ tone: 'ok', symbol: '✓', key: 'All {m} conditions met', vars: { m: 2 } })
    expect(checksStatus([{ pass: true }, { pass: false }]).key).toBe('One of {m} conditions not met')
    expect(checksStatus([{ pass: false }, { pass: false }, { pass: true }])).toMatchObject({ key: '{n} of {m} conditions not met', vars: { n: 2, m: 3 } })
  })
  it('QUALITY_KEYS follows planQuality: A = required and preferred pass, B = required pass', () => {
    const req = { level: 'required', pass: true } as never
    const prefFail = { level: 'preferred', pass: false } as never
    const prefUnknown = { level: 'preferred', pass: null } as never
    expect(planQuality([req]).quality).toBe('A')
    expect(planQuality([req, prefFail]).quality).toBe('B')
    expect(planQuality([req, prefUnknown]).quality).toBe('B')
    expect(QUALITY_KEYS).toEqual({ A: 'All computed checks passed', B: 'No required check failed' })
  })
  it('A skips manual checks, so the chip adds that a check by hand remains (review S3-1)', () => {
    const req = { level: 'required', pass: true } as never
    const manual = { level: 'manual', pass: null } as never
    expect(planQuality([req, manual]).quality).toBe('A')
    expect(hasOpenManualCheck([req, manual])).toBe(true)
    expect(hasOpenManualCheck([req])).toBe(false)
    expect(hasOpenManualCheck([req, { level: 'manual', pass: true } as never])).toBe(false)
  })
  it('B is given when a required check could not be computed, so B never says it passed (review S3-2)', () => {
    expect(planQuality([{ level: 'required', pass: null } as never])).toMatchObject({ verdict: 'ok', quality: 'B' })
    expect(QUALITY_KEYS.B).not.toMatch(/passed/)
  })
})

describe('scanState / emptyKind', () => {
  const base: ScanStateInput = { demo: false, loaded: true, error: null, hasScan: true, total: 10, withoutBars: 0, freshness: freshness('2026-12-02', afterClose), matches: 0 }
  it('separates not run, failed, stale, missing and zero matches', () => {
    expect(scanState({ ...base, hasScan: false })).toEqual({ kind: 'not-run' })
    expect(emptyKind(scanState({ ...base, hasScan: false }))).toBe('not-run')
    expect(scanState({ ...base, hasScan: false, error: 'boom' })).toEqual({ kind: 'failed', message: 'boom' })
    expect(emptyKind(scanState(base))).toBe('no-matches')
    expect(emptyKind(scanState({ ...base, freshness: freshness('2026-11-30', afterClose) }))).toBe('stale')
    expect(emptyKind(scanState({ ...base, withoutBars: 3 }))).toBe('missing')
    expect(emptyKind(scanState({ ...base, total: 0 }))).toBe('missing')
  })
  it('has no empty state when there are matches, but keeps the issue for a banner', () => {
    const s = scanState({ ...base, matches: 2, withoutBars: 1 })
    expect(s).toEqual({ kind: 'ready', issue: 'missing', matches: 2 })
    expect(emptyKind(s)).toBeNull()
  })
  it('demo and loading come first', () => {
    expect(scanState({ ...base, demo: true }).kind).toBe('demo')
    expect(scanState({ ...base, loaded: false }).kind).toBe('loading')
  })
})
