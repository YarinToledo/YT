import { describe, expect, it } from 'vitest'
import { toAppAlert } from '../_shared/appAlerts.ts'
import { earningsMessage } from './earnings.ts'

describe('day-plan messages as app_alerts (JARVIS)', () => {
  it('the earnings warning: plain-text title, the symbols in the body, the app link kept', () => {
    const [m] = earningsMessage(new Map([['AAPL', '2026-12-16']]))
    const a = toAppAlert('earnings', m, 'https://yt-esuv.vercel.app')
    expect(a.kind).toBe('earnings')
    expect(a.title).toBe('⚠️ TOLEDO TRADING TEAM: דוח רבעוני קרוב בתוכנית')
    expect(a.body).toContain('• AAPL: דוח ב־2026-12-16')
    expect(a.body).not.toMatch(/<[a-z/]/)
    expect(a.url).toBe('https://yt-esuv.vercel.app')
  })
})
