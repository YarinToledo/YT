// Telegram sendMessage for the Edge Functions (scan-alert, day-plan). The only URL is the fixed Bot API endpoint; the
// bot token is part of that URL, so it is never logged and every error text is scrubbed of it.
// No Deno APIs here: callers read TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID with Deno.env.get and pass them in.

/** Telegram caps a message at 4096 characters; texts are cut a little earlier, at a line break. */
export const TELEGRAM_MAX = 4000
/** A 429 asks the bot to wait `retry_after` seconds; waits longer than this fail instead (the function's time limit). */
export const MAX_RETRY_AFTER_S = 20

export interface TelegramConfig { token: string | undefined; chatId: string | undefined }
export interface TelegramDeps {
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  /** Retries after a 429 (default 2). */
  retries?: number
}

/** The text cut to TELEGRAM_MAX at a line break, with an ellipsis line (unchanged from scan-alert's own cut). */
export function fitTelegram(text: string): string {
  if (text.length <= TELEGRAM_MAX) return text
  const cut = text.lastIndexOf('\n', TELEGRAM_MAX - 100)
  return text.slice(0, cut > 0 ? cut : TELEGRAM_MAX - 100) + '\n…'
}

/** Error text without the token (fetch errors can carry the request URL). */
export function scrub(message: string, token: string | undefined): string {
  return token ? message.split(token).join('<token>') : message
}

/** Send one HTML message. Throws on a missing secret, a network error or a non-OK reply; waits and retries on 429. */
export async function sendTelegram(text: string, cfg: TelegramConfig, deps: TelegramDeps = {}): Promise<void> {
  const { token, chatId } = cfg
  if (!token || !chatId) throw new Error('TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID secret is not set in Supabase')
  const doFetch = deps.fetch ?? fetch
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)))
  const body = JSON.stringify({ chat_id: chatId, text: fitTelegram(text), parse_mode: 'HTML', disable_web_page_preview: true })
  for (let attempt = 0; ; attempt++) {
    let r: Response
    try {
      r = await doFetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
    } catch (e) {
      throw new Error(scrub(`Telegram request failed: ${(e as Error)?.message ?? e}`, token))
    }
    if (r.ok) return
    const raw = await r.text().catch(() => '')
    let retryAfter: number | null = null
    if (r.status === 429) {
      try {
        const v = JSON.parse(raw)?.parameters?.retry_after
        retryAfter = typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
      } catch { /* not JSON */ }
      if (retryAfter == null) retryAfter = Number(r.headers.get('retry-after')) || 1
    }
    if (r.status === 429 && attempt < (deps.retries ?? 2) && retryAfter! <= MAX_RETRY_AFTER_S) {
      await sleep(Math.ceil(retryAfter! * 1000))
      continue
    }
    throw new Error(scrub(`Telegram ${r.status}: ${raw.slice(0, 200)}`, token))
  }
}
