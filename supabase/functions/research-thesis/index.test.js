import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let run
const cfg = { SUPABASE_URL: 'https://edge-test.invalid', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', ANTHROPIC_API_KEY: 'server-only' }
const req = (body = { ticker: 'MU', cik: '0000723125', lang: 'he' }) => new Request('http://localhost', { method: 'POST', headers: { Authorization: 'Bearer user', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const company = { cik: 723125, tickers: ['MU'], filings: { recent: { form: ['10-K'], filingDate: ['2026-10-05'], accessionNumber: ['0000723125-26-000023'], primaryDocument: ['mu.htm'] } } }

const mock = (opts = {}) => vi.fn(async (url, init) => {
  if (url.endsWith('/auth/v1/user')) return new Response(null, { status: opts.auth ?? 200 })
  if (url.startsWith('https://data.sec.gov/submissions/')) return Response.json(company)
  if (url.startsWith('https://www.sec.gov/Archives/')) return new Response('<p>Risk factors. Official public evidence. '.repeat(120) + '</p>', { status: opts.filing ?? 200 })
  if (url.includes('/rpc/lt_ai_reserve')) return Response.json(opts.quota === undefined ? 1 : opts.quota)
  if (url === 'https://api.anthropic.com/v1/messages') {
    expect(String(init?.body)).not.toMatch(/Bearer user|service-role|portfolio holdings/)
    expect(String(init?.body)).toContain('Official public evidence')
    return Response.json({ content: [{ type: 'tool_use', name: 'submit', input: { business: { text: 'מגובה בדוח', sources: ['SEC1','fabricated'] }, risks: { text: 'Unverified', sources: ['fabricated'] } } }] })
  }
  throw new Error('Unexpected destination: ' + url)
})

beforeEach(async () => {
  vi.resetModules()
  vi.stubGlobal('Deno', { env: { get: (name) => cfg[name] }, serve: (fn) => { run = fn } })
  await import('./index')
})
afterEach(() => vi.unstubAllGlobals())

describe('authenticated SEC thesis endpoint with mocked providers', () => {
  it('rejects unauthorized requests before reading filings', async () => {
    const f = mock({ auth: 401 }); vi.stubGlobal('fetch', f)
    expect((await run(req())).status).toBe(401)
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('rejects ticker/CIK mismatches before paid calls', async () => {
    const f = mock(); vi.stubGlobal('fetch', f)
    expect((await run(req({ ticker: 'NVDA', cik: '0000723125', lang: 'he' }))).status).toBe(422)
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('does not generate if filing evidence is unavailable or quota exhausted', async () => {
    for (const [opts,status,calls] of [[{ filing: 403 },502,3], [{ quota: null },429,4]]) {
      const f = mock(opts); vi.stubGlobal('fetch',f)
      expect((await run(req())).status).toBe(status)
      expect(f).toHaveBeenCalledTimes(calls)
    }
  })
  it('returns an editable cited draft and flags unsupported sections', async () => {
    const f = mock(); vi.stubGlobal('fetch',f)
    const res = await run(req())
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.ticker).toBe('MU')
    expect(data.sections.business.sources).toEqual(['SEC1'])
    expect(data.sections.risks.sources).toEqual([])
    expect(data.sources[0].filed).toBe('2026-10-05')
    expect(f).toHaveBeenCalledTimes(5)
  })
})
