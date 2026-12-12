import { expect, test, vi } from 'vitest'
import { makeFlexHandler } from './ibkr-flex-handler'

const config = {
  VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'feature/ttt-ibkr-flex',
  IBKR_FLEX_OWNER_ID: 'expected', IBKR_FLEX_TOKEN: '111', IBKR_FLEX_QUERY_ID: '222', IBKR_FLEX_ACCOUNT_ID: 'UTEST',
  VITE_SUPABASE_URL: 'https://ttttest.supabase.co', VITE_SUPABASE_ANON_KEY: 'pub',
}
const req = (method = 'POST', auth = true) => new Request('https://preview.example/api/ibkr-flex', {
  method, headers: auth ? { Authorization: 'Bearer test' } : {},
})
const snapshot = { from: '2026-11-01', to: '2026-11-30', cash: [], fills: [], positions: [] }

test('production, other preview branches, missing secrets and anonymous requests never call a broker', async () => {
  const auth = vi.fn(), broker = vi.fn()
  for (const extra of [{ VERCEL_ENV: 'production' }, { VERCEL_GIT_COMMIT_REF: 'another' }, { IBKR_FLEX_TOKEN: undefined }]) {
    expect((await makeFlexHandler({ ...config, ...extra }, auth, broker)(req())).ok).toBe(false)
  }
  expect((await makeFlexHandler(config, auth, broker)(req('POST', false))).status).toBe(401)
  expect((await makeFlexHandler(config, auth, broker)(req('GET'))).status).toBe(405)
  expect(auth).not.toHaveBeenCalled()
  expect(broker).not.toHaveBeenCalled()
})

test('a valid session belonging to a different user receives no data', async () => {
  const auth = vi.fn(async () => Response.json({id: 'other'})), broker = vi.fn()
  expect((await makeFlexHandler(config, auth, broker)(req())).status).toBe(403)
  expect(broker).not.toHaveBeenCalled()
})

test('verified owner receives private non-cached snapshot only', async () => {
  const auth = vi.fn(async () => Response.json({id: 'expected'})), broker = vi.fn(async () => snapshot)
  const res = await makeFlexHandler(config, auth, broker)(req())
  expect(await res.json()).toEqual(snapshot)
  expect(res.headers.get('Cache-Control')).toContain('no-store')
  expect(broker).toHaveBeenCalledTimes(1)
})

test('upstream errors do not expose credentials or report contents', async () => {
  const auth = vi.fn(async () => Response.json({id: 'expected'}))
  const broker = vi.fn(async () => { throw new Error('credentials and contents') })
  const res = await makeFlexHandler(config, auth, broker)(req())
  expect(res.status).toBe(502)
  expect(await res.json()).toEqual({ code: 'unavailable' })
})
