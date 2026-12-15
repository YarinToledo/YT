import { describe, expect, it } from 'vitest'
import { handleIngest, KINDS, RETENTION, UPSERT, type IngestDeps, type SignalWrite } from './run.ts'

const SECRET = 's'.repeat(24)
const NOW = new Date('2026-12-15T15:00:00.000Z')
let parsed = 0
const req = (body: unknown, secret: string | null = SECRET, method = 'POST') =>
  ({ method, secretHeader: secret, body: async () => { parsed++; if (body instanceof Error) throw body; return body } })

function deps(over: Partial<IngestDeps> = {}) {
  const writes: { upsert: boolean; rows: SignalWrite[] }[] = []
  const prunes: { kinds: string[]; before: string }[] = []
  const d: IngestDeps = {
    secret: SECRET, now: () => NOW,
    write: async (rows, upsert) => { writes.push({ upsert, rows }); return null },
    prune: async (kinds, before) => { prunes.push({ kinds, before }) },
    ...over,
  }
  return { d, writes, prunes }
}
const row = (over: Record<string, unknown> = {}) => ({ kind: 'heartbeat', trading_day: '2026-12-15', symbol: null, payload: { ok: true }, ...over })

describe('ingest handler', () => {
  it('refuses a wrong method first, then a missing or short secret, then a wrong one; nothing is read or written', async () => {
    parsed = 0
    const { d, writes, prunes } = deps()
    expect((await handleIngest(req({ rows: [row()] }, SECRET, 'GET'), d)).status).toBe(405)
    // qa: the method is checked before the secret (a GET with a wrong secret is 405, not 401).
    expect((await handleIngest(req({ rows: [row()] }, 'x'.repeat(24), 'GET'), d)).status).toBe(405)
    expect((await handleIngest(req({ rows: [row()] }), { ...d, secret: undefined })).status).toBe(500)
    expect((await handleIngest(req({ rows: [row()] }), { ...d, secret: 'short' })).status).toBe(500)
    expect((await handleIngest(req({ rows: [row()] }, 'x'.repeat(24)), d)).status).toBe(401)
    expect((await handleIngest(req({ rows: [row()] }, null), d)).status).toBe(401)
    expect(parsed).toBe(0)
    expect(writes).toEqual([])
    expect(prunes).toEqual([])
  })
  it('expects 1–200 rows', async () => {
    const { d, writes } = deps()
    for (const body of [null, {}, { rows: [] }, { rows: 'x' }, { rows: Array.from({ length: 201 }, () => row()) }, new Error('bad json')]) {
      expect(await handleIngest(req(body), d)).toEqual({ status: 400, body: { error: 'Expected 1-200 rows' } })
    }
    expect((await handleIngest(req({ rows: Array.from({ length: 200 }, () => row()) }), d)).status).toBe(200)
    expect(writes).toHaveLength(1)
  })
  it('refuses the whole batch on one bad row, before any write', async () => {
    const { d, writes } = deps()
    const bad: [Record<string, unknown>, string][] = [
      [{ kind: 'day_plan' }, 'Invalid row'], // day_plan is written by day-plan only
      [{ kind: 'nope' }, 'Invalid row'],
      [{ trading_day: '2026-12-1' }, 'Invalid row'],
      [{ symbol: 'TOO-LONG-SYMBOL' }, 'Invalid symbol'],
      [{ symbol: 'A$B' }, 'Invalid symbol'],
      [{ payload: { x: 'y'.repeat(50_000) } }, 'Payload too large'],
    ]
    for (const [over, error] of bad) expect(await handleIngest(req({ rows: [row(), row(over)] }), d)).toEqual({ status: 400, body: { error } })
    expect(writes).toEqual([])
  })
  it('a failed write is a 502 with the DB text, and stops before the next write and the prune', async () => {
    const { d, writes, prunes } = deps({ write: async (rows, upsert) => { writes.push({ upsert, rows }); return 'DB 409: conflict' } })
    expect(await handleIngest(req({ rows: [row({ kind: 'orb', symbol: 'AAA' }), row()] }), d)).toEqual({ status: 502, body: { error: 'DB 409: conflict' } })
    expect(writes.map(w => w.upsert)).toEqual([true])
    expect(prunes).toEqual([])
  })
  it('a failed prune does not fail the call', async () => {
    const { d } = deps({ prune: async () => { throw new Error('DB 500') } })
    expect(await handleIngest(req({ rows: [row()] }), d)).toEqual({ status: 200, body: { ok: true, inserted: 1 } })
  })
  it('kinds, upserts and retention are as before', () => {
    expect([...KINDS].sort()).toEqual(['daily_scan', 'heartbeat', 'hot_snapshot', 'opening_bars', 'orb', 'session_bars'])
    expect([...UPSERT].sort()).toEqual(['daily_scan', 'opening_bars', 'orb', 'session_bars'])
    expect(RETENTION).toEqual([[['hot_snapshot', 'heartbeat'], 3], [['session_bars'], 5], [['daily_scan', 'opening_bars', 'orb'], 10]])
    // day_plan is pruned only by day-plan, after its plans are recorded in plan_results
    expect(RETENTION.flatMap(([k]) => k)).not.toContain('day_plan')
  })
  it('snapshot: a mixed batch, its writes (upsert first) and the prunes', async () => {
    const { d, writes, prunes } = deps()
    const res = await handleIngest(req({ rows: [
      row(), row({ kind: 'orb', symbol: 'aapl', payload: { level: 1 } }), row({ kind: 'hot_snapshot', payload: undefined }),
      row({ kind: 'daily_scan', symbol: 'brk.b', trading_day: '2026-12-14', payload: { bars: [] } }), row({ kind: 'session_bars', symbol: 'MSFT' }),
    ] }), d)
    expect({ res, writes, prunes }).toMatchSnapshot()
  })
})
