// Tests for _shared/appAlerts.ts (kept here: the vitest include lists the functions' folders, not _shared).
import { describe, expect, it } from 'vitest'
import { BODY_MAX, cutText, plainText, recordAlert, TITLE_MAX, toAppAlert } from '../_shared/appAlerts.ts'

describe('plainText', () => {
  it('drops Telegram HTML, decodes entities and bidi marks, keeps line breaks', () => {
    expect(plainText('⚠️ <b>TOLEDO TRADING TEAM</b>: A &amp; B &lt;5&gt;\n‏• <a href="https://x">link</a>\n\n\n\nend')).toBe('⚠️ TOLEDO TRADING TEAM: A & B <5>\n• link\n\nend')
  })
})

describe('toAppAlert', () => {
  it('first line is the title, the rest the body', () => {
    expect(toAppAlert('watchdog', '<b>Title</b>\nline 1\nline 2')).toEqual({ kind: 'watchdog', title: 'Title', body: 'line 1\nline 2', url: null })
    expect(toAppAlert('test', '\n\nonly')).toEqual({ kind: 'test', title: 'only', body: '', url: null })
    expect(toAppAlert('test', '')).toMatchObject({ title: 'test', body: '' })
  })
  it('cuts long texts and keeps only https urls', () => {
    const a = toAppAlert('scan_close', `${'t'.repeat(300)}\n${'b'.repeat(5000)}`, 'https://app.example')
    expect(a.title.length).toBe(TITLE_MAX)
    expect(a.body.length).toBe(BODY_MAX)
    expect(a.url).toBe('https://app.example')
    expect(toAppAlert('scan_open', 'x', 'javascript:alert(1)').url).toBeNull()
  })
})

describe('recordAlert', () => {
  const alert = toAppAlert('test', 'hi')
  it('posts to app_alerts with the service role and returns true', async () => {
    let seen: { url: string; init: RequestInit } | null = null
    const ok = await recordAlert(alert, { url: 'https://p.supabase.co/', serviceKey: 'svc' }, { fetch: (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(null, { status: 201 }) }) as typeof fetch })
    expect(ok).toBe(true)
    expect(seen!.url).toBe('https://p.supabase.co/rest/v1/app_alerts')
    expect(JSON.parse(seen!.init.body as string)).toEqual(alert)
  })
  it('never throws: a failed insert, a network error or a missing secret returns false, and the key is not logged', async () => {
    const logs: string[] = []
    const log = (m: string) => logs.push(m)
    expect(await recordAlert(alert, { url: 'https://p', serviceKey: 'svc-key' }, { log, fetch: (async () => new Response('bad svc-key', { status: 404 })) as typeof fetch })).toBe(false)
    expect(await recordAlert(alert, { url: 'https://p', serviceKey: 'svc-key' }, { log, fetch: (async () => { throw new TypeError('down') }) as typeof fetch })).toBe(false)
    expect(await recordAlert(alert, { url: undefined, serviceKey: 'k' }, { log })).toBe(false)
    expect(logs).toHaveLength(3)
    expect(logs.join(' ')).not.toContain('svc-key')
  })
})

describe('cutText (code points)', () => {
  it('never splits an emoji: counts code points like Postgres length()', () => {
    const s = '⚠️' + '📄'.repeat(200)
    const t = cutText(s, TITLE_MAX)
    expect(Array.from(t)).toHaveLength(TITLE_MAX)
    expect(t.endsWith('📄…')).toBe(true)
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(t)).toBe(false)   // no lone high surrogate
  })
  it('leaves short text alone, including one exactly at the limit', () => {
    expect(cutText('📄'.repeat(TITLE_MAX), TITLE_MAX)).toBe('📄'.repeat(TITLE_MAX))
    expect(cutText('abc', 5)).toBe('abc')
  })
  it('toAppAlert titles with emoji are cut whole', () => {
    const a = toAppAlert('test', '📄'.repeat(300))
    expect(Array.from(a.title)).toHaveLength(TITLE_MAX)
    expect(a.title.endsWith('📄…')).toBe(true)
  })
})
