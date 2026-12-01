// Supabase Edge Function: ingest
// Receives signals from the IBKR worker running on your cloud server and stores them in `market_signals`.
// The worker authenticates with a shared secret (INGEST_SECRET) in the `x-ingest-secret` header,
// plus the project's anon key as Authorization (so the default JWT check passes).
// Secrets: INGEST_SECRET (you create it). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Needs the day-plan migration (20261202020000_day_plan.sql: the session_bars kind and the updated_at column) first.

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** Constant-time string comparison. */
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

// `day_plan` rows are written by the day-plan function only, never through ingest.
const KINDS = new Set(['orb', 'hot_snapshot', 'heartbeat', 'daily_scan', 'opening_bars', 'session_bars'])
/** One row per (kind, day, symbol): re-sends update it instead of appending. */
const UPSERT = new Set(['orb', 'daily_scan', 'opening_bars', 'session_bars'])
/** Days each kind is kept (by trading_day; day-plan spec §2). day_plan rows are pruned here too. */
const RETENTION: [string[], number][] = [
  [['hot_snapshot', 'heartbeat'], 3],
  [['session_bars'], 5],
  [['daily_scan', 'opening_bars', 'orb'], 10],
  [['day_plan'], 30],
]

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)
  const secret = Deno.env.get('INGEST_SECRET')
  if (!secret || secret.length < 24) return json({ error: 'INGEST_SECRET is not set (min 24 chars)' }, 500)
  if (!safeEqual(req.headers.get('x-ingest-secret') ?? '', secret)) return json({ error: 'Unauthorized' }, 401)

  const body = await req.json().catch(() => null)
  const rows = Array.isArray(body?.rows) ? body.rows : null
  if (!rows || rows.length === 0 || rows.length > 200) return json({ error: 'Expected 1-200 rows' }, 400)

  // The column default applies on insert only, so every write stamps updated_at (the app loads rows newer than it holds).
  const now = new Date().toISOString()
  const clean = []
  for (const r of rows) {
    const kind = String(r?.kind ?? '')
    const day = String(r?.trading_day ?? '')
    const symbol = r?.symbol == null ? null : String(r.symbol).toUpperCase()
    if (!KINDS.has(kind) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return json({ error: 'Invalid row' }, 400)
    if (symbol != null && !/^[A-Z0-9.\- ]{1,12}$/.test(symbol)) return json({ error: 'Invalid symbol' }, 400)
    const payload = r?.payload ?? {}
    if (JSON.stringify(payload).length > 50_000) return json({ error: 'Payload too large' }, 400)
    clean.push({ kind, trading_day: day, symbol, payload, updated_at: now })
  }

  const url = Deno.env.get('SUPABASE_URL')!
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }

  // ORB, daily-scan, opening-bars and session-bars rows upsert on (kind, trading_day, symbol); everything else is appended.
  const orb = clean.filter(r => UPSERT.has(r.kind))
  const rest = clean.filter(r => !UPSERT.has(r.kind))
  for (const [list, prefer, qs] of [
    [orb, 'resolution=merge-duplicates,return=minimal', '?on_conflict=kind,trading_day,symbol'],
    [rest, 'return=minimal', ''],
  ] as const) {
    if (list.length === 0) continue
    const r = await fetch(`${url}/rest/v1/market_signals${qs}`, { method: 'POST', headers: { ...headers, Prefer: prefer }, body: JSON.stringify(list) })
    if (!r.ok) return json({ error: `DB ${r.status}: ${(await r.text()).slice(0, 200)}` }, 502)
  }

  // Keep the table small: drop each kind's rows older than its retention (errors are ignored; the next call retries).
  for (const [kinds, days] of RETENTION) {
    const cutoff = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
    await fetch(`${url}/rest/v1/market_signals?kind=in.(${kinds.join(',')})&trading_day=lt.${cutoff}`, { method: 'DELETE', headers }).catch(() => {})
  }

  return json({ ok: true, inserted: clean.length })
})
