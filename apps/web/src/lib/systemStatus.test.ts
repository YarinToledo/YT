import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { alertWindow, CONN_STATES, durationLine, parseSystemBeat, readSystemBeat, STATUS_KEYS, systemStatus, WATCHDOG, type Line, type StatusRow, type SystemBeat, type SystemStatusModel } from './systemStatus'

const Z = (iso: string) => Date.parse(iso)
// Wed 2 Dec 2026: EST (UTC-5), Israel UTC+2. 15:00Z = 10:00 NY = 17:00 Israel.
const NOW = Z('2026-12-02T15:00:00Z')

const beat = (over: Partial<SystemBeat> = {}, at = NOW - 5 * 60_000): SystemBeat => ({
  v: 2, at: new Date(at).toISOString(), workerAt: null, connected: true, phase: 'open', lagS: 900, delayed: true,
  focus: {}, budget: null, jobs: {}, errors: [], asOf: '09:44', stale: false, blocked: null, conn: null, connSince: null, ...over,
})

function rows(m: SystemStatusModel): Record<string, StatusRow> {
  if (m.kind !== 'status') throw new Error(`expected status, got ${m.kind}`)
  return Object.fromEntries(m.rows.map(r => [r.id, r]))
}
const status = (b: SystemBeat | null, now = NOW) => rows(systemStatus({ beat: b, loaded: true, now, demo: false }))
/** Flatten a Line the way the component does, with the key itself as the text. */
const flat = (l: Line): string => l.key.replace(/\{(\w+)\}/g, (_, k) => { const v = l.vars?.[k]; return v == null ? `{${k}}` : typeof v === 'object' ? flat(v) : String(v) })

describe('watchdog alignment', () => {
  it('mirrors the thresholds in supabase/functions/watchdog/logic.ts', () => {
    const src = readFileSync(fileURLToPath(new URL('../../../../supabase/functions/watchdog/logic.ts', import.meta.url)), 'utf8')
    const val = (name: string) => Number(new RegExp(`export const ${name} = (\\d+)`).exec(src)?.[1])
    expect(WATCHDOG).toEqual({
      sessionMin: val('SILENT_SESSION_MIN'), weekdayMin: val('SILENT_WEEKDAY_MIN'), closedMin: val('SILENT_CLOSED_MIN'),
      preOpenMin: val('PRE_OPEN_WINDOW_MIN'), disconnectMin: val('DISCONNECT_CONFIRM_MIN'),
    })
  })

  it('uses the same windows: session from 30 min before the open, other weekday hours, weekends', () => {
    expect(alertWindow(Z('2026-12-02T14:05:00Z'))).toEqual({ kind: 'session', limitMin: 20 })   // 09:05 NY
    expect(alertWindow(Z('2026-12-02T13:55:00Z'))).toEqual({ kind: 'weekday', limitMin: 180 })  // 08:55 NY
    expect(alertWindow(Z('2026-12-02T21:30:00Z'))).toEqual({ kind: 'weekday', limitMin: 180 })  // 16:30 NY
    expect(alertWindow(Z('2026-12-05T15:00:00Z'))).toEqual({ kind: 'closed', limitMin: 1440 })  // Saturday
  })
})

describe('parseSystemBeat', () => {
  it('reads as_of and stale on top of parseHeartbeat', () => {
    const b = parseSystemBeat({ v: 2, connected: true, at: '2026-12-02T09:55:00-05:00', lag_s: 900, delayed: true, as_of: '09:40', stale: true }, '2026-12-02T14:55:01Z')
    expect(b).toMatchObject({ at: '2026-12-02T14:55:01Z', connected: true, lagS: 900, delayed: true, asOf: '09:40', stale: true })
  })
  it('drops unusable values and keeps connected null when missing', () => {
    expect(parseSystemBeat({ at: '2026-12-02T14:55:00Z', as_of: '9:40', stale: 'yes' })).toMatchObject({ connected: null, asOf: null, stale: null })
    expect(parseSystemBeat(null)).toBeNull()
  })
})

describe('systemStatus', () => {
  it('a deployment missing its settings says so instead of a plain demo label', () => {
    const m = systemStatus({ beat: beat(), loaded: true, now: NOW, demo: true, unconfigured: true })
    expect(m.kind).toBe('demo')
    if (m.kind === 'demo') { expect(m.unconfigured).toBe(true); expect(m.text.key).toMatch(/^Not connected/) }
    const plain = systemStatus({ beat: beat(), loaded: true, now: NOW, demo: true })
    if (plain.kind === 'demo') expect(plain.unconfigured).toBeUndefined()
  })
  it('demo mode shows only a demo label and never names IBKR', () => {
    const m = systemStatus({ beat: beat(), loaded: true, now: NOW, demo: true })
    expect(m.kind).toBe('demo')
    if (m.kind === 'demo') expect(m.text.key).not.toMatch(/IBKR/)
  })

  it('is loading until the first read', () => {
    expect(systemStatus({ beat: null, loaded: false, now: NOW, demo: false }).kind).toBe('loading')
  })

  it('service: running with the Israel time of the last report under 20 min', () => {
    const r = status(beat())
    expect(r.service.mark).toBe('ok')
    expect(flat(r.service.text)).toBe('Running · last report 16:55')
  })

  it('service: no report since HH:MM (X ago) from 20 min, and explains Telegram waits longer outside trading', () => {
    const night = Z('2026-12-02T23:00:00Z')  // 18:00 NY, weekday outside trading
    const r = status(beat({}, night - 45 * 60_000), night)
    expect(r.service.mark).toBe('warn')
    expect(flat(r.service.text)).toBe('No report since 00:15 (45 min ago)')
    const detail = r.service.detail.map(flat).join('\n')
    expect(detail).toContain('20 min during trading (from 30 min before the open to the close), 3 h at other weekday hours and 24 h on weekends and holidays')
    expect(detail).toContain('Telegram alerts after 3 h without a report')
    expect(detail).toContain('no alert is expected yet')
  })

  it('service: the date is added when the last report is from another Israel day, and a long silence says an alert was due', () => {
    const r = status(beat({}, Z('2026-11-30T10:00:00Z')))
    expect(flat(r.service.text)).toBe('No report since 30.11 12:00 (2 days 5 h ago)')
    expect(r.service.detail.map(flat).join('\n')).toContain('a Telegram alert should have been sent')
  })

  it('service: unknown without any heartbeat', () => {
    const r = status(null)
    expect(r.service.mark).toBe('unknown')
    expect(r.tws.mark).toBe('unknown')
    expect(r.data.mark).toBe('unknown')
  })

  it('TWS: true connected, false disconnected, null unknown (never connected)', () => {
    expect([status(beat({ connected: true })).tws.text.key, status(beat({ connected: true })).tws.mark]).toEqual(['Connected', 'ok'])
    expect([status(beat({ connected: false })).tws.text.key, status(beat({ connected: false })).tws.mark]).toEqual(['Disconnected', 'warn'])
    expect([status(beat({ connected: null })).tws.text.key, status(beat({ connected: null })).tws.mark]).toEqual(['Unknown', 'unknown'])
  })

  it('TWS: another login holds the data (worker BLOCK) reads as blocked on another device, not disconnected', () => {
    const r = status(beat({ connected: false, blocked: true }))
    expect([r.tws.text.key, r.tws.mark]).toEqual(['Blocked · the IBKR account is open on another device', 'warn'])
    expect(r.tws.detail[0].key).toContain('Sign out of the account on the other device')
    expect([r.data.text.key, r.data.mark]).toEqual(['Paused · held by another login · last data {et} New York ({israel} Israel)', 'warn'])
    expect(status(beat({ connected: false, blocked: true, asOf: null })).data.text.key).toBe('Paused · held by another login')
    // the summary headlines the blocked row
    const m = systemStatus({ beat: beat({ connected: false, blocked: true }), loaded: true, now: NOW, demo: false })
    expect(m.kind === 'status' && m.summary.text.key).toBe('Blocked · the IBKR account is open on another device')
    // blocked=false or missing keeps the plain disconnect
    expect(status(beat({ connected: false, blocked: false })).tws.text.key).toBe('Disconnected')
    // an old blocked report
    expect(flat(status(beat({ connected: false, blocked: true }, NOW - 30 * 60_000)).tws.text)).toBe('Unknown · the last report (16:30) said the account was open on another device')
  })

  it('TWS: outside trading a disconnect explains the nightly restart; an old report makes it unknown', () => {
    const night = Z('2026-12-03T04:00:00Z')
    const r = status(beat({ connected: false }, night - 5 * 60_000), night)
    expect(r.tws.detail.map(l => l.key)).toContain('Outside trading a nightly TWS restart is expected, so no alert is sent.')
    expect(status(beat({ connected: false })).tws.detail.map(l => l.key)).not.toContain('Outside trading a nightly TWS restart is expected, so no alert is sent.')
    const old = status(beat({ connected: true }, NOW - 30 * 60_000))
    expect(old.tws.mark).toBe('unknown')
    expect(flat(old.tws.text)).toBe('Unknown · the last report (16:30) said connected')
  })

  it('market data: delay in minutes and as-of in New York and Israel', () => {
    const r = status(beat())
    expect(r.data.mark).toBe('ok')
    expect(flat(r.data.text)).toBe('Delayed about 15 min · as of 09:44 New York (16:44 Israel)')
    expect(flat(status(beat({ lagS: null })).data.text)).toBe('Delayed · as of 09:44 New York (16:44 Israel)')
    expect(flat(status(beat({ delayed: false })).data.text)).toBe('As of 09:44 New York (16:44 Israel)')
  })

  it('market data: stale is not up to date; no as_of or an old report is unknown', () => {
    const s = status(beat({ stale: true }))
    expect(s.data.mark).toBe('warn')
    expect(flat(s.data.text)).toBe('Not up to date · last data 09:44 New York (16:44 Israel)')
    expect(status(beat({ asOf: null })).data.mark).toBe('unknown')
    expect(status(beat({}, NOW - 40 * 60_000)).data.mark).toBe('unknown')
  })

  it('summary: OK with the report time, else the first warning row', () => {
    const ok = systemStatus({ beat: beat(), loaded: true, now: NOW, demo: false })
    expect(ok.kind === 'status' && ok.summary).toMatchObject({ mark: 'ok', row: null })
    const bad = systemStatus({ beat: beat({ connected: false, asOf: null }), loaded: true, now: NOW, demo: false })
    expect(bad.kind === 'status' && bad.summary).toMatchObject({ mark: 'warn', row: 'tws' })
  })

  it('durations', () => {
    expect(flat(durationLine(45))).toBe('45 min')
    expect(flat(durationLine(125))).toBe('2 h 5 min')
    expect(flat(durationLine(180))).toBe('3 h')
    expect(flat(durationLine(1440))).toBe('24 h')
    expect(flat(durationLine(3000))).toBe('2 days 2 h')
  })

  it('no key says live, and every emitted key is listed for Hebrew coverage', () => {
    for (const k of STATUS_KEYS) expect(k).not.toMatch(/\blive\b|חי/i)
    const seen = new Set<string>()
    const add = (l: Line) => { seen.add(l.key); for (const v of Object.values(l.vars ?? {})) if (typeof v === 'object') add(v) }
    const nights = [NOW, Z('2026-12-02T23:00:00Z'), Z('2026-12-05T15:00:00Z'), Z('2026-12-03T04:00:00Z')]
    const beats = [null, beat(), beat({ connected: false }), beat({ connected: null }), beat({ stale: true }), beat({ stale: true, asOf: null }), beat({ asOf: null }),
      beat({ lagS: null }), beat({ delayed: false }), beat({ connected: false }, NOW - 30 * 60_000), beat({}, NOW - 5 * 86_400_000), beat({ connected: null }, NOW - 30 * 60_000)]
    for (const now of nights) for (const b of beats) {
      const m = systemStatus({ beat: b && { ...b, at: new Date(Date.parse(b.at) - NOW + now).toISOString() }, loaded: true, now, demo: false })
      if (m.kind !== 'status') continue
      for (const r of m.rows) { seen.add(r.label); add(r.text); r.detail.forEach(add) }
      add(m.summary.text)
    }
    for (const k of seen) expect(STATUS_KEYS, k).toContain(k)
  })
})

describe('systemStatus review fixes', () => {
  const model = (b: SystemBeat | null, now = NOW, extra: { checkFailed?: boolean; lastCheck?: number | null } = {}) => {
    const m = systemStatus({ beat: b, loaded: true, now, demo: false, ...extra })
    if (m.kind !== 'status') throw new Error('expected status')
    return m
  }

  it('ST-1: TWS disconnected freezes the data, so the data row is not up to date even when the worker says stale=false', () => {
    const at = Z('2026-12-02T16:30:00Z')  // 11:30 NY
    const r = status(beat({ connected: false, stale: false, asOf: '10:15', delayed: true }, at - 60_000), at)
    expect(r.data.mark).toBe('warn')
    expect(flat(r.data.text)).toBe('Not up to date · last data 10:15 New York (17:15 Israel)')
    expect(status(beat({ connected: false, stale: false, asOf: null }, at - 60_000), at).data.mark).toBe('unknown')
  })

  it('ST-2: outside trading an expected unknown data row does not drive the summary', () => {
    for (const now of [Z('2026-12-05T15:00:00Z'), Z('2026-12-03T06:00:00Z')]) {  // Saturday; weeknight 01:00 NY
      const m = model(beat({ connected: true, asOf: null, stale: false }, now - 60_000), now)
      expect(m.rows.find(r => r.id === 'data')!.mark).toBe('unknown')
      expect(m.summary).toMatchObject({ mark: 'ok', row: null })
    }
    // during trading the same unknown row is still the headline
    expect(model(beat({ asOf: null })).summary).toMatchObject({ mark: 'unknown', row: 'data' })
  })

  it('ST-3: a beat exactly 20 min old is fresh (as the watchdog and the worker chip); 21 min is flagged, without the outside-trading line in the session', () => {
    const at = Z('2026-12-02T16:30:00Z')  // 11:30 NY, session window
    expect(status(beat({}, at - 20 * 60_000), at).service.mark).toBe('ok')
    const late = status(beat({}, at - 21 * 60_000), at)
    expect(late.service.mark).toBe('warn')
    const detail = late.service.detail.map(l => l.key)
    expect(detail).not.toContain('This screen flags a missing report after {n} min at any hour. Telegram waits longer outside trading, so no alert is expected yet.')
    expect(detail).toContain('The silence is longer than the alert limit, so a Telegram alert should have been sent.')
  })

  it('ST-4: a failed check keeps the last report and says the check failed instead of "no report yet"', () => {
    const m = model(beat(), NOW, { checkFailed: true, lastCheck: NOW - 60_000 })
    expect(m.rows.find(r => r.id === 'service')!.mark).toBe('ok')
    expect(m.notice && flat(m.notice)).toBe('Could not check the status right now (last check 16:59)')
    expect(m.summary).toMatchObject({ mark: 'unknown', row: null })
    const never = model(null, NOW, { checkFailed: true })
    expect(never.rows.find(r => r.id === 'service')!.text.key).not.toBe('No report from the service yet')
    expect(never.notice?.key).toBe('Could not check the status right now')
    expect(model(beat()).notice).toBeNull()
  })

  it('ST-4: readSystemBeat tells a failed query apart from a missing row', async () => {
    const db = (res: unknown, fail = false) => ({
      from: () => ({ select: () => ({ eq: () => ({ order: () => ({ limit: async () => { if (fail) throw new Error('Failed to fetch'); return res } }) }) }) }),
    }) as never
    expect(await readSystemBeat(db({ data: [], error: null }))).toEqual({ ok: true, beat: null })
    expect(await readSystemBeat(db({ data: null, error: { message: 'JWT expired' } }))).toEqual({ ok: false })
    expect(await readSystemBeat(db(null, true))).toEqual({ ok: false })
    const ok = await readSystemBeat(db({ data: [{ payload: { connected: true, at: '2026-12-02T14:55:00Z' }, created_at: '2026-12-02T14:55:01Z' }], error: null }))
    expect(ok.ok && ok.beat?.connected).toBe(true)
  })

  it('every new key is listed for Hebrew coverage', () => {
    for (const k of ['Could not check the status right now (last check {time})', 'Could not check the status right now']) expect(STATUS_KEYS).toContain(k)
  })
})

describe('connection state (conn, worker #95)', () => {
  const hb = (conn: unknown, extra: Record<string, unknown> = {}) =>
    parseSystemBeat({ v: 2, connected: true, at: '2026-12-02T09:55:00-05:00', conn, conn_since: '2026-12-02T09:40:00-05:00', ...extra })

  it('parseSystemBeat reads the six states and conn_since; anything else is null', () => {
    for (const c of ['ok', 'tws_down', 'other_ip', 'ibkr_link', 'no_slot', 'live_account']) expect(hb(c)!.conn).toBe(c)
    expect(CONN_STATES).toEqual(['ok', 'no_slot', 'tws_down', 'live_account', 'ibkr_link', 'other_ip'])
    for (const c of ['OK', 'down', '', 3, null, undefined]) expect(hb(c)!.conn).toBeNull()
    expect(hb('other_ip')!.connSince).toBe('2026-12-02T09:40:00-05:00')
    expect(hb('other_ip', { conn_since: 'yesterday' })!.connSince).toBeNull()
    expect(hb('other_ip', { conn_since: null })!.connSince).toBeNull()
  })

  it('each state has its TWS line, mark and (when something is wrong) what to do', () => {
    const row = (conn: SystemBeat['conn'], connected: boolean | null = true) => status(beat({ conn, connected, connSince: new Date(NOW - 20 * 60_000).toISOString() })).tws
    const ok = row('ok')
    expect([ok.text.key, ok.mark, ok.todo]).toEqual(['Connected', 'ok', undefined])
    const slot = row('no_slot')
    expect([slot.text.key, slot.mark, slot.todo]).toEqual(['Connected · some symbols wait for a request slot', 'ok', undefined])
    // nothing to do: a plain detail line, not a todo
    expect(slot.detail[0].key).toBe('Fine: IBKR limits requests, so some symbols wait their turn. Nothing to do.')
    const cases: [SystemBeat['conn'], string, string][] = [
      ['tws_down', 'Not connected', 'Open TWS on the Mac and log in to the paper account.'],
      ['live_account', 'Logged in to a real-money account', 'The service does not work with a real-money account. Log out of TWS and log in to the paper account.'],
      ['ibkr_link', 'Lost its link to IBKR', 'This is usually the internet. Check the Mac\'s connection; TWS reconnects by itself.'],
      ['other_ip', 'The IBKR account is open on another connection', 'IBKR gives the data to another connection. Log out on the phone or the website, and check that the Mac is not connected through a hotspot or a VPN.'],
    ]
    for (const [c, text, todo] of cases) {
      const r = row(c, false)
      expect([r.text.key, r.mark, r.todo!.key], c!).toEqual([text, 'warn', todo])
      // since when, in Israel time (09:40 NY = 16:40 Israel)
      expect(r.detail.map(flat), c!).toContain('Since 16:40')
    }
  })

  it('conn wins over connected/blocked, and the summary headlines it', () => {
    const m = systemStatus({ beat: beat({ conn: 'other_ip', connected: false, blocked: true }), loaded: true, now: NOW, demo: false })
    expect(m.kind === 'status' && m.summary.text.key).toBe('The IBKR account is open on another connection')
    expect(rows(m).tws.detail.map(l => l.key)).not.toContain('IBKR sends market data to one login at a time. Sign out of the account on the other device (TWS, the IBKR app or the website); the service checks again by itself (every minute during trading) and catches up.')
    // the market data row keeps its own logic
    expect(rows(m).data.text.key).toBe('Paused · held by another login · last data {et} New York ({israel} Israel)')
  })

  it('without conn (before #95 is deployed) nothing changes and there is no todo', () => {
    expect(status(beat({ connected: true })).tws.todo).toBeUndefined()
    expect(status(beat({ connected: false, blocked: true })).tws.text.key).toBe('Blocked · the IBKR account is open on another device')
    expect(status(beat({ connected: false })).tws.text.key).toBe('Disconnected')
  })

  it('an old report shows the last state as unknown, without a todo', () => {
    const r = status(beat({ conn: 'other_ip', connected: false, blocked: true }, NOW - 30 * 60_000)).tws
    expect(r.mark).toBe('unknown')
    expect(r.todo).toBeUndefined()
    expect(flat(r.text)).toBe('Unknown · the last report (16:30) said: The IBKR account is open on another connection')
  })

  it('outside trading tws_down still explains the nightly restart', () => {
    const night = Z('2026-12-03T04:00:00Z')
    const r = status(beat({ conn: 'tws_down', connected: false }, night - 5 * 60_000), night).tws
    expect(r.detail.map(l => l.key)).toContain('Outside trading a nightly TWS restart is expected, so no alert is sent.')
  })

  it('every conn key is listed for Hebrew coverage and none says live', () => {
    const seen = new Set<string>()
    const add = (l: Line) => { seen.add(l.key); for (const v of Object.values(l.vars ?? {})) if (typeof v === 'object') add(v) }
    for (const c of CONN_STATES) for (const at of [NOW - 5 * 60_000, NOW - 30 * 60_000]) {
      const r = status(beat({ conn: c, connected: c === 'ok' || c === 'no_slot', connSince: new Date(NOW - 60 * 60_000).toISOString() }, at)).tws
      add(r.text); r.detail.forEach(add); if (r.todo) add(r.todo)
    }
    for (const k of seen) expect(STATUS_KEYS, k).toContain(k)
    for (const k of STATUS_KEYS) expect(k).not.toMatch(/\blive\b|חי/i)
  })
})

describe('connection state: qa on #97', () => {
  const RULE = 'Telegram alerts on a TWS disconnect only during trading, once it has lasted {n} min.'
  const since = new Date(NOW - 20 * 60_000).toISOString()
  it('"Since" is not shown when the connection is fine (ok, no_slot)', () => {
    for (const c of ['ok', 'no_slot'] as const) {
      const r = status(beat({ conn: c, connSince: since })).tws
      expect(r.detail.map(l => l.key), c).not.toContain('Since {time}')
    }
  })
  it('the TWS alert rule stays in the detail with every conn state', () => {
    for (const c of CONN_STATES) {
      const r = status(beat({ conn: c, connected: c === 'ok' || c === 'no_slot', connSince: since })).tws
      expect(r.detail.map(l => l.key), c).toContain(RULE)
    }
  })
})
