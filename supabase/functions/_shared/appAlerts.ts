// A copy of each Telegram alert in public.app_alerts, for JARVIS (the desktop app shows it as a macOS notification and
// can read it aloud). Written with the service role right after a successful Telegram send, so the table mirrors what
// Telegram got and a retried send is not stored twice. A failed write is logged and never stops the function.
// No Deno APIs here: callers pass SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Needs 20261214130000_app_alerts.sql.

/** Kinds stored today; the column accepts any [a-z_]{1,32}, so a new source needs no migration. */
export type AppAlertKind = 'scan_close' | 'scan_open' | 'watchdog' | 'scan_late' | 'test' | 'day_plan' | 'daily_loss' | 'earnings'
export interface AppAlert { kind: AppAlertKind; title: string; body: string; url: string | null }

export const TITLE_MAX = 140
export const BODY_MAX = 4000
/** The insert is aborted after this long (a slow table must not hold up the function). */
export const WRITE_TIMEOUT_MS = 5_000

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' }

/** Telegram HTML to plain text: tags removed, the entities Telegram uses decoded, bidi marks and spaces tidied. */
export function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e: string) => ENTITIES[e])
    .replace(/[‎‏‪-‮]/g, '')
    .split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The alert for a Telegram message: the first non-empty line is the title, the rest the body (both plain text). */
export function toAppAlert(kind: AppAlertKind, html: string, url: string | null = null): AppAlert {
  const text = plainText(html)
  const lines = text.split('\n')
  const first = lines.findIndex(l => l !== '')
  const title = first < 0 ? kind : lines[first]
  const body = first < 0 ? '' : lines.slice(first + 1).join('\n').trim()
  return { kind, title: cutText(title, TITLE_MAX), body: cutText(body, BODY_MAX), url: url && /^https:\/\//.test(url) ? url.slice(0, 500) : null }
}

/** At most n characters, counted in code points like Postgres length(): an emoji (a UTF-16 surrogate pair) is never
 * split in half. A cut string ends with '…'. */
export function cutText(s: string, n: number): string {
  const cps = Array.from(s)
  return cps.length <= n ? s : cps.slice(0, n - 1).join('') + '…'
}

export interface RecordConfig { url: string | undefined; serviceKey: string | undefined }

/** Inserts one alert. Never throws: false (and a log line without the key) when it was not stored. */
export async function recordAlert(alert: AppAlert, cfg: RecordConfig, deps: { fetch?: typeof fetch; log?: (m: string) => void } = {}): Promise<boolean> {
  const log = deps.log ?? ((m: string) => console.error(m))
  if (!cfg.url || !cfg.serviceKey) { log('app_alerts: SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set'); return false }
  try {
    const r = await (deps.fetch ?? fetch)(`${cfg.url.replace(/\/$/, '')}/rest/v1/app_alerts`, {
      method: 'POST',
      headers: { apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(alert),
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    })
    if (r.ok) return true
    log(`app_alerts: insert ${r.status}: ${(await r.text().catch(() => '')).slice(0, 200).split(cfg.serviceKey).join('<key>')}`)
    return false
  } catch (e) {
    log(`app_alerts: insert failed: ${String((e as Error)?.name ?? e)}`)
    return false
  }
}
