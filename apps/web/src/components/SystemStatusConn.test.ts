import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { CONN_VIEW, systemStatus, type SystemBeat } from '../lib/systemStatus'
import { Row } from './SystemStatus'

// Wed 2 Dec 2026 10:00 New York (17:00 Israel).
const NOW = Date.parse('2026-12-02T15:00:00Z')
const beat = (over: Partial<SystemBeat>): SystemBeat => ({
  v: 2, at: new Date(NOW - 5 * 60_000).toISOString(), workerAt: null, connected: true, phase: 'open', lagS: 900, delayed: true,
  focus: {}, budget: null, jobs: {}, errors: [], asOf: '09:44', stale: false, blocked: null, conn: null, connSince: null, ...over,
})
const twsRow = (b: SystemBeat) => {
  const m = systemStatus({ beat: b, loaded: true, now: NOW, demo: false })
  if (m.kind !== 'status') throw new Error(m.kind)
  return m.rows.find(r => r.id === 'tws')!
}
const html = (b: SystemBeat) => renderToStaticMarkup(createElement(LangProvider, null, createElement(Row, { row: twsRow(b) })))
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/"/g, '&quot;')

describe('SystemStatus row with conn', () => {
  it('shows what to do as its own line, above the detail', () => {
    const h = html(beat({ conn: 'other_ip', connected: false, blocked: true, connSince: '2026-12-02T09:40:00-05:00' }))
    const todo = CONN_VIEW.other_ip.todo!
    expect(h).toContain(`<div class="sys-todo">${esc(todo)}</div>`)
    expect(h.indexOf('sys-todo')).toBeLessThan(h.indexOf('Since 16:40'))
  })

  it('has no todo line when the connection is fine or conn is missing', () => {
    expect(html(beat({ conn: 'ok' }))).not.toContain('sys-todo')
    expect(html(beat({ conn: 'no_slot' }))).not.toContain('sys-todo')
    expect(html(beat({ conn: null, connected: false }))).not.toContain('sys-todo')
  })

  it('the Hebrew wording (manager and qa on #97): hotspot or VPN, in the phone or the website, the demo (paper) account', () => {
    expect(translate('he', CONN_VIEW.other_ip.todo!)).toBe('IBKR נותן את הנתונים לחיבור אחר. התנתק בטלפון או באתר, ובדוק שהמק לא מחובר דרך נקודה חמה או VPN.')
    expect(translate('he', CONN_VIEW.tws_down.todo!)).toBe('פתח את TWS במק והתחבר לחשבון הדמו (paper).')
    expect(translate('he', CONN_VIEW.live_account.todo!)).toBe('השירות לא עובד מול חשבון אמיתי. התנתק מ־TWS והתחבר לחשבון הדמו (paper).')
  })
})
