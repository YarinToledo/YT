import { describe, expect, it } from 'vitest'
import { translate } from './i18n'
import { groupByDay, KIND_LABEL, loadSentAlerts, messagesByDay, parseAlertRow, parseWatchdog } from './sentAlerts'
import type { Db } from './sessionData'

const row = (plan_key: string, event: string, trading_day = '2026-12-14', sent_at = '2026-12-14T15:00:00Z') => ({ plan_key, event, trading_day, sent_at })

describe('plan_alerts rows', () => {
  it('plan events carry symbol, strategy and side', () => {
    expect(parseAlertRow(row('2026-12-14:gap:ABC:long:1', 'setup'))).toMatchObject({ kind: 'setup', symbol: 'ABC', strategy: 'gap', side: 'long', day: '2026-12-14' })
    expect(parseAlertRow(row('2026-12-14:boll1:XYZ:short:2', 'update:13.51'))).toMatchObject({ kind: 'update', value: 13.51, side: 'short' })
    expect(parseAlertRow(row('2026-12-14:scr:ABC:long:1', 'stopped'))!.kind).toBe('stopped')
    expect(parseAlertRow(row('2026-12-14:nope:ABC:long:1', 'weird'))).toMatchObject({ kind: 'other', strategy: null })
  })

  it('day-level messages', () => {
    expect(parseAlertRow(row('preopen:2026-12-14', 'plan'))!.kind).toBe('preopen')
    expect(parseAlertRow(row('eod:2026-12-14', 'summary'))!.kind).toBe('summary')
    expect(parseAlertRow(row('loss:2026-12-14', '75'))).toMatchObject({ kind: 'loss', value: 75 })
    expect(parseAlertRow(row('earn:2026-12-14:NVDA', 'warn'))).toMatchObject({ kind: 'earnings', symbol: 'NVDA', strategy: null, side: null })
  })

  it('message-cap slots are not alerts, only counted', () => {
    expect(parseAlertRow(row('msg:2026-12-14:1', 'msg'))).toBeNull()
    const rows = [row('msg:2026-12-14:1', 'msg'), row('msg:2026-12-14:2', 'msg'), row('msg:2026-12-13:1', 'msg', '2026-12-13'), row('preopen:2026-12-14', 'plan')]
    expect([...messagesByDay(rows)]).toEqual([['2026-12-14', 2], ['2026-12-13', 1]])
  })

  it('malformed rows are dropped', () => {
    expect(parseAlertRow(null)).toBeNull()
    expect(parseAlertRow({ plan_key: 'x', event: 'setup', trading_day: '14.12' })).toBeNull()
    expect(parseAlertRow({ ...row('preopen:2026-12-14', 'plan'), sent_at: 'later' })!.sentAt).toBeNull()
  })

  it('groups newest day first, newest alert first; a day with only cap slots still shows', () => {
    const a = parseAlertRow(row('2026-12-14:gap:ABC:long:1', 'setup', '2026-12-14', '2026-12-14T15:00:00Z'))!
    const b = parseAlertRow(row('2026-12-14:gap:ABC:long:1', 'triggered', '2026-12-14', '2026-12-14T16:00:00Z'))!
    const c = parseAlertRow(row('eod:2026-12-12', 'summary', '2026-12-12'))!
    const days = groupByDay([a, c, b], new Map([['2026-12-14', 2], ['2026-12-13', 1]]))
    expect(days.map(d => [d.day, d.alerts.map(x => x.event), d.messages])).toEqual([
      ['2026-12-14', ['triggered', 'setup'], 2], ['2026-12-13', [], 1], ['2026-12-12', ['summary'], 0],
    ])
  })

  it('watchdog row', () => {
    expect(parseWatchdog({ status: 'silent', since: '2026-12-14T15:00:00Z', last_sent: null, last_beat_at: 'x', checked_at: '2026-12-14T15:05:00Z' }))
      .toEqual({ status: 'silent', since: '2026-12-14T15:00:00Z', lastSent: null, lastBeatAt: null, checkedAt: '2026-12-14T15:05:00Z' })
    expect(parseWatchdog({ status: 'weird' })!.status).toBeNull()
  })

  it('every alert kind has Hebrew', () => {
    expect(Object.values(KIND_LABEL).filter(k => translate('he', k) === k)).toEqual([])
  })
})

describe('loading', () => {
  /** A fake client: each table answers with its own result. plan_alerts filtered on event = 'msg' answers from the
   * `slots` entry (default: no rows); its other queries record their filters in `seen`. */
  const fake = (answers: Record<string, unknown>, seen: string[] = []): Db => ({
    from: (table: string) => {
      let res = answers[table]
      const chain = {
        select: () => chain, order: () => chain,
        eq: (c: string, v: string) => { seen.push(`${table}.eq.${c}.${v}`); if (table === 'plan_alerts' && v === 'msg') res = answers.slots ?? { data: [], error: null }; return chain },
        neq: (c: string, v: string) => { seen.push(`${table}.neq.${c}.${v}`); return chain },
        limit: () => (res instanceof Error ? Promise.reject(res) : Promise.resolve(res)),
      }
      return chain
    },
  }) as unknown as Db

  it('demo: no database', async () => {
    expect(await loadSentAlerts(null)).toEqual({ state: 'demo' })
  })

  it('a refused read (migration not applied) is "denied", not a crash', async () => {
    const db = fake({ plan_alerts: { data: null, error: { code: '42501', message: 'permission denied for table plan_alerts' } }, worker_watchdog: { data: null, error: null } })
    expect(await loadSentAlerts(db)).toEqual({ state: 'denied' })
  })

  it('no rows (RLS without a read policy) is an empty list', async () => {
    const db = fake({ plan_alerts: { data: [], error: null }, worker_watchdog: { data: [], error: null } })
    expect(await loadSentAlerts(db)).toEqual({ state: 'ok', days: [], total: 0, watchdog: null })
  })

  it('rows: alerts without the cap slots, the slots counted from their own query, and the watchdog', async () => {
    const seen: string[] = []
    const db = fake({
      plan_alerts: { data: [row('2026-12-14:gap:ABC:long:1', 'setup')], error: null },
      slots: { data: [row('msg:2026-12-14:1', 'msg'), row('msg:2026-12-14:2', 'msg'), row('msg:2026-12-13:1', 'msg', '2026-12-13')], error: null },
      worker_watchdog: { data: [{ status: 'ok' }], error: null },
    }, seen)
    const r = await loadSentAlerts(db)
    expect(r.state === 'ok' && [r.total, r.days.map(d => [d.day, d.alerts.length, d.messages]), r.watchdog?.status])
      .toEqual([1, [['2026-12-14', 1, 2], ['2026-12-13', 0, 1]], 'ok'])
    // The alerts query leaves the slots out, so they cannot push older alerts past its row limit.
    expect(seen).toEqual(expect.arrayContaining(['plan_alerts.neq.event.msg', 'plan_alerts.eq.event.msg']))
  })

  it('a failed slot read hides the message counts, not the alerts', async () => {
    const db = fake({
      plan_alerts: { data: [row('2026-12-14:gap:ABC:long:1', 'setup')], error: null },
      slots: { data: null, error: { code: '500', message: 'boom' } },
      worker_watchdog: { data: [], error: null },
    })
    const r = await loadSentAlerts(db)
    expect(r.state === 'ok' && r.days.map(d => [d.day, d.alerts.length, d.messages])).toEqual([['2026-12-14', 1, 0]])
  })

  it('a network failure is an error state', async () => {
    const db = fake({ plan_alerts: new Error('Failed to fetch'), worker_watchdog: { data: [], error: null } })
    expect(await loadSentAlerts(db)).toEqual({ state: 'error', message: 'Failed to fetch' })
  })
})
