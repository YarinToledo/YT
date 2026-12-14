import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { AI_ROUTE_MAX, AI_ROUTES, aiCapKey, aiCapKeepFrom, reserveAiRoute, type AiRoute } from './aicap'

const day = '2026-12-15'
/** A fake PostgREST rpc: lt_ai_reserve answers the next count, or [] once p_max is reached (no row). */
function fakeRpc(counts: Record<string, number> = {}, status = 200) {
  const calls: { url: string; body: { p_key: string; p_day: string; p_max: number } }[] = []
  const fetcher = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    calls.push({ url, body })
    if (status !== 200) return new Response('{}', { status })
    const used = counts[body.p_key] ?? 0
    if (used >= body.p_max) return Response.json([])
    counts[body.p_key] = used + 1
    return Response.json(used + 1)
  }
  return { fetcher, calls, counts }
}
const env = { url: 'https://x.supabase.co', serviceKey: 'service' }

describe('market-data daily caps on the Claude routes (qa M-1)', () => {
  it('every Claude route that had no cap has one, and lt inputs keeps its own', () => {
    expect([...AI_ROUTES].sort()).toEqual(['ai', 'catalyst', 'rank', 'research'])
    for (const r of AI_ROUTES) expect(AI_ROUTE_MAX[r]).toBeGreaterThan(0)
  })
  it('a per-route, per-day key apart from the long-term ai_usage:<day> counter', () => {
    expect(aiCapKey('ai', day)).toBe('md_ai_usage:ai:2026-12-15')
    expect(aiCapKey('rank', day)).not.toMatch(/^ai_usage:/)
    expect(aiCapKeepFrom(day)).toBe('2026-11-15')
  })
  it('reserves through lt_ai_reserve with the service key; the route max passes as p_max', async () => {
    const { fetcher, calls } = fakeRpc()
    const u = await reserveAiRoute('catalyst', day, env, fetcher)
    expect(u).toEqual({ today: 1, max: AI_ROUTE_MAX.catalyst })
    expect(calls[0].url).toBe('https://x.supabase.co/rest/v1/rpc/lt_ai_reserve')
    expect(calls[0].body).toEqual({ p_key: 'md_ai_usage:catalyst:2026-12-15', p_day: day, p_max: AI_ROUTE_MAX.catalyst })
  })
  it('allows exactly max calls a day, then null (the handler answers 429)', async () => {
    const rpc = fakeRpc()
    for (let i = 1; i <= AI_ROUTE_MAX.rank; i++) expect((await reserveAiRoute('rank', day, env, rpc.fetcher))?.today).toBe(i)
    expect(await reserveAiRoute('rank', day, env, rpc.fetcher)).toBeNull()
    expect(await reserveAiRoute('ai', day, env, rpc.fetcher)).toEqual({ today: 1, max: AI_ROUTE_MAX.ai }) // other routes unaffected
    expect(await reserveAiRoute('rank', '2026-12-16', env, rpc.fetcher)).toEqual({ today: 1, max: AI_ROUTE_MAX.rank }) // a new day
  })
  it('fails closed: a DB error or a missing service key throws (the handler answers 502, Claude is not called)', async () => {
    await expect(reserveAiRoute('ai', day, env, fakeRpc({}, 500).fetcher)).rejects.toThrow()
    await expect(reserveAiRoute('ai', day, { url: env.url, serviceKey: '' }, fakeRpc().fetcher)).rejects.toThrow()
  })
  it('a malformed rpc answer counts as no reservation, not as a pass', async () => {
    const odd = async () => Response.json({ nope: 1 })
    expect(await reserveAiRoute('ai', day, env, odd)).toBeNull()
  })
  it('index.ts reserves before each Claude route (research, ai, catalyst, rank)', () => {
    const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')
    const blocks: [AiRoute, string][] = [['research', 'body?.research'], ['ai', 'body?.ai'], ['catalyst', 'body?.catalyst'], ['rank', 'body?.rank']]
    for (const [route, guard] of blocks) {
      const at = src.indexOf(`if (${guard})`)
      expect(at, guard).toBeGreaterThan(-1)
      const next = src.indexOf('\n  if (body?.', at + 10)
      const block = src.slice(at, next === -1 ? undefined : next)
      const reserve = block.indexOf(`gateAi('${route}')`)
      expect(reserve, `${route} reserves`).toBeGreaterThan(-1)
      const call = Math.min(...['callClaude(', 'runAnalyst(', 'runCatalyst(', 'runRanker('].map(c => block.indexOf(c)).filter(i => i > -1))
      expect(reserve, `${route} reserves before Claude`).toBeLessThan(call)
    }
  })
})
