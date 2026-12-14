import { describe, expect, it } from 'vitest'
import { handleScanAlert, symbolBars, type ScanAlertDeps, type SignalRow } from './run.ts'
import type { RawBar } from '../_shared/scan/alerts.ts'

const SECRET = 's'.repeat(24)
/** Fixtures as in apps/web/src/lib/alerts.test.ts: AAA passes the day-after rule on 2026-11-27, BBB passes nothing. */
function dayAfterBars(): RawBar[] {
  const out: RawBar[] = []
  const d0 = Date.UTC(2026, 7, 1)
  for (let i = 0; i < 80; i++) out.push([new Date(d0 + i * 86_400_000).toISOString().slice(0, 10), 12, 12.3, 11.8, 12, 1_000_000])
  out.push(['2026-11-27', 12, 16, 12, 15.6, 5_000_000])
  return out
}
const flat = (): RawBar[] => Array.from({ length: 60 }, (_, i) => [`2026-09-${String((i % 28) + 1).padStart(2, '0')}`, 50, 50.5, 49.5, 50, 2_000_000] as RawBar)
const open5: RawBar[] = [['09:30', 15, 15.5, 14.8, 15.2, 1], ['09:35', 15.2, 15.9, 15.1, 15.8, 1], ['09:40', 15.8, 15.85, 15.4, 15.5, 1], ['09:45', 15.5, 15.6, 15.0, 15.1, 1], ['09:50', 15.1, 15.3, 14.9, 15.2, 1], ['09:55', 15.2, 15.4, 15.1, 15.3, 1]]

type Db = { days: Record<string, string[]>; rows: Record<string, SignalRow[]> }
const DB: Db = {
  days: { daily_scan: ['2026-11-27'], opening_bars: ['2026-11-30'] },
  rows: {
    'daily_scan:2026-11-27': [
      { symbol: 'AAA', trading_day: '2026-11-27', payload: { bars: dayAfterBars() } },
      { symbol: 'BBB', trading_day: '2026-11-27', payload: { bars: flat() } },
      { symbol: null, trading_day: '2026-11-27', payload: {} },
    ],
    'opening_bars:2026-11-30': [{ symbol: 'AAA', trading_day: '2026-11-30', payload: { bars: open5 } }],
  },
}
function deps(db: Db = DB, over: Partial<ScanAlertDeps> = {}) {
  const sent: { text: string; kind: string; url: string | null }[] = []
  const d: ScanAlertDeps = {
    secret: SECRET, appUrl: 'https://app.example/',
    latestDay: async (kind, before) => (db.days[kind] ?? []).filter(x => !before || x < before).sort().at(-1) ?? null,
    rows: async (kind, day) => db.rows[`${kind}:${day}`] ?? [],
    send: async (text, kind, url) => { sent.push({ text, kind, url }) },
    ...over,
  }
  return { d, sent }
}
let parsed = 0
const req = (body: unknown, secret: string | null = SECRET, method = 'POST') => ({ method, secretHeader: secret, body: async () => { parsed++; return body } })

describe('scan-alert handler', () => {
  it('refuses a wrong method, a missing or short secret, and a wrong secret, before reading anything', async () => {
    let reads = 0
    parsed = 0
    const { d, sent } = deps(DB, { latestDay: async () => { reads++; return null } })
    expect((await handleScanAlert(req({ mode: 'close' }, SECRET, 'GET'), d)).status).toBe(405)
    // qa: the method is checked before the secret (a GET with a wrong secret is 405, not 401).
    expect((await handleScanAlert(req({ mode: 'close' }, 'x'.repeat(24), 'GET'), d)).status).toBe(405)
    expect((await handleScanAlert(req({ mode: 'close' }), { ...d, secret: undefined })).status).toBe(500)
    expect((await handleScanAlert(req({ mode: 'close' }), { ...d, secret: 'short' })).status).toBe(500)
    expect((await handleScanAlert(req({ mode: 'close' }, 'x'.repeat(24)), d)).status).toBe(401)
    expect((await handleScanAlert(req({ mode: 'close' }, null), d)).status).toBe(401)
    expect(reads).toBe(0)
    expect(parsed).toBe(0) // the body of a refused request is never read
    expect(sent).toEqual([])
  })
  it('an unknown mode is a 400 and sends nothing', async () => {
    const { d, sent } = deps()
    expect(await handleScanAlert(req({ mode: 'nope' }), d)).toEqual({ status: 400, body: { error: "mode must be 'close', 'open' or 'test'" } })
    expect(sent).toEqual([])
  })
  it('a failing read or send is a 502 with the message', async () => {
    const { d } = deps(DB, { rows: async () => { throw new Error('DB 500: boom') } })
    expect(await handleScanAlert(req({ mode: 'close' }), d)).toEqual({ status: 502, body: { error: 'DB 500: boom' } })
    const s = deps(DB, { send: async () => { throw new Error('Telegram 400') } })
    expect((await handleScanAlert(req({ mode: 'test' }), s.d)).status).toBe(502)
  })
  it('close with nothing passing sends nothing; open needs an earlier scan', async () => {
    const quiet = deps({ ...DB, rows: { 'daily_scan:2026-11-27': [DB.rows['daily_scan:2026-11-27'][1]] } })
    expect(await handleScanAlert(req({ mode: 'close' }), quiet.d)).toEqual({ status: 200, body: { ok: true, sent: false, day: '2026-11-27', symbols: 1 } })
    expect(quiet.sent).toEqual([])
    const sameDay = deps({ ...DB, days: { daily_scan: ['2026-11-30'], opening_bars: ['2026-11-30'] } })
    expect((await handleScanAlert(req({ mode: 'open' }), sameDay.d)).body).toEqual({ ok: true, sent: false, reason: 'no earlier daily scan' })
  })
  it('symbolBars keeps rows with a symbol and a bars array only', () => {
    expect(symbolBars(DB.rows['daily_scan:2026-11-27']).map(r => r.symbol)).toEqual(['AAA', 'BBB'])
    // qa: bars that are not an array (a string here) are dropped too.
    expect(symbolBars([...DB.rows['daily_scan:2026-11-27'], { symbol: 'CCC', trading_day: '2026-11-27', payload: { bars: 'x' } }]).map(r => r.symbol)).toEqual(['AAA', 'BBB'])
  })
  it('snapshot: every mode, its answer and the messages it sends', async () => {
    const out: Record<string, unknown> = {}
    const cases: [string, Db][] = [['test', DB], ['close', DB], ['open', DB], ['close', { days: {}, rows: {} }], ['open', { days: {}, rows: {} }]]
    for (const [i, [mode, db]] of cases.entries()) {
      const { d, sent } = deps(db)
      out[`${i}:${mode}${db === DB ? '' : ':empty'}`] = { ...(await handleScanAlert(req({ mode }), d)), sent }
    }
    expect(out).toMatchSnapshot()
  })
})
