// ingest's logic, apart from Deno and the network (index.ts injects the writes and the prune), so the whole request
// path is tested (run.test.ts). Behaviour is unchanged from the handler it was taken out of.

// `day_plan` rows are written by the day-plan function only, never through ingest.
export const KINDS = new Set(['orb', 'hot_snapshot', 'heartbeat', 'daily_scan', 'opening_bars', 'session_bars'])
/** One row per (kind, day, symbol): re-sends update it instead of appending. */
export const UPSERT = new Set(['orb', 'daily_scan', 'opening_bars', 'session_bars'])
/** Days each kind is kept (by trading_day; day-plan spec §2). day_plan rows are not pruned here: the day-plan
 * function deletes them only after their final plans are recorded in plan_results (day-plan/results.ts). */
export const RETENTION: [string[], number][] = [
  [['hot_snapshot', 'heartbeat'], 3],
  [['session_bars'], 5],
  [['daily_scan', 'opening_bars', 'orb'], 10],
]

export interface SignalWrite { kind: string; trading_day: string; symbol: string | null; payload: unknown; updated_at: string }

export interface IngestDeps {
  /** INGEST_SECRET; at least 24 characters. */
  secret: string | undefined
  now: () => Date
  /** Insert (upsert on kind, trading_day, symbol when `upsert`); the error text, or null when it worked. */
  write: (rows: SignalWrite[], upsert: boolean) => Promise<string | null>
  /** Delete rows of these kinds with trading_day before `before`. A failure is ignored (the next call retries). */
  prune: (kinds: string[], before: string) => Promise<void>
}

/** body is read only after the secret matched (an unauthenticated request is never parsed). */
export interface IngestRequest { method: string; secretHeader: string | null; body: () => Promise<unknown> }
export interface IngestResponse { status: number; body: Record<string, unknown> }

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function handleIngest(req: IngestRequest, d: IngestDeps): Promise<IngestResponse> {
  const out = (body: Record<string, unknown>, status = 200): IngestResponse => ({ status, body })
  if (req.method !== 'POST') return out({ error: 'Use POST' }, 405)
  if (!d.secret || d.secret.length < 24) return out({ error: 'INGEST_SECRET is not set (min 24 chars)' }, 500)
  if (!safeEqual(req.secretHeader ?? '', d.secret)) return out({ error: 'Unauthorized' }, 401)

  const body = await req.body().catch(() => null) as { rows?: unknown } | null
  const rows = Array.isArray(body?.rows) ? body.rows as Record<string, unknown>[] : null
  if (!rows || rows.length === 0 || rows.length > 200) return out({ error: 'Expected 1-200 rows' }, 400)

  // The column default applies on insert only, so every write stamps updated_at (the app loads rows newer than it holds).
  const now = d.now()
  const stamp = now.toISOString()
  const clean: SignalWrite[] = []
  for (const r of rows) {
    const kind = String(r?.kind ?? '')
    const day = String(r?.trading_day ?? '')
    const symbol = r?.symbol == null ? null : String(r.symbol).toUpperCase()
    if (!KINDS.has(kind) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return out({ error: 'Invalid row' }, 400)
    if (symbol != null && !/^[A-Z0-9.\- ]{1,12}$/.test(symbol)) return out({ error: 'Invalid symbol' }, 400)
    const payload = r?.payload ?? {}
    if (JSON.stringify(payload).length > 50_000) return out({ error: 'Payload too large' }, 400)
    clean.push({ kind, trading_day: day, symbol, payload, updated_at: stamp })
  }

  // ORB, daily-scan, opening-bars and session-bars rows upsert on (kind, trading_day, symbol); everything else is appended.
  for (const [list, upsert] of [[clean.filter(r => UPSERT.has(r.kind)), true], [clean.filter(r => !UPSERT.has(r.kind)), false]] as const) {
    if (list.length === 0) continue
    const error = await d.write(list, upsert)
    if (error) return out({ error }, 502)
  }

  // Keep the table small: drop each kind's rows older than its retention (errors are ignored; the next call retries).
  for (const [kinds, days] of RETENTION) {
    const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10)
    await d.prune(kinds, cutoff).catch(() => {})
  }

  return out({ ok: true, inserted: clean.length })
}
