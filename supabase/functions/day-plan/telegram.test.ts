import { describe, expect, it } from 'vitest'
import { fitTelegram, REQUEST_TIMEOUT_MS, sendTelegram, TELEGRAM_MAX } from '../_shared/telegram.ts'

const TOKEN = '123456:SECRET-token-value'
const cfg = { token: TOKEN, chatId: '42' }
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

describe('_shared/telegram (used by scan-alert and day-plan)', () => {
  it('posts HTML to the fixed Bot API URL', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = []
    await sendTelegram('<b>hi</b>', cfg, { fetch: (async (url: string, init: RequestInit) => { calls.push({ url, body: JSON.parse(String(init.body)) }); return reply(200, { ok: true }) }) as typeof fetch })
    expect(calls).toEqual([{ url: `https://api.telegram.org/bot${TOKEN}/sendMessage`, body: { chat_id: '42', text: '<b>hi</b>', parse_mode: 'HTML', disable_web_page_preview: true } }])
  })

  it('waits retry_after on 429, then sends', async () => {
    const waits: number[] = []
    let n = 0
    const f = (async () => (++n === 1 ? reply(429, { ok: false, error_code: 429, parameters: { retry_after: 3 } }) : reply(200, { ok: true }))) as unknown as typeof fetch
    await sendTelegram('x', cfg, { fetch: f, sleep: async ms => { waits.push(ms) } })
    expect([n, waits]).toEqual([2, [3000]])
  })

  it('gives up on a long retry_after and on other errors, never showing the token', async () => {
    const long = (async () => reply(429, { ok: false, parameters: { retry_after: 600 } })) as unknown as typeof fetch
    await expect(sendTelegram('x', cfg, { fetch: long, sleep: async () => {} })).rejects.toThrow(/^Telegram 429/)
    const net = (async (url: string) => { throw new TypeError(`error sending request for url (${url})`) }) as unknown as typeof fetch
    const err = await sendTelegram('x', cfg, { fetch: net }).catch(e => e as Error)
    expect(err.message).toContain('<token>')
    expect(err.message).not.toContain(TOKEN)
    await expect(sendTelegram('x', { token: undefined, chatId: '1' })).rejects.toThrow('TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID')
  })

  it('aborts a stalled request after the timeout, without the token in the error', async () => {
    expect(REQUEST_TIMEOUT_MS).toBeLessThanOrEqual(10_000)
    const stalled = ((_url: string, init: RequestInit) => new Promise<Response>((_, reject) => {
      init.signal!.addEventListener('abort', () => reject(new Error(`aborted ${_url}`)))
    })) as unknown as typeof fetch
    const err = await sendTelegram('x', cfg, { fetch: stalled, timeoutMs: 20 }).catch(e => e as Error)
    expect(err.message).toMatch(/timed out after 20 ms/)
    expect(err.message).not.toContain(TOKEN)
  })

  it('does not wait out a 429 past the run’s deadline, and sends nothing once the budget is used up', async () => {
    let t = 1_000_000
    const waits: number[] = []
    let n = 0
    const f = (async () => { n++; return reply(429, { ok: false, parameters: { retry_after: 15 } }) }) as unknown as typeof fetch
    await expect(sendTelegram('x', cfg, { fetch: f, now: () => t, deadline: t + 10_000, sleep: async ms => { waits.push(ms); t += ms } })).rejects.toThrow(/^Telegram 429/)
    expect([n, waits]).toEqual([1, []])
    n = 0
    await expect(sendTelegram('x', cfg, { fetch: f, now: () => t, deadline: t - 1 })).rejects.toThrow(/time budget/)
    expect(n).toBe(0)
  })

  it('cuts long texts at a line break, as scan-alert did', () => {
    const text = Array.from({ length: 200 }, (_, i) => `line ${i} `.repeat(4)).join('\n')
    const out = fitTelegram(text)
    expect(out.length).toBeLessThanOrEqual(TELEGRAM_MAX)
    expect(out.endsWith('\n…')).toBe(true)
    expect(fitTelegram('short')).toBe('short')
  })
})
