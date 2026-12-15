import { describe, expect, it, vi } from 'vitest'

// Render in Hebrew: i18n reads the saved language once, when it is first imported, so set it before any import.
vi.hoisted(() => {
  const mem = new Map<string, string>([['tradepilot-lang', 'he']])
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) },
  }
})

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LangProvider, getLang } from '../lib/i18n'
import { CONN_STATES, systemStatus, type SystemBeat } from '../lib/systemStatus'
import { Row, StatusHeadline } from './SystemStatus'

// Wed 2 Dec 2026 10:00 New York (17:00 Israel).
const NOW = Date.parse('2026-12-02T15:00:00Z')
const beat = (conn: SystemBeat['conn']): SystemBeat => ({
  v: 2, at: new Date(NOW - 5 * 60_000).toISOString(), workerAt: null, connected: conn === 'ok' || conn === 'no_slot', phase: 'open', lagS: 900,
  delayed: true, focus: {}, budget: null, jobs: {}, errors: [], asOf: '09:44', stale: false, blocked: conn === 'other_ip', conn,
  connSince: '2026-12-02T09:40:00-05:00',
})
const model = (c: SystemBeat['conn']) => systemStatus({ beat: beat(c), loaded: true, now: NOW, demo: false })
const twsRow = (c: SystemBeat['conn']) => { const m = model(c); if (m.kind !== 'status') throw new Error(m.kind); return m.rows.find(r => r.id === 'tws')! }
const he = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(LangProvider, null, el))

/** The rendered "what to do" line, as the screen shows it. */
const HE_TODO: Record<string, string> = {
  tws_down: 'פתח את TWS במק והתחבר לחשבון הדמו (paper).',
  live_account: 'השירות לא עובד מול חשבון אמיתי. התנתק מ־TWS והתחבר לחשבון הדמו (paper).',
  ibkr_link: 'בדרך כלל זו בעיה באינטרנט. בדוק את החיבור של המק. TWS מתחבר מחדש לבד.',
  other_ip: 'IBKR נותן את הנתונים לחיבור אחר. התנתק בטלפון או באתר, ובדוק שהמק לא מחובר דרך נקודה חמה או VPN.',
}

describe('SystemStatus in Hebrew (qa on #97)', () => {
  it('renders in Hebrew', () => {
    expect(getLang()).toBe('he')
  })

  it('each problem state renders its Hebrew "what to do" line, in the row and in the Today headline', () => {
    for (const c of CONN_STATES) {
      const row = he(createElement(Row, { row: twsRow(c) }))
      const head = he(createElement(StatusHeadline, { model: model(c) }))
      if (HE_TODO[c]) {
        expect(row, c).toContain(`<div class="sys-todo">${HE_TODO[c]}</div>`)
        expect(head, c).toContain(`<p class="sys-todo">${HE_TODO[c]}</p>`)
        expect(row, c).toContain('מאז 16:40')
      } else {
        expect(row, c).not.toContain('sys-todo')
        expect(row, c).not.toContain('מאז')
      }
      // no English text left in the rendered row
      expect(row.replace(/<[^>]+>/g, ''), c).not.toMatch(/\b(Connected|Not connected|Since|Log|Open TWS|Fine)\b/)
    }
  })
})
