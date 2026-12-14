/** Daily caps on the paid Claude routes of market-data (qa security review 2026-Q4, M-1). Each route has its own
 * counter per UTC day in lt_reference (md_ai_usage:<route>:<day>), raised by lt_ai_reserve (migration 20261203020000),
 * which reads and raises in one statement so concurrent calls cannot both pass. The long-term inputs route keeps its own
 * counter (ltinputs.ts, ai_usage:<day>). Every call is a user's click; the caps are assumptions (A), set well above a
 * day of normal use and far below a runaway loop. Pure apart from the injected fetch. */

export const AI_ROUTES = ['ai', 'catalyst', 'rank', 'research'] as const
export type AiRoute = typeof AI_ROUTES[number]

/** Calls per route per UTC day (A). */
export const AI_ROUTE_MAX: Readonly<Record<AiRoute, number>> = { ai: 20, catalyst: 40, rank: 10, research: 15 }
/** Days the md_ai_usage rows are kept. */
export const AI_CAP_KEEP_DAYS = 30

export const aiCapKey = (route: AiRoute, day: string) => `md_ai_usage:${route}:${day}`
/** The first day whose md_ai_usage rows are kept; older rows may be deleted. */
export const aiCapKeepFrom = (today: string): string =>
  new Date(Date.parse(`${today}T00:00:00Z`) - AI_CAP_KEEP_DAYS * 86_400_000).toISOString().slice(0, 10)

type Fetch = (url: string, init: RequestInit) => Promise<Response>

/** The count lt_ai_reserve returned through PostgREST rpc (a scalar or a one-row list); null for no row or junk. */
function count(body: unknown, max: number): number | null {
  const v = Array.isArray(body) ? body[0] : body
  const n = v && typeof v === 'object' ? (v as Record<string, unknown>).lt_ai_reserve : v
  return typeof n === 'number' && Number.isFinite(n) && n >= 1 && n <= max ? Math.floor(n) : null
}

/** Count one call of `route` for `day` before Claude runs. Returns the new count, or null when the cap is used up
 * (answer 429). Throws when the counter cannot be reached (answer 502 and do not call Claude: fail closed). */
export async function reserveAiRoute(route: AiRoute, day: string, env: { url: string; serviceKey: string }, fetcher: Fetch = fetch): Promise<{ today: number; max: number } | null> {
  if (!env.url || !env.serviceKey) throw new Error('usage counter not configured')
  const max = AI_ROUTE_MAX[route]
  const r = await fetcher(`${env.url}/rest/v1/rpc/lt_ai_reserve`, {
    method: 'POST',
    headers: { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_key: aiCapKey(route, day), p_day: day, p_max: max }),
  })
  if (!r.ok) throw new Error(`DB ${r.status}`)
  const next = count(await r.json(), max)
  return next === null ? null : { today: next, max }
}
