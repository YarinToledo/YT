import { describe, expect, it } from 'vitest'
import {
  dueScanDay, scanDecision,
  authorize, causeOf, classify, CONN_STATES, decide, DISCONNECT_CONFIRM_MIN, durationHe, INITIAL_STATE, israelStamp, parseBeat, parseState, silenceWindow,
  SILENT_CLOSED_MIN, SILENT_SESSION_MIN, SILENT_WEEKDAY_MIN, type Beat, type WatchState,
} from './logic.ts'

// 2026-12-02 is a Wednesday session; Israel is UTC+2, New York UTC-5 (09:30 ET = 14:30 UTC = 16:30 Israel).
const at = (iso: string) => Date.parse(iso)
const beat = (iso: string, connected: boolean | null = true): Beat => ({ at: iso, connected })
const SECRET = 'x'.repeat(30)

describe('authorize', () => {
  it('accepts only the exact cron secret', () => {
    expect(authorize(SECRET, SECRET)).toEqual({ ok: true })
    expect(authorize('y'.repeat(30), SECRET)).toMatchObject({ ok: false, status: 401 })
    expect(authorize(null, SECRET)).toMatchObject({ ok: false, status: 401 })
    expect(authorize(SECRET.slice(1), SECRET)).toMatchObject({ ok: false, status: 401 })
  })
  it('fails closed when the secret is missing or short, without echoing it', () => {
    const r = authorize('short', 'short')
    expect(r).toMatchObject({ ok: false, status: 500 })
    expect(JSON.stringify(r)).not.toContain('"short"')
    expect(authorize(SECRET, undefined)).toMatchObject({ ok: false, status: 500 })
  })
})

describe('parseBeat / parseState', () => {
  it('reads the worker heartbeat shape', () => {
    expect(parseBeat({ v: 2, connected: false, at: '2026-12-02T09:00:00-05:00' }, '2026-12-02T14:00:01Z')).toEqual({ at: '2026-12-02T14:00:01Z', connected: false })
    expect(parseBeat({ connected: true, at: '2026-12-02T09:00:00-05:00' }, null)).toEqual({ at: '2026-12-02T09:00:00-05:00', connected: true })
    expect(parseBeat({ v: 2 }, 'nope')).toBeNull()
    expect(parseBeat(null, '2026-12-02T14:00:00Z')).toBeNull()
    expect(parseBeat([], '2026-12-02T14:00:00Z')).toBeNull()
  })
  it('falls back to the initial state', () => {
    expect(parseState(null)).toEqual(INITIAL_STATE)
    expect(parseState({ status: 'weird' }).status).toBe('ok')
    expect(parseState({ status: 'silent', since: '2026-12-02T05:14:00Z', last_sent: null, last_beat_at: '2026-12-02T05:14:00Z' }))
      .toEqual({ status: 'silent', since: '2026-12-02T05:14:00Z', lastSent: null, lastBeatAt: '2026-12-02T05:14:00Z' })
  })
})

describe('silenceWindow', () => {
  it('uses 20 min from 30 min before the open to the close', () => {
    expect(silenceWindow(at('2026-12-02T14:00:00Z'))).toEqual({ kind: 'session', limitMin: SILENT_SESSION_MIN })   // 09:00 ET
    expect(silenceWindow(at('2026-12-02T20:59:00Z'))).toEqual({ kind: 'session', limitMin: SILENT_SESSION_MIN })   // 15:59 ET
  })
  it('uses 3 h on other weekday hours', () => {
    expect(silenceWindow(at('2026-12-02T13:59:00Z')).kind).toBe('weekday')   // 08:59 ET
    expect(silenceWindow(at('2026-12-02T21:00:00Z'))).toEqual({ kind: 'weekday', limitMin: SILENT_WEEKDAY_MIN })   // 16:00 ET
  })
  it('ends the window at an early close', () => {
    expect(silenceWindow(at('2026-11-27T18:30:00Z')).kind).toBe('weekday')   // day after Thanksgiving, 13:30 ET
  })
  it('uses 24 h on weekends and holidays', () => {
    expect(silenceWindow(at('2026-12-05T16:00:00Z'))).toEqual({ kind: 'closed', limitMin: SILENT_CLOSED_MIN })   // Saturday
    expect(silenceWindow(at('2026-12-25T16:00:00Z')).kind).toBe('closed')   // Christmas
  })
})

describe('classify', () => {
  const now = at('2026-12-02T16:00:00Z')   // 11:00 ET, session
  it('is ok with a fresh connected beat', () => {
    expect(classify(beat('2026-12-02T15:50:00Z'), INITIAL_STATE, now)).toMatchObject({ status: 'ok', ageMin: 10 })
  })
  it('is silent past 20 min in the session', () => {
    expect(classify(beat('2026-12-02T15:39:00Z'), INITIAL_STATE, now)).toMatchObject({ status: 'silent', ageMin: 21 })
    expect(classify(beat('2026-12-02T15:40:00Z'), INITIAL_STATE, now).status).toBe('ok')
  })
  it('allows 3 h on a weekday night and 24 h on a weekend', () => {
    expect(classify(beat('2026-12-02T23:00:00Z'), INITIAL_STATE, at('2026-12-03T01:30:00Z')).status).toBe('ok')    // 2.5 h
    expect(classify(beat('2026-12-02T23:00:00Z'), INITIAL_STATE, at('2026-12-03T02:01:00Z')).status).toBe('silent')
    expect(classify(beat('2026-12-05T10:00:00Z'), INITIAL_STATE, at('2026-12-06T09:00:00Z')).status).toBe('ok')    // Sat→Sun, 23 h
    expect(classify(beat('2026-12-05T10:00:00Z'), INITIAL_STATE, at('2026-12-06T10:01:00Z')).status).toBe('silent')
  })
  it('is silent with no beat ever, and uses the stored beat when the rows were pruned', () => {
    expect(classify(null, INITIAL_STATE, now)).toMatchObject({ status: 'silent', ageMin: null, beatAt: null })
    const prev: WatchState = { ...INITIAL_STATE, lastBeatAt: '2026-12-02T15:55:00Z' }
    expect(classify(null, prev, now)).toMatchObject({ status: 'ok', beatAt: '2026-12-02T15:55:00Z' })
  })
  it('is disconnected when a fresh beat says connected=false in the session', () => {
    expect(classify(beat('2026-12-02T15:58:00Z', false), INITIAL_STATE, now).status).toBe('disconnected')
    expect(classify(beat('2026-12-02T15:58:00Z', null), INITIAL_STATE, now).status).toBe('ok')
  })
  it('does not open a disconnect at night, but keeps an open one', () => {
    const night = at('2026-12-03T04:00:00Z')
    expect(classify(beat('2026-12-03T03:55:00Z', false), INITIAL_STATE, night).status).toBe('ok')
    expect(classify(beat('2026-12-03T03:55:00Z', false), { ...INITIAL_STATE, status: 'disconnected' }, night).status).toBe('disconnected')
  })
})

describe('decide', () => {
  it('sends one message when the worker goes silent, then nothing while it stays silent', () => {
    const b = beat('2026-12-02T05:14:00Z')   // 07:14 Israel
    const first = decide(b, INITIAL_STATE, at('2026-12-02T14:40:00Z'))   // 09:40 ET
    expect(first.send).toBe('down')
    expect(first.text).toContain('ה-worker שותק מאז 07:14')
    expect(first.text).toContain('שעון ישראל')
    expect(first.next).toMatchObject({ status: 'silent', since: '2026-12-02T05:14:00Z', lastSent: '2026-12-02T14:40:00.000Z' })
    const second = decide(b, first.next, at('2026-12-02T14:45:00Z'))
    expect(second.send).toBeNull()
    expect(second.next).toEqual(first.next)
  })
  it('sends one "back" message with how long it was silent', () => {
    const prev: WatchState = { status: 'silent', since: '2026-12-02T05:14:00Z', lastSent: '2026-12-02T14:40:00Z', lastBeatAt: '2026-12-02T05:14:00Z' }
    const d = decide(beat('2026-12-02T06:22:00Z'), prev, at('2026-12-02T06:25:00Z'))
    expect(d.send).toBe('back')
    expect(d.text).toContain('חזר')
    expect(d.text).toContain('08:22')
    expect(d.text).toContain('1 שע׳ ו-11 דק׳')
    expect(d.next).toMatchObject({ status: 'ok', since: null, lastBeatAt: '2026-12-02T06:22:00Z' })
    expect(decide(beat('2026-12-02T06:30:00Z'), d.next, at('2026-12-02T06:35:00Z')).send).toBeNull()
  })
  it('reports a disconnect once it lasted the confirm time, and its recovery', () => {
    expect(DISCONNECT_CONFIRM_MIN).toBe(10)
    const first = decide(beat('2026-12-02T15:58:00Z', false), INITIAL_STATE, at('2026-12-02T16:00:00Z'))
    expect(first.send).toBeNull()
    expect(first.next).toMatchObject({ status: 'ok', since: '2026-12-02T15:58:00Z' })
    const still = decide(beat('2026-12-02T16:03:00Z', false), first.next, at('2026-12-02T16:05:00Z'))
    expect(still.send).toBeNull()
    const down = decide(beat('2026-12-02T16:08:00Z', false), still.next, at('2026-12-02T16:10:00Z'))
    expect(down.send).toBe('down')
    expect(down.text).toContain('TWS: לא מחובר')
    expect(down.next).toMatchObject({ status: 'disconnected', since: '2026-12-02T15:58:00Z' })
    const back = decide(beat('2026-12-02T16:18:00Z', true), down.next, at('2026-12-02T16:20:00Z'))
    expect(back.send).toBe('back')
    expect(back.text).toContain('TWS מחובר שוב')
  })
  it('sends nothing while the TWS link flaps every cycle', () => {
    let state: WatchState = INITIAL_STATE
    const sent: string[] = []
    for (let i = 0; i < 12; i++) {
      const t = Date.parse('2026-12-02T15:00:00Z') + i * 5 * 60_000   // 10:00-10:55 ET, session
      const d = decide(beat(new Date(t - 60_000).toISOString(), i % 2 === 1), state, t)
      if (d.send) sent.push(d.send)
      state = d.next
    }
    expect(sent).toEqual([])
    expect(state).toMatchObject({ status: 'ok', since: null })
  })
  it('a pending disconnect that goes silent is reported as silent', () => {
    const prev: WatchState = { status: 'ok', since: '2026-12-02T15:58:00Z', lastSent: null, lastBeatAt: '2026-12-02T15:58:00Z' }
    const d = decide(null, prev, at('2026-12-02T16:30:00Z'))
    expect(d.send).toBe('down')
    expect(d.next).toMatchObject({ status: 'silent', since: '2026-12-02T15:58:00Z' })
  })
  it('does not send a false "back" at the close when the limit grows (same old beat)', () => {
    const old = beat('2026-12-02T20:25:00Z')   // 15:25 ET
    const down = decide(old, INITIAL_STATE, at('2026-12-02T20:50:00Z'))   // 15:50 ET, session: 25 > 20
    expect(down.send).toBe('down')
    const close = decide(old, down.next, at('2026-12-02T21:00:00Z'))   // 16:00 ET, weekday limit 180
    expect(close.send).toBeNull()
    expect(close.next).toMatchObject({ status: 'silent', since: '2026-12-02T20:25:00Z' })
    const evening = decide(old, close.next, at('2026-12-02T23:30:00Z'))   // 18:30 ET
    expect(evening.send).toBeNull()
    const back = decide(beat('2026-12-02T23:40:00Z'), evening.next, at('2026-12-02T23:45:00Z'))
    expect(back.send).toBe('back')
  })
  it('does not send a false "back" from Friday evening into Saturday', () => {
    const old = beat('2026-12-04T22:00:00Z')   // Fri 17:00 ET
    const down = decide(old, INITIAL_STATE, at('2026-12-05T01:05:00Z'))   // Fri 20:05 ET, weekday: 185 > 180
    expect(down.send).toBe('down')
    const sat = decide(old, down.next, at('2026-12-05T05:05:00Z'))   // Sat 00:05 ET, closed limit 1440
    expect(sat.send).toBeNull()
    expect(sat.next.status).toBe('silent')
    expect(decide(old, sat.next, at('2026-12-05T23:00:00Z')).send).toBeNull()   // still the same beat
  })
  it('stays quiet when a disconnect turns into silence and keeps the start time', () => {
    const prev: WatchState = { status: 'disconnected', since: '2026-12-02T15:58:00Z', lastSent: '2026-12-02T16:00:00Z', lastBeatAt: '2026-12-02T15:58:00Z' }
    const d = decide(null, prev, at('2026-12-02T16:30:00Z'))
    expect(d.send).toBeNull()
    expect(d.next).toMatchObject({ status: 'silent', since: '2026-12-02T15:58:00Z' })
  })
  it('says so when no heartbeat was ever seen', () => {
    const d = decide(null, INITIAL_STATE, at('2026-12-02T16:00:00Z'))
    expect(d.send).toBe('down')
    expect(d.text).toContain('אין אף סימן חיים')
  })
})

describe('formatting', () => {
  it('durations in Hebrew', () => {
    expect(durationHe(45)).toBe('45 דק׳')
    expect(durationHe(120)).toBe('2 שע׳')
    expect(durationHe(125)).toBe('2 שע׳ ו-5 דק׳')
    expect(durationHe(10 * 1440 + 60)).toBe('10 ימים ו-1 שע׳')
  })
  it('Israel time with the date when it is another day', () => {
    expect(israelStamp('2026-12-02T05:14:00Z', at('2026-12-02T10:00:00Z'))).toBe('07:14')
    expect(israelStamp('2026-11-21T05:14:00Z', at('2026-12-02T10:00:00Z'))).toBe('21.11 07:14')
  })
})

describe('late after-close scan', () => {
  // December: New York is UTC-5. 2026-12-03 is a Thursday (full day, close 16:00 ET).
  const et = (day: string, time: string) => Date.parse(`${day}T${time}:00-05:00`)
  it('is not due before 17:15 ET', () => {
    expect(dueScanDay(et('2026-12-03', '17:10'))).toBeNull()
    expect(scanDecision(et('2026-12-03', '17:10'), '2026-12-02', null).day).toBeNull()
  })
  it('alerts once when the day’s scan is missing after 17:15 ET', () => {
    const now = et('2026-12-03', '17:20')
    const d = scanDecision(now, '2026-12-02', null)
    expect(d.day).toBe('2026-12-03')
    expect(d.text).toContain('03.12')
    expect(d.text).toContain('TOLEDO TRADING TEAM')
    expect(scanDecision(now, '2026-12-02', '2026-12-03').day).toBeNull()
  })
  it('says nothing when the scan is in', () => {
    expect(scanDecision(et('2026-12-03', '17:20'), '2026-12-03', null).day).toBeNull()
  })
  it('says nothing on a weekend', () => {
    expect(dueScanDay(et('2026-12-05', '20:00'))).toBeNull()
  })
  it('uses the early close on a half day (2026-11-27 closes 13:00 ET)', () => {
    expect(dueScanDay(et('2026-11-27', '14:10'))).toBeNull()
    expect(dueScanDay(et('2026-11-27', '14:20'))).toBe('2026-11-27')
  })
})

describe('data held by another IBKR login', () => {
  it('reads blocked from the heartbeat and says what to do', () => {
    const b = parseBeat({ v: 2, connected: false, blocked: true }, '2026-12-02T15:58:00Z')!
    expect(b).toEqual({ at: '2026-12-02T15:58:00Z', connected: false, blocked: true })
    const first = decide(b, INITIAL_STATE, at('2026-12-02T15:59:00Z'))
    expect(first.send).toBeNull()                                   // a short look at the phone sends nothing
    const down = decide({ ...b, at: '2026-12-02T16:10:00Z' }, first.next, at('2026-12-02T16:10:00Z'))
    expect(down.send).toBe('down')
    expect(down.text).toContain('חיבור אחר')
    expect(down.text).not.toContain('TWS: לא מחובר')
  })
  it('a plain disconnect from an older worker (no conn) reads as TWS down', () => {
    const prev: WatchState = { ...INITIAL_STATE, since: '2026-12-02T15:40:00Z' }
    expect(decide(beat('2026-12-02T16:00:00Z', false), prev, at('2026-12-02T16:00:00Z')).text).toContain('TWS: לא מחובר')
  })
})

describe('TWS logged in to a live account (worker refuses: paper only)', () => {
  const b = parseBeat({ v: 2, connected: false, blocked: false, live_account: true }, '2026-12-02T15:58:00Z')!
  it('reads live_account from the heartbeat', () => {
    expect(b).toEqual({ at: '2026-12-02T15:58:00Z', connected: false, liveAccount: true })
    expect(parseBeat({ v: 2, connected: false, live_account: 'yes' }, '2026-12-02T15:58:00Z')).toEqual({ at: '2026-12-02T15:58:00Z', connected: false })
  })
  it('tells at once (no DISCONNECT_CONFIRM_MIN wait) that TWS is on a live account, not that it is disconnected', () => {
    const d = decide(b, INITIAL_STATE, at('2026-12-02T15:59:00Z'))
    expect(d.send).toBe('down')
    expect(d.next.status).toBe('disconnected')
    expect(d.text).toContain('חשבון אמיתי')
    expect(d.text).toContain('paper')
    expect(d.text).not.toContain('TWS: לא מחובר')
    expect(d.text).not.toContain('חיבור אחר')
  })
  it('back on paper: the usual message that TWS is connected again', () => {
    const d = decide(b, INITIAL_STATE, at('2026-12-02T15:59:00Z'))
    const back = decide(beat('2026-12-02T16:20:00Z', true), d.next, at('2026-12-02T16:20:00Z'))
    expect(back.send).toBe('back')
    expect(back.text).toContain('TWS מחובר שוב')
  })
})

describe('live account outside the session window', () => {
  it('alerts at once on a weekend too (a plain disconnect there stays quiet)', () => {
    const sat = '2026-12-12T15:00:00Z'
    const live = parseBeat({ v: 2, connected: false, live_account: true }, sat)!
    const d = decide(live, INITIAL_STATE, at(sat))
    expect(d.check.window.kind).toBe('closed')
    expect(d.send).toBe('down')
    expect(d.text).toContain('חשבון אמיתי')
    expect(decide(beat(sat, false), INITIAL_STATE, at(sat)).send).toBeNull()
  })
})


// The worker's connection state (heartbeat `conn`, `conn_since`; worker.py conn_state). One cause per message, with the
// same "what to do" wording as the site's status panel (apps/web i18n, PR #97).
describe('connection state (conn) from the worker', () => {
  const SESSION = '2026-12-02T16:00:00Z'   // 11:00 ET, Wednesday session; 18:00 Israel
  const hb = (conn: string, connSince: string | null, at = SESSION, extra: Record<string, unknown> = {}) =>
    parseBeat({ v: 2, connected: conn === 'ok' || conn === 'no_slot', conn, conn_since: connSince, ...extra }, at)!

  it('reads conn and conn_since; an unknown conn or a bad time is left out', () => {
    expect(parseBeat({ v: 2, connected: false, conn: 'other_ip', conn_since: '2026-12-02T10:40:00-05:00' }, SESSION))
      .toEqual({ at: SESSION, connected: false, conn: 'other_ip', connSince: '2026-12-02T10:40:00-05:00' })
    expect(parseBeat({ v: 2, connected: true, conn: 'sideways', conn_since: '2026-12-02T10:40:00-05:00' }, SESSION))
      .toEqual({ at: SESSION, connected: true })
    expect(parseBeat({ v: 2, connected: true, conn: 'ok', conn_since: 'yesterday' }, SESSION)).toEqual({ at: SESSION, connected: true, conn: 'ok' })
    for (const c of CONN_STATES) expect(parseBeat({ conn: c }, SESSION)!.conn).toBe(c)
    expect(CONN_STATES).toEqual(['ok', 'no_slot', 'tws_down', 'live_account', 'ibkr_link', 'other_ip'])
  })

  it('conn wins over the older flags: ok and no_slot are fine, the four others are a cause', () => {
    expect(causeOf(hb('ok', null))).toBeNull()
    expect(causeOf(hb('no_slot', null))).toBeNull()
    expect(causeOf(parseBeat({ connected: false, blocked: true, conn: 'ok' }, SESSION))).toBeNull()
    for (const c of ['tws_down', 'live_account', 'ibkr_link', 'other_ip'] as const) expect(causeOf(hb(c, null))).toBe(c)
  })

  it('without conn (an older worker) the old flags still decide', () => {
    expect(causeOf(parseBeat({ connected: false, live_account: true, blocked: true }, SESSION))).toBe('live_account')
    expect(causeOf(parseBeat({ connected: false, blocked: true }, SESSION))).toBe('other_ip')
    expect(causeOf(parseBeat({ connected: false }, SESSION))).toBe('tws_down')
    expect(causeOf(parseBeat({ connected: true }, SESSION))).toBeNull()
    expect(causeOf(parseBeat({ connected: null }, SESSION))).toBeNull()
    expect(causeOf(parseBeat({ connected: false, conn: 'sideways' }, SESSION))).toBe('tws_down')
    expect(causeOf(null)).toBeNull()
  })

  it.each([
    ['tws_down', 'לא מחובר', 'פתח את TWS במק והתחבר לחשבון הדמו (paper).'],
    ['ibkr_link', 'איבד את הקשר ל־IBKR', 'בדרך כלל זו בעיה באינטרנט. בדוק את החיבור של המק. TWS מתחבר מחדש לבד.'],
    ['other_ip', 'חשבון IBKR פתוח בחיבור אחר', 'IBKR נותן את הנתונים לחיבור אחר. התנתק בטלפון או באתר, ובדוק שהמק לא מחובר דרך נקודה חמה או VPN.'],
    ['live_account', 'מחובר לחשבון אמיתי', 'השירות לא עובד מול חשבון אמיתי. התנתק מ־TWS והתחבר לחשבון הדמו (paper).'],
  ])('%s in the session: one message with its title, since when, and the one thing to do', (conn, title, todo) => {
    const d = decide(hb(conn, '2026-12-02T10:45:00-05:00'), INITIAL_STATE, at(SESSION))   // 15 min ago
    expect(d.send).toBe('down')
    expect(d.text).toContain(`TWS: ${title} מאז 17:45 (שעון ישראל)`)
    expect(d.text).toContain(`מה לעשות: ${todo}`)
    expect(d.next).toMatchObject({ status: 'disconnected', since: '2026-12-02T10:45:00-05:00' })
    const again = decide(hb(conn, '2026-12-02T10:45:00-05:00', '2026-12-02T16:05:00Z'), d.next, at('2026-12-02T16:05:00Z'))
    expect(again.send).toBeNull()
  })

  it('the 10 minutes run from conn_since, so a state that began before this run counts', () => {
    const young = decide(hb('other_ip', '2026-12-02T10:55:00-05:00'), INITIAL_STATE, at(SESSION))   // 5 min
    expect(young.send).toBeNull()
    expect(young.next).toMatchObject({ status: 'ok', since: '2026-12-02T10:55:00-05:00' })
    const confirmed = decide(hb('other_ip', '2026-12-02T10:55:00-05:00', '2026-12-02T16:05:00Z'), young.next, at('2026-12-02T16:05:00Z'))
    expect(confirmed.send).toBe('down')
    const noSince = decide(hb('other_ip', null), INITIAL_STATE, at(SESSION))
    expect(noSince.send).toBeNull()
    expect(noSince.next.since).toBe(SESSION)
  })

  it('live_account is sent at once, also outside the session; the other causes stay quiet at night and on weekends', () => {
    const night = '2026-12-03T08:00:00Z'   // 03:00 ET: TWS restarts every night
    const sat = '2026-12-12T15:00:00Z'     // weekend maintenance
    for (const t of [night, sat]) {
      for (const c of ['tws_down', 'ibkr_link', 'other_ip']) expect(decide(hb(c, '2026-12-01T00:00:00Z', t), INITIAL_STATE, at(t)).send).toBeNull()
      const live = decide(hb('live_account', t, t), INITIAL_STATE, at(t))
      expect(live.send).toBe('down')
      expect(live.text).toContain('מחובר לחשבון אמיתי')
    }
  })

  it('a state that began at night and is still there in the pre-open window is reported then', () => {
    const preOpen = '2026-12-02T14:05:00Z'   // 09:05 ET, 25 min before the open
    const d = decide(hb('tws_down', '2026-12-02T03:00:00-05:00', preOpen), INITIAL_STATE, at(preOpen))
    expect(d.send).toBe('down')
    expect(d.text).toContain('מאז 10:00')
  })

  it('a change of cause while still down sends nothing new (until the cause is stored)', () => {
    const down = decide(hb('tws_down', '2026-12-02T10:45:00-05:00'), INITIAL_STATE, at(SESSION))
    expect(down.send).toBe('down')
    const other = decide(hb('other_ip', '2026-12-02T11:02:00-05:00', '2026-12-02T16:20:00Z'), down.next, at('2026-12-02T16:20:00Z'))
    expect(other.send).toBeNull()
    expect(other.next).toMatchObject({ status: 'disconnected', since: '2026-12-02T10:45:00-05:00' })
  })

  it('no_slot after a cause is "back"', () => {
    const down = decide(hb('ibkr_link', '2026-12-02T10:45:00-05:00'), INITIAL_STATE, at(SESSION))
    const back = decide(hb('no_slot', '2026-12-02T11:10:00-05:00', '2026-12-02T16:12:00Z'), down.next, at('2026-12-02T16:12:00Z'))
    expect(back.send).toBe('back')
    expect(back.text).toContain('TWS מחובר שוב')
  })

  it('only the newest beat counts: a bad row older than the last beat seen opens nothing', () => {
    const prev: WatchState = { ...INITIAL_STATE, lastBeatAt: '2026-12-02T15:58:00Z' }
    const old = hb('tws_down', '2026-12-02T10:30:00-05:00', '2026-12-02T15:50:00Z')
    expect(classify(old, prev, at(SESSION)).status).toBe('ok')
    expect(decide(old, prev, at(SESSION)).send).toBeNull()
  })

  it('qa D: a cause that flips every 4 minutes (conn_since moving) is still reported 10 minutes after it began', () => {
    // tws_down ↔ ibkr_link every 4 min from 10:40 ET; the watchdog runs every 5 min. conn_since is always the last flip,
    // so counting from it would never reach 10 minutes; counting from the first bad beat seen does.
    let state: WatchState = INITIAL_STATE
    const sent: { send: string; at: number }[] = []
    const start = Date.parse('2026-12-02T15:40:00Z')   // 10:40 ET
    for (let run = 0; run <= 8; run++) {
      const t = start + run * 5 * 60_000
      const flips = Math.floor((t - start) / (4 * 60_000))
      const since = new Date(start + flips * 4 * 60_000).toISOString()
      const d = decide(hb(flips % 2 ? 'ibkr_link' : 'tws_down', since, new Date(t).toISOString()), state, t)
      if (d.send) sent.push({ send: d.send, at: (t - start) / 60_000 })
      state = d.next
    }
    expect(sent).toEqual([{ send: 'down', at: 10 }])
    expect(state).toMatchObject({ status: 'disconnected', since: '2026-12-02T15:40:00.000Z' })
  })

  it('qa 1: with an unknown conn, conn_since is not used: an old one does not skip the 10 minutes', () => {
    const b = parseBeat({ v: 2, connected: false, conn: 'sideways', conn_since: '2026-12-02T09:00:00-05:00' }, SESSION)!
    const d = decide(b, INITIAL_STATE, at(SESSION))
    expect(d.send).toBeNull()
    expect(d.next.since).toBe(SESSION)
  })

  it('qa G: a conn_since after the beat itself (the Mac clock ahead) is capped at the beat time', () => {
    expect(parseBeat({ v: 2, connected: false, conn: 'tws_down', conn_since: '2026-12-02T11:30:00-05:00' }, SESSION))
      .toEqual({ at: SESSION, connected: false, conn: 'tws_down', connSince: SESSION })
    const d = decide(hb('tws_down', '2026-12-02T11:30:00-05:00'), INITIAL_STATE, at(SESSION))
    expect(d.send).toBeNull()
    expect(d.next.since).toBe(SESSION)
  })

  it('the silent message says what to do too', () => {
    const d = decide(beat('2026-12-02T15:30:00Z'), INITIAL_STATE, at(SESSION))
    expect(d.send).toBe('down')
    expect(d.text).toContain('מה לעשות: העֵר את המק, בדוק שהוא מחובר לרשת ושה־worker רץ.')
  })
})
