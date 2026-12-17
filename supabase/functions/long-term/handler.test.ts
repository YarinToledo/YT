import { describe, expect, it } from 'vitest'
import { makeHandler } from './handler.ts'
import { MAX_BODY } from './jobs.ts'

/** The long-term function over HTTP: makeHandler with a fake env and a fake fetch that plays Supabase Auth and
 * PostgREST. Covers who may run scan_run (401) and whose scan it runs (404), end to end through the handler. */
const URL_ = 'https://proj.supabase.co'
const OWNER = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const SCAN = '33333333-3333-4333-8333-333333333333'
const CRON = 'c'.repeat(32)
const ENV: Record<string, string> = {
  SUPABASE_URL: URL_, SUPABASE_ANON_KEY: 'anon-key', SUPABASE_SERVICE_ROLE_KEY: 'service-key', LT_CRON_SECRET: CRON, INGEST_SECRET: 'i'.repeat(32),
}
/** JWT → the user id Supabase Auth answers for it. */
const TOKENS: Record<string, unknown> = { 'Bearer owner': OWNER, 'Bearer other': OTHER, 'Bearer not-a-uuid': 'abc' }
/** A JWT for which Supabase Auth answers an error whose body still carries an id: the status decides, not the body. */
const REFUSED_WITH_ID = 'Bearer refused-with-id'

function setup(env: Record<string, string> = ENV) {
  const calls: string[] = []
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    calls.push(url)
    const auth = new Headers(init?.headers).get('Authorization') ?? ''
    if (url === `${URL_}/auth/v1/user`) {
      if (auth === REFUSED_WITH_ID) return Response.json({ id: OWNER }, { status: 403 })
      const id = TOKENS[auth]
      return id ? Response.json({ id }) : Response.json({ msg: 'bad jwt' }, { status: 401 })
    }
    if (url.startsWith(`${URL_}/rest/v1/lt_saved_scans?`)) {
      // the scan belongs to OWNER: PostgREST returns it only when both filters match
      const mine = url.includes(`id=eq.${SCAN}`) && url.includes(`user_id=eq.${OWNER}`)
      return Response.json(mine ? [{ id: SCAN, user_id: OWNER, name: 'n', def: null, schedule: 'manual' }] : [])
    }
    if (url.startsWith(`${URL_}/rest/v1/account_settings?`)) {
      // two accounts: only LT_OWNER_USER_ID (a user_id filter) picks the owner
      return Response.json(url.includes(`user_id=eq.${OWNER}`) ? [{ user_id: OWNER, prefs: {} }] : [{ user_id: OWNER, prefs: {} }, { user_id: OTHER, prefs: {} }])
    }
    if (url.startsWith(`${URL_}/rest/v1/`)) return Response.json([])
    throw new Error(`unexpected fetch ${url}`)
  }) as typeof fetch
  const handler = makeHandler({ env: k => env[k], fetch: fakeFetch })
  const call = async (body: unknown, headers: Record<string, string> = {}, method = 'POST') => {
    const raw = typeof body === 'string' ? body : JSON.stringify(body)
    const r = await handler(new Request(`${URL_}/functions/v1/long-term`, { method, headers, body: method === 'POST' ? raw : undefined }))
    return { status: r.status, body: await r.json().catch(() => null) }
  }
  return { call, calls }
}

const scanRun = { mode: 'scan_run', scanId: SCAN }
const rest = (calls: string[]) => calls.filter(u => u.includes('/rest/v1/'))

describe('scan_run over HTTP: 401', () => {
  it('no Authorization header: 401 unauthorized, and no database call', async () => {
    const t = setup()
    expect(await t.call(scanRun)).toEqual({ status: 401, body: { error: 'Unauthorized', key: 'unauthorized' } })
    expect(t.calls).toEqual([])
  })

  it('a JWT Supabase Auth refuses: 401, and only the auth call', async () => {
    const t = setup()
    expect((await t.call(scanRun, { Authorization: 'Bearer expired' })).status).toBe(401)
    expect(t.calls).toEqual([`${URL_}/auth/v1/user`])
  })

  it('an auth error answer is refused even when its body carries a valid id', async () => {
    const t = setup()
    expect((await t.call(scanRun, { Authorization: REFUSED_WITH_ID })).status).toBe(401)
    expect(rest(t.calls)).toEqual([])
  })

  it('a cron secret with a valid JWT beside it: still the cron caller, 401, and the JWT is never checked', async () => {
    const t = setup()
    expect((await t.call(scanRun, { 'x-cron-secret': CRON, Authorization: 'Bearer owner' })).status).toBe(401)
    expect(t.calls).toEqual([])
  })

  it('an auth answer whose id is not a UUID: 401', async () => {
    const t = setup()
    expect((await t.call(scanRun, { Authorization: 'Bearer not-a-uuid' })).status).toBe(401)
    expect(rest(t.calls)).toEqual([])
  })

  it('the cron secret is not a user: 401, and no auth call', async () => {
    const t = setup()
    expect(await t.call(scanRun, { 'x-cron-secret': CRON })).toEqual({ status: 401, body: { error: 'Unauthorized', key: 'unauthorized' } })
    expect(t.calls).toEqual([])
  })

  it('without SUPABASE_ANON_KEY no user can be checked: 401', async () => {
    const { SUPABASE_ANON_KEY: _, ...env } = ENV
    const t = setup(env)
    expect((await t.call(scanRun, { Authorization: 'Bearer owner' })).status).toBe(401)
    expect(t.calls).toEqual([])
  })
})

describe('scan_run over HTTP: 404', () => {
  it("another user's scan: 404 not_found, looked up by both the scan id and the caller's id", async () => {
    const t = setup()
    expect(await t.call(scanRun, { Authorization: 'Bearer other' })).toEqual({ status: 404, body: { error: 'No such saved scan', key: 'not_found' } })
    const r = rest(t.calls)
    expect(r).toHaveLength(1)                                  // no lt_jobs failure row for a client error
    expect(r[0]).toContain(`id=eq.${SCAN}`)
    expect(r[0]).toContain(`user_id=eq.${OTHER}`)
  })

  it('a scan id that does not exist: 404', async () => {
    const t = setup()
    expect((await t.call({ mode: 'scan_run', scanId: '44444444-4444-4444-8444-444444444444' }, { Authorization: 'Bearer owner' })).status).toBe(404)
  })

  it("the owner's own scan is found (and here fails on its empty definition, not with 404)", async () => {
    const t = setup()
    const r = await t.call(scanRun, { Authorization: 'Bearer owner' })
    expect(r.status).toBe(422)
    expect(r.body.key).toBe('bad_def')
  })
})

describe('the handler before auth', () => {
  it('a bad scanId is 400 before any call; GET is 405; OPTIONS answers CORS', async () => {
    const t = setup()
    expect(await t.call({ mode: 'scan_run', scanId: 'x' }, { Authorization: 'Bearer owner' })).toEqual({ status: 400, body: { error: 'scanId must be a UUID', key: 'bad_scan_id' } })
    expect((await t.call(null, {}, 'GET')).status).toBe(405)
    const h = makeHandler({ env: k => ENV[k], fetch: (async () => { throw new Error('no') }) as typeof fetch })
    const o = await h(new Request(`${URL_}/x`, { method: 'OPTIONS' }))
    expect([o.status, o.headers.get('Access-Control-Allow-Origin')]).toEqual([200, '*'])
    expect(t.calls).toEqual([])
  })
})

describe('modes a signed-in user may not run (MODE_CALLERS)', () => {
  const notForUsers = [{ mode: 'facts' }, { mode: 'price_plan' }, { mode: 'prices', rows: [{ s: 'AAPL', bars: [] }] }, { mode: 'digest', dryRun: true }, { mode: 'filings', dryRun: true }]

  for (const body of notForUsers) {
    it(`a signed-in user calling ${body.mode}: 401, and no database call`, async () => {
      const t = setup()
      expect(await t.call(body, { Authorization: 'Bearer owner' })).toEqual({ status: 401, body: { error: 'Unauthorized', key: 'unauthorized' } })
      expect(rest(t.calls)).toEqual([])
    })
  }

  it('the cron secret on a user mode (build, setup_check): 401, and no call', async () => {
    const t = setup()
    for (const body of [{ mode: 'build', symbol: 'AAPL' }, { mode: 'setup_check' }]) {
      expect((await t.call(body, { 'x-cron-secret': CRON })).status, body.mode).toBe(401)
    }
    expect(t.calls).toEqual([])
  })

  it('the ingest secret (the worker) on a cron mode (digest): 401, and no call', async () => {
    const t = setup()
    expect((await t.call({ mode: 'digest', dryRun: true }, { 'x-ingest-secret': 'i'.repeat(32) })).status).toBe(401)
    expect(t.calls).toEqual([])
  })
})

describe('the owner (LT_OWNER_USER_ID)', () => {
  it('with two accounts and no LT_OWNER_USER_ID, a cron filings run is 500 owner_ambiguous', async () => {
    const t = setup()
    const r = await t.call({ mode: 'filings', dryRun: true }, { 'x-cron-secret': CRON })
    expect([r.status, r.body.key]).toEqual([500, 'owner_ambiguous'])
  })

  it('LT_OWNER_USER_ID picks the owner: the run reads that account, and its holdings by that id', async () => {
    const t = setup({ ...ENV, LT_OWNER_USER_ID: ` ${OWNER} ` })
    const r = await t.call({ mode: 'filings', dryRun: true }, { 'x-cron-secret': CRON })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ ok: true, held: 0, found: 0 })
    const settings = rest(t.calls).filter(u => u.includes('/account_settings?'))
    expect(settings).toEqual([`${URL_}/rest/v1/account_settings?select=user_id,prefs&user_id=eq.${OWNER}`])
    expect(rest(t.calls).some(u => u.includes('/trades?') && u.includes(`user_id=eq.${OWNER}`))).toBe(true)
  })
})

describe('the body size limit (MAX_BODY)', () => {
  /** A scan_run body padded to exactly n characters. */
  const padded = (n: number) => {
    const head = `{"mode":"scan_run","scanId":"${SCAN}","pad":"`
    return head + 'x'.repeat(n - head.length - 2) + '"}'
  }

  it('a body one character over the limit, sent without content-length: 400 body_too_large, and no call', async () => {
    const t = setup()
    const body = padded(MAX_BODY + 1)
    expect(body.length).toBe(MAX_BODY + 1)
    expect(await t.call(body, { Authorization: 'Bearer owner' })).toEqual({ status: 400, body: { error: 'Body too large', key: 'body_too_large' } })
    expect(t.calls).toEqual([])
  })

  it('a body of exactly the limit is read: it goes on to the auth check', async () => {
    const t = setup()
    const body = padded(MAX_BODY)
    expect(body.length).toBe(MAX_BODY)
    expect((await t.call(body)).status).toBe(401)
  })

  it('a content-length over the limit is refused before the body is read', async () => {
    const t = setup()
    expect((await t.call(scanRun, { Authorization: 'Bearer owner', 'content-length': String(MAX_BODY + 1) })).body).toEqual({ error: 'Body too large', key: 'body_too_large' })
    expect(t.calls).toEqual([])
  })
})
