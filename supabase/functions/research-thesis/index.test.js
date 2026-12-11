import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let run
const cfg = { SUPABASE_URL: 'https://edge-test.invalid', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', ANTHROPIC_API_KEY: 'server-only' }
const req = (body = { ticker: 'MU', cik: '0000723125', lang: 'he' }) => new Request('http://localhost', { method: 'POST', headers: { Authorization: 'Bearer user', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const company = { cik: 723125, tickers: ['MU'], filings: { recent: { form: ['10-K'], filingDate: ['2026-10-05'], accessionNumber: ['0000723125-26-000023'], primaryDocument: ['mu.htm'] } } }

const mock = (opts = {}) => vi.fn(async (url, init) => {
  if (url.endsWith('/auth/v1/user')) return new Response(null, { status: opts.auth ?? 200 })
  if (url.startsWith('https://data.sec.gov/submissions/')) return Response.json(company)
  if (url.startsWith('https://data.sec.gov/api/xbrl/companyfacts/')) return Response.json({ cik: 723125, facts: { 'us-gaap': { Revenues: { units: { USD: [{val: 133200000000, start:'2025-09-04', end:'2026-09-03', filed:'2026-10-05', form:'10-K', fy:2026, fp:'FY'}] } } } } })
  if (url.startsWith('https://www.sec.gov/Archives/')) return new Response('<p>Risk factors. Official public evidence. '.repeat(120) + '</p>', { status: opts.filing ?? 200 })
  if (url.includes('/rpc/lt_ai_reserve')) return Response.json(opts.quota === undefined ? 1 : opts.quota)
  if (url === 'https://api.anthropic.com/v1/messages') {
    if (opts.provider) return new Response(null, { status: opts.provider })
    expect(String(init?.body)).not.toMatch(/Bearer user|service-role|portfolio holdings/)
    expect(String(init?.body)).toContain('Official public evidence')
    return Response.json({ content: [{ type: 'tool_use', name: 'submit', input: { business: { text: 'העסק מוכר רכיבי זיכרון לפי הדוח השנתי', sources: ['SEC1','fabricated'] }, risks: { text: 'Unverified', sources: ['fabricated'] } } }] })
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
  it('returns a clearly labeled SEC fallback when filing text, model quota or provider fails', async () => {
    for (const [opts,calls] of [[{ filing: 403 },4], [{ quota: null },5], [{provider:503},6]]) {
      const f = mock(opts); vi.stubGlobal('fetch',f)
      const res = await run(req())
      expect(res.status).toBe(200)
      const data = await res.json()
      expect(data.kind).toBe('sec')
      expect(data.sections.valuation.text).toContain('2026-09-03')
      expect(data.sections.valuation.sources).toEqual(['FACTS'])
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
    expect(f).toHaveBeenCalledTimes(6)
  })
})
