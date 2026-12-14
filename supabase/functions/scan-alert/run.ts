// scan-alert's logic, apart from Deno and the network (index.ts injects the database reads and the send), so the
// whole request path is tested (run.test.ts). Behaviour is unchanged from the handler it was taken out of.
import { closeAlert, openAlert, type RawBar, type SymbolBars } from '../_shared/scan/alerts.ts'
import type { AppAlertKind } from '../_shared/appAlerts.ts'

export type SignalRow = { symbol: string | null; trading_day: string; payload: { bars?: unknown } }

export interface ScanAlertDeps {
  /** INGEST_SECRET; at least 24 characters. */
  secret: string | undefined
  /** APP_URL; the default when absent. */
  appUrl: string | undefined
  /** The newest trading_day of a kind (before `before`, when given), or null. */
  latestDay: (kind: string, before?: string) => Promise<string | null>
  /** Every row of a kind on a day. */
  rows: (kind: string, day: string) => Promise<SignalRow[]>
  /** Telegram, then the copy for JARVIS. */
  send: (text: string, kind: AppAlertKind, url: string | null) => Promise<void>
}

/** body is read only after the secret matched, as before (an unauthenticated request is never parsed). */
export interface ScanAlertRequest { method: string; secretHeader: string | null; body: () => Promise<unknown> }
export interface ScanAlertResponse { status: number; body: Record<string, unknown> }

export const DEFAULT_APP_URL = 'https://yt-esuv.vercel.app'
export const TEST_MESSAGE = '✅ <b>TOLEDO TRADING TEAM</b>: חיבור הטלגרם עובד. התראות הסורק יגיעו לכאן.'

/** Constant-time comparison for the shared secret. */
export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export const symbolBars = (rows: SignalRow[]): SymbolBars[] =>
  rows.filter(r => r.symbol && Array.isArray(r.payload?.bars)).map(r => ({ symbol: r.symbol!, bars: r.payload.bars as RawBar[] }))

export async function handleScanAlert(req: ScanAlertRequest, d: ScanAlertDeps): Promise<ScanAlertResponse> {
  const out = (body: Record<string, unknown>, status = 200): ScanAlertResponse => ({ status, body })
  if (req.method !== 'POST') return out({ error: 'Use POST' }, 405)
  if (!d.secret || d.secret.length < 24) return out({ error: 'INGEST_SECRET is not set (min 24 chars)' }, 500)
  if (!safeEqual(req.secretHeader ?? '', d.secret)) return out({ error: 'Unauthorized' }, 401)
  const body = await req.body().catch(() => null)
  const mode = (body && typeof body === 'object' ? body as { mode?: unknown } : null)?.mode
  const appUrl = (d.appUrl ?? DEFAULT_APP_URL).replace(/\/$/, '')

  try {
    if (mode === 'test') {
      await d.send(TEST_MESSAGE, 'test', null)
      return out({ ok: true, sent: true })
    }
    if (mode === 'close') {
      const day = await d.latestDay('daily_scan')
      if (!day) return out({ ok: true, sent: false, reason: 'no daily scan' })
      const rows = symbolBars(await d.rows('daily_scan', day))
      // Nothing meets every rule: no message (an empty "0 results" text every evening was noise).
      const text = closeAlert(day, rows, appUrl)
      if (text) await d.send(text, 'scan_close', appUrl)
      return out({ ok: true, sent: !!text, day, symbols: rows.length })
    }
    if (mode === 'open') {
      const openDay = await d.latestDay('opening_bars')
      if (!openDay) return out({ ok: true, sent: false, reason: 'no opening bars' })
      const scanDay = await d.latestDay('daily_scan', openDay)
      if (!scanDay) return out({ ok: true, sent: false, reason: 'no earlier daily scan' })
      const rows = symbolBars(await d.rows('daily_scan', scanDay))
      const opening = new Map(symbolBars(await d.rows('opening_bars', openDay)).map(r => [r.symbol, r.bars]))
      const text = openAlert(scanDay, rows, opening, openDay, appUrl)
      if (text) await d.send(text, 'scan_open', appUrl)
      return out({ ok: true, sent: !!text, scanDay, openDay })
    }
    return out({ error: "mode must be 'close', 'open' or 'test'" }, 400)
  } catch (e) {
    return out({ error: (e as Error).message }, 502)
  }
}
