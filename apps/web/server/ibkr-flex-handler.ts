import { retrieve } from './ibkr-flex.js'

type Env = Record<string, string | undefined>
type Read = typeof fetch

export function makeFlexHandler(env: Env, read: Read = fetch, broker = retrieve) {
  let loading = false
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
  })

  return async (req: Request) => {
    // Even mis-scoped secrets cannot enable this on a production deployment.
    if (env.VERCEL_ENV !== 'preview' || env.VERCEL_GIT_COMMIT_REF !== 'feature/ttt-ibkr-flex') return json({ code: 'unconfigured' }, 404)
    if (req.method !== 'POST') return json({ code: 'method' }, 405)
    const auth = req.headers.get('Authorization')
    if (!auth?.startsWith('Bearer ')) return json({ code: 'login' }, 401)
    const owner = env.IBKR_FLEX_OWNER_ID
    const token = env.IBKR_FLEX_TOKEN
    const query = env.IBKR_FLEX_QUERY_ID
    const account = env.IBKR_FLEX_ACCOUNT_ID
    const url = env.VITE_SUPABASE_URL
    const key = env.VITE_SUPABASE_ANON_KEY
    if (!owner || !token || !query || !account || !url || !key) return json({ code: 'unconfigured' }, 503)
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:' || !/^[a-z0-9]+\.supabase\.co$/.test(parsed.hostname) || parsed.username || parsed.password || parsed.port) return json({ code: 'unconfigured' }, 503)
      const r = await read(new URL('/auth/v1/user', parsed), {
        headers: { apikey: key, Authorization: auth }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(4000),
      })
      if (!r.ok) return json({ code: 'login' }, 401)
      const { id } = await r.json()
      if (typeof id !== 'string' || id !== owner) return json({ code: 'forbidden' }, 403)
      if (loading) return json({ code: 'busy' }, 429)
      loading = true
      try { return json(await broker({ token, query, account })) }
      finally { loading = false }
    } catch (error) {
      // Never log the request URL, upstream body, or credentials.
      const code = error instanceof Error && error.message === 'report_pending' ? 'pending' : 'unavailable'
      return json({ code }, 502)
    }
  }
}
