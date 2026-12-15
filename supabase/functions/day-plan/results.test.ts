import { describe, expect, it } from 'vitest'
import { CLOSED_STATUSES } from '../_shared/scan/planTypes.ts'
import { planResultRows, recordAndPrune, RESULT_BATCH, RESULT_STATUSES } from './results.ts'
import type { SignalRow } from './run.ts'

const plan = (o: Record<string, unknown>) => ({
  key: 'k1', symbol: 'AAPL', strategy: 'scSwing', side: 'long', entryDay: '2026-12-02', status: 'stopped', quality: 'A',
  order: { type: 'STP', entry: 100.5, limit: null, tif: 'DAY' }, stop: 99, risk: 1.5, fill: null, exit: null, rMax: null, sessionsHeld: 0, ...o,
})
const row = (day: string, plans: unknown[], symbol = 'AAPL'): SignalRow => ({ symbol, trading_day: day, payload: { v: 1, symbol, day, plans } })
const TODAY = '2026-12-15'
const AT = '2026-12-15T21:20:00.000Z'

describe('planResultRows: the plan_results rows of the final day plans (same rules as the migration backfill)', () => {
  it('its final statuses are CLOSED_STATUSES, near included', () => {
    expect([...RESULT_STATUSES].sort()).toEqual([...CLOSED_STATUSES].sort())
  })

  it('maps a closed, filled plan: entry, stop, risk, exit, R, rMax, sessions; risk_usd only for today', () => {
    const p = plan({ fill: { price: 100.5, day: '2026-12-12', time: '10:00' }, exit: { price: 99, day: TODAY, time: '11:00', reason: 'stop', r: -1 }, rMax: 0.4, sessionsHeld: 2 })
    expect(planResultRows([row(TODAY, [p])], TODAY, 50, AT)).toEqual([{
      plan_key: 'k1', result_day: TODAY, entry_day: '2026-12-02', symbol: 'AAPL', strategy: 'scSwing', side: 'long', quality: 'A',
      status: 'stopped', filled: true, entry: 100.5, stop: 99, risk: 1.5, exit_price: 99, exit_reason: 'stop', r_gross: -1,
      r_max: 0.4, sessions_held: 2, risk_usd: 50, plan: p, recorded_at: AT,
    }])
  })

  it('an earlier day (the rows about to be deleted) gets no risk_usd: the setting then is not known', () => {
    const [r] = planResultRows([row('2026-11-14', [plan({})])], TODAY, 50, AT)
    expect(r).toMatchObject({ result_day: '2026-11-14', risk_usd: null })
  })

  it('no or a bad risk_usd is null', () => {
    for (const usd of [null, 0, -5, Number.NaN, Infinity]) expect(planResultRows([row(TODAY, [plan({})])], TODAY, usd, AT)[0].risk_usd).toBeNull()
  })

  it('open plans are left out; near, blocked and expired are kept, unfilled', () => {
    const rows = planResultRows([row(TODAY, [
      plan({ key: 'a', status: 'waiting' }), plan({ key: 'b', status: 'triggered' }),
      plan({ key: 'c', status: 'near', quality: null }), plan({ key: 'd', status: 'blocked' }), plan({ key: 'e', status: 'expired' }),
    ])], TODAY, null, AT)
    expect(rows.map(r => [r.plan_key, r.status, r.filled, r.quality])).toEqual([['c', 'near', false, null], ['d', 'blocked', false, 'A'], ['e', 'expired', false, 'A']])
  })

  it('one row per key, from the first day it was final', () => {
    const rows = planResultRows([
      row('2026-12-12', [plan({ key: 'm', status: 'stopped', exit: { price: 99, reason: 'stop', r: -1 } })]),
      row('2026-12-11', [plan({ key: 'm', status: 'stopped', exit: { price: 99, reason: 'stop', r: -1 } })]),
      row('2026-12-10', [plan({ key: 'm', status: 'triggered' })]),
    ], TODAY, null, AT)
    expect(rows.map(r => [r.plan_key, r.result_day])).toEqual([['m', '2026-12-11']])
  })

  it('malformed entries are skipped, never thrown on; bad numbers become null', () => {
    const rows = planResultRows([
      row(TODAY, [
        'nope', null, plan({ key: '' }), plan({ key: 'x'.repeat(201) }), plan({ key: 's1', side: 'up' }), plan({ key: 's2', symbol: 'msft;drop' }),
        plan({ key: 's3', strategy: 'bad strategy' }), plan({ key: 'ok', risk: 'abc', rMax: '1.2', sessionsHeld: 1.7, quality: 'Z', entryDay: '12/2', stop: null,
          order: null, exit: { price: 'x', reason: 'boom', r: Number.NaN } }),
      ]),
      { symbol: 'X', trading_day: TODAY, payload: { plans: 'nope' } },
      { symbol: 'Y', trading_day: TODAY, payload: null },
    ], TODAY, null, AT)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ plan_key: 'ok', risk: null, r_max: null, sessions_held: 2, quality: null, entry_day: null, stop: null, entry: null,
      exit_price: null, exit_reason: null, r_gross: null })
  })
})

describe('recordAndPrune: day_plan rows are deleted only after the record is written', () => {
  const CUT = '2026-11-15'
  const setup = (o: { load?: () => Promise<SignalRow[]>; insert?: (r: unknown[]) => Promise<void> } = {}) => {
    const calls: string[] = []
    const inserted: unknown[][] = []
    const deps = {
      load: o.load ?? (async () => [row(TODAY, [plan({})]), row('2026-11-13', [plan({ key: 'old', status: 'expired' })])]),
      insert: async (r: unknown[]) => { calls.push(`insert ${r.length}`); inserted.push(r); if (o.insert) await o.insert(r) },
      pruneAlerts: async (c: string) => { calls.push(`alerts<${c}`) },
      prunePlans: async (c: string) => { calls.push(`plans<${c}`) },
      log: (m: string) => { calls.push(`log ${m}`) },
    }
    return { deps, calls, inserted }
  }

  it('writes today and the old rows, then prunes both', async () => {
    const { deps, calls, inserted } = setup()
    expect(await recordAndPrune(deps, TODAY, CUT, 50, AT)).toEqual({ recorded: 2 })
    expect(calls).toEqual(['insert 2', `alerts<${CUT}`, `plans<${CUT}`])
    expect((inserted[0] as { plan_key: string; risk_usd: number | null }[]).map(r => [r.plan_key, r.risk_usd])).toEqual([['old', null], ['k1', 50]])
  })

  it('a failed write keeps day_plan rows (plan_alerts are still pruned) and is logged', async () => {
    const { deps, calls } = setup({ insert: async () => { throw new Error('DB 404: relation plan_results does not exist') } })
    expect(await recordAndPrune(deps, TODAY, CUT, null, AT)).toEqual({ recorded: null })
    expect(calls.filter(c => c.startsWith('plans<'))).toEqual([])
    expect(calls).toContain(`alerts<${CUT}`)
    expect(calls.some(c => c.startsWith('log ') && c.includes('kept'))).toBe(true)
  })

  it('a failed load keeps day_plan rows too', async () => {
    const { deps, calls } = setup({ load: async () => { throw new Error('DB 500') } })
    expect(await recordAndPrune(deps, TODAY, CUT, null, AT)).toEqual({ recorded: null })
    expect(calls.filter(c => c.startsWith('plans<') || c.startsWith('insert'))).toEqual([])
  })

  it('a failure in a later batch keeps them as well; nothing final still prunes', async () => {
    const many = Array.from({ length: RESULT_BATCH + 3 }, (_, i) => plan({ key: `k${i}` }))
    let n = 0
    const { deps, calls } = setup({ load: async () => [row(TODAY, many)], insert: async () => { if (++n === 2) throw new Error('timeout') } })
    expect(await recordAndPrune(deps, TODAY, CUT, null, AT)).toEqual({ recorded: null })
    expect(calls.filter(c => c.startsWith('insert'))).toEqual([`insert ${RESULT_BATCH}`, 'insert 3'])
    expect(calls.filter(c => c.startsWith('plans<'))).toEqual([])
    const empty = setup({ load: async () => [row(TODAY, [plan({ status: 'waiting' })])] })
    expect(await recordAndPrune(empty.deps, TODAY, CUT, null, AT)).toEqual({ recorded: 0 })
    expect(empty.calls).toEqual([`alerts<${CUT}`, `plans<${CUT}`])
  })

  it('prune errors are ignored', async () => {
    const { deps } = setup()
    deps.prunePlans = async () => { throw new Error('x') }
    deps.pruneAlerts = async () => { throw new Error('y') }
    await expect(recordAndPrune(deps, TODAY, CUT, null, AT)).resolves.toEqual({ recorded: 2 })
  })
})
