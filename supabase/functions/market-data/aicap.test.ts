import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { AI_ROUTE_MAX, AI_ROUTES, RANK_MAX_CANDIDATES, aiCapKey, aiCapKeepFrom, aiGate, rankRequestError, reserveAiRoute, type AiRoute } from './aicap'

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

describe('aiGate: the answer each Claude route gets before Claude runs (qa follow-up to M-1)', () => {
  it('fails closed with 502 when the counter throws, answers non-OK or has no service key', async () => {
    const boom = async () => { throw new Error('network') }
    for (const [e, f] of [[env, boom], [env, fakeRpc({}, 500).fetcher], [{ url: env.url, serviceKey: '' }, fakeRpc().fetcher]] as const) {
      const g = await aiGate('ai', day, e, f)
      expect('deny' in g && g.deny.status).toBe(502)
    }
  })
  it('429 with the route and its cap once the cap is used up', async () => {
    const g = await aiGate('rank', day, env, fakeRpc({ [aiCapKey('rank', day)]: AI_ROUTE_MAX.rank }).fetcher)
    expect(g).toEqual({ deny: { status: 429, body: { error: 'Daily AI limit reached', key: 'ai_daily_max', route: 'rank', usage: { today: AI_ROUTE_MAX.rank, max: AI_ROUTE_MAX.rank } } } })
  })
  it('allows a call within the cap; prunes old counters only on the first call of the day', async () => {
    const rpc = fakeRpc()
    expect(await aiGate('catalyst', day, env, rpc.fetcher)).toEqual({ allow: { today: 1, max: AI_ROUTE_MAX.catalyst }, prune: true })
    expect(await aiGate('catalyst', day, env, rpc.fetcher)).toEqual({ allow: { today: 2, max: AI_ROUTE_MAX.catalyst }, prune: false })
  })
})

describe('rankRequestError: an invalid rank request is refused before it uses the cap (qa follow-up to M-1)', () => {
  const c = (n: number) => Array.from({ length: n }, (_, i) => ({ symbol: `S${i}`, price: 10 }))
  it('accepts what the site sends: 1–12 candidates with a symbol', () => {
    expect(rankRequestError({ candidates: c(1), trader: {} })).toBeNull()
    expect(rankRequestError({ candidates: c(12), trader: { equityUsd: 1 } })).toBeNull()
  })
  it('refuses a missing, empty, too long or malformed candidate list, and an oversized payload', () => {
    expect(rankRequestError(null)).toBe('Invalid candidates')
    expect(rankRequestError({ candidates: [] })).toBe('Invalid candidates')
    expect(rankRequestError({ candidates: 'AAPL' })).toBe('Invalid candidates')
    expect(rankRequestError({ candidates: c(RANK_MAX_CANDIDATES + 1) })).toBe('Invalid candidates')
    expect(rankRequestError({ candidates: [{ price: 1 }] })).toBe('Invalid candidates')
    expect(rankRequestError({ candidates: [{ symbol: '' }] })).toBe('Invalid candidates')
    expect(rankRequestError({ candidates: c(1), trader: { note: 'x'.repeat(60_001) } })).toBe('Context too large')
  })
  it('index.ts validates the rank request before gateAi', () => {
    const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')
    const at = src.indexOf('if (body?.rank)')
    const block = src.slice(at, src.indexOf('\n  }\n', at))
    expect(block.indexOf('rankRequestError(')).toBeGreaterThan(-1)
    expect(block.indexOf('rankRequestError(')).toBeLessThan(block.indexOf("gateAi('rank')"))
  })
})

describe('index.ts gateAi passes a deny on (qa follow-up to #74)', () => {
  it("returns the 429 / 502 json when aiGate denies, and null only when it allows", () => {
    const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')
    const at = src.indexOf('async function gateAi(')
    expect(at).toBeGreaterThan(-1)
    const body = src.slice(at, src.indexOf('\n}\n', at))
    // The deny branch answers with aiGate's own status and body (a 'return null' there would fail open).
    expect(body).toMatch(/if \('deny' in g\) return json\(g\.deny\.body, g\.deny\.status\)/)
    // The only null is the last statement, after the deny branch.
    expect(body.match(/return null/g)).toHaveLength(1)
    expect(body.indexOf("'deny' in g")).toBeLessThan(body.lastIndexOf('return null'))
  })
})
