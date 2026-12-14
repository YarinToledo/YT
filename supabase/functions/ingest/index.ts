// Supabase Edge Function: ingest
// Receives signals from the IBKR worker running on your cloud server and stores them in `market_signals`.
// The worker authenticates with a shared secret (INGEST_SECRET) in the `x-ingest-secret` header,
// plus the project's anon key as Authorization (so the default JWT check passes).
// Secrets: INGEST_SECRET (you create it). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Needs the day-plan migration (20261202020000_day_plan.sql: the session_bars kind and the updated_at column) first.

import { handleIngest } from './run.ts'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function rest() {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  return { url: `${Deno.env.get('SUPABASE_URL')!}/rest/v1/market_signals`, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } }
}

Deno.serve(async (req: Request) => {
  const r = await handleIngest(
    { method: req.method, secretHeader: req.headers.get('x-ingest-secret'), body: () => req.json() },
    {
      secret: Deno.env.get('INGEST_SECRET'),
      now: () => new Date(),
      write: async (rows, upsert) => {
        const { url, headers } = rest()
        const prefer = upsert ? 'resolution=merge-duplicates,return=minimal' : 'return=minimal'
        const res = await fetch(`${url}${upsert ? '?on_conflict=kind,trading_day,symbol' : ''}`, { method: 'POST', headers: { ...headers, Prefer: prefer }, body: JSON.stringify(rows) })
        return res.ok ? null : `DB ${res.status}: ${(await res.text()).slice(0, 200)}`
      },
      prune: async (kinds, before) => {
        const { url, headers } = rest()
        await fetch(`${url}?kind=in.(${kinds.join(',')})&trading_day=lt.${before}`, { method: 'DELETE', headers })
      },
    },
  )
  return json(r.body, r.status)
})
