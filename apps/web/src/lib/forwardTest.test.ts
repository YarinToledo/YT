import { describe, expect, it } from 'vitest'
import { actualBreakeven, breakevenWinRate, forwardTest, latestPlans, type FtGroup } from './forwardTest'
import { wilson } from './wilson'
import { PLAN_STRATEGY_IDS, type Plan, type PlanStatus, type PlanStrategy, type ExitReason } from './planTypes'

let seq = 0
/** A plan with only the fields the summary reads; the rest are filler. */
function plan(o: { strategy?: PlanStrategy; status: PlanStatus; r?: number | null; reason?: ExitReason; fill?: boolean; quality?: 'A' | 'B' | null; targetR?: number | null; key?: string; day?: string }): Plan {
  const day = o.day ?? '2026-12-01'
  const filled = o.fill ?? ['triggered', 'stopped', 'target', 'eod'].includes(o.status)
  const closed = ['stopped', 'target', 'eod'].includes(o.status)
  return {
    key: o.key ?? `${day}:${o.strategy ?? 'scr'}:SYM${++seq}:long:0`, symbol: 'SYM', strategy: o.strategy ?? 'scr', side: 'long', seq: 0,
    entryDay: day, lastEntryDay: day, status: o.status, quality: o.quality === undefined ? 'A' : o.quality,
    order: { type: 'STP', entry: 10, limit: null, tif: 'DAY' }, stop: 9, target: 12, targetR: o.targetR === undefined ? 2 : o.targetR, targetKind: 'R',
    partial: null, risk: 1, armedAt: null, entryUntil: null, exitBy: '15:55', holdSessions: null, sessionsHeld: 0, sessionN: null, refs: {}, checks: [],
    fill: filled ? { price: 10, day, time: '10:00' } : null, triggeredAt: filled ? '10:00' : null,
    exit: closed ? { price: 11, day, time: '15:00', reason: o.reason ?? (o.status === 'target' ? 'target' : o.status === 'stopped' ? 'stop' : 'eod'), r: o.r === undefined ? 0 : (o.r as number) } : null,
    rNow: null, rMax: null, notes: [], track: null,
  }
}
const group = (s: ReturnType<typeof forwardTest>, id: PlanStrategy) => s.strategies.find(x => x.strategy === id)!

describe('latestPlans', () => {
  it('keeps one plan per key: the one from the latest row (a multi-day plan is saved again each day)', () => {
    const a1 = plan({ key: 'k', status: 'triggered' })
    const a2 = plan({ key: 'k', status: 'target', r: 2 })
    const b = plan({ status: 'stopped', r: -1 })
    const out = latestPlans([{ day: '2026-12-02', plans: [a2] }, { day: '2026-12-01', plans: [a1, b] }])
    expect(out.map(p => [p.key, p.status])).toEqual([['k', 'target'], [b.key, 'stopped']])
  })
  it('rows without plans are skipped', () => {
    expect(latestPlans([{ day: '2026-12-01', plans: [] }])).toEqual([])
  })
})

describe('breakevenWinRate', () => {
  it('the win rate at which expectancy is zero: (1 + cost) ÷ (target + 1)', () => {
    expect(breakevenWinRate(2, 0.2)).toBeCloseTo(0.4, 10)
    expect(breakevenWinRate(2, 0)).toBeCloseTo(1 / 3, 10)
    expect(breakevenWinRate(null, 0.2)).toBeNull()
    expect(breakevenWinRate(2, null)).toBeNull()
    expect(breakevenWinRate(0, 0.2)).toBeNull()
  })
})

describe('forwardTest', () => {
  it('counts closed trades; not triggered, open and closed-without-R apart; waiting plans not at all', () => {
    const s = forwardTest([
      plan({ status: 'target', r: 2 }), plan({ status: 'stopped', r: -1 }), plan({ status: 'eod', r: 0.5 }),
      plan({ status: 'expired' }), plan({ status: 'blocked' }), plan({ status: 'near', quality: null }),
      plan({ status: 'triggered' }),
      plan({ status: 'eod', r: Number.NaN }),
      plan({ status: 'waiting' }), plan({ status: 'forming' }),
    ], 0.2)
    const g = group(s, 'scr')
    expect([g.n, g.notTriggered, g.open, g.noR]).toEqual([3, 3, 1, 1])
  })

  it('a win is net R above 0 (after costs); gross is kept too', () => {
    const s = forwardTest([plan({ status: 'target', r: 2 }), plan({ status: 'eod', r: 0.1 }), plan({ status: 'stopped', r: -1 })], 0.2)
    const g = group(s, 'scr')
    // 0.1R gross is −0.1R net: a loss
    expect([g.wins, g.n]).toEqual([1, 3])
    expect(g.winRate).toBeCloseTo(1 / 3, 10)
    expect(g.grossAvg).toBeCloseTo((2 + 0.1 - 1) / 3, 10)
    expect(g.netAvg).toBeCloseTo((2 + 0.1 - 1) / 3 - 0.2, 10)
    expect(g.netTotal).toBeCloseTo(2 + 0.1 - 1 - 0.6, 10)
    expect(g.range).toEqual(wilson(1 / 3, 3))
    expect(g.small).toBe(true)
  })

  it('without a cost (no risk unit) the net numbers and the win rate are not checked (null), the gross stays', () => {
    const g = group(forwardTest([plan({ status: 'target', r: 2 })], null), 'scr')
    expect([g.n, g.wins, g.winRate, g.range, g.netAvg, g.netTotal, g.breakeven]).toEqual([1, null, null, null, null, null, null])
    expect(g.grossAvg).toBe(2)
  })

  it('breakeven only when all the trades share one target; else not checked', () => {
    expect(group(forwardTest([plan({ status: 'target', r: 2 }), plan({ status: 'stopped', r: -1 })], 0.2), 'scr').breakeven).toBeCloseTo(0.4, 10)
    expect(group(forwardTest([plan({ status: 'target', r: 2 }), plan({ status: 'stopped', r: -1, targetR: 1.5 })], 0.2), 'scr').breakeven).toBeNull()
    expect(group(forwardTest([plan({ status: 'eod', r: 0.3, targetR: null })], 0.2), 'scr').breakeven).toBeNull()
  })

  it('splits by quality A and B inside each strategy', () => {
    const g = group(forwardTest([plan({ status: 'target', r: 2, quality: 'A' }), plan({ status: 'stopped', r: -1, quality: 'B' }), plan({ status: 'stopped', r: -1, quality: 'B' })], 0.2), 'scr')
    expect([g.byQuality.A.n, g.byQuality.A.wins, g.byQuality.B.n, g.byQuality.B.wins]).toEqual([1, 1, 2, 0])
  })

  it('every strategy is listed; the most trades first, then the strategy order; none = an empty group', () => {
    const s = forwardTest([
      plan({ strategy: 'gap', status: 'target', r: 2 }),
      plan({ strategy: 'scr', status: 'stopped', r: -1 }), plan({ strategy: 'scr', status: 'stopped', r: -1 }),
    ], 0.2)
    expect(s.strategies.map(x => x.strategy).sort()).toEqual([...PLAN_STRATEGY_IDS].sort())
    expect(s.strategies.slice(0, 2).map(x => x.strategy)).toEqual(['scr', 'gap'])
    const empty = s.strategies[2]
    expect([empty.n, empty.winRate, empty.grossAvg, empty.netTotal, empty.range]).toEqual([0, null, null, 0, null])
    const rest = s.strategies.slice(2).map(x => x.strategy)
    expect(rest).toEqual(PLAN_STRATEGY_IDS.filter(id => id !== 'scr' && id !== 'gap'))
  })

  it('small sample below 20 trades', () => {
    const many = Array.from({ length: 20 }, () => plan({ status: 'target', r: 2 }))
    expect(group(forwardTest(many, 0.2), 'scr').small).toBe(false)
    expect(group(forwardTest(many.slice(1), 0.2), 'scr').small).toBe(true)
  })

  it('the span of days read (first and last entry day of the plans)', () => {
    const s = forwardTest([plan({ status: 'target', r: 2, day: '2026-11-20' }), plan({ status: 'expired', day: '2026-12-10' })], 0.2)
    expect(s.days).toEqual({ first: '2026-11-20', last: '2026-12-10' })
    expect(forwardTest([], 0.2).days).toBeNull()
  })

  it('snapshot: a fixed sample, every number', () => {
    const s = forwardTest([
      plan({ strategy: 'gap', status: 'target', r: 2, quality: 'A' }),
      plan({ strategy: 'gap', status: 'stopped', r: -1, quality: 'A' }),
      plan({ strategy: 'gap', status: 'eod', r: 0.6, quality: 'B' }),
      plan({ strategy: 'gap', status: 'stopped', r: -1.1, quality: 'B' }),
      plan({ strategy: 'gap', status: 'expired' }),
      plan({ strategy: 'gap', status: 'triggered' }),
    ], 0.2)
    const g = group(s, 'gap')
    const round = (x: number | null) => (x == null ? null : Math.round(x * 1e4) / 1e4)
    const pick = (x: FtGroup) => ({ n: x.n, wins: x.wins, winRate: round(x.winRate), lo: round(x.range?.lo ?? null), hi: round(x.range?.hi ?? null),
      grossAvg: round(x.grossAvg), netAvg: round(x.netAvg), netTotal: round(x.netTotal), breakeven: round(x.breakeven), small: x.small })
    expect({ all: pick(g), A: pick(g.byQuality.A), B: pick(g.byQuality.B), notTriggered: g.notTriggered, open: g.open, noR: g.noR }).toEqual({
      all: { n: 4, wins: 2, winRate: 0.5, lo: 0.15, hi: 0.85, grossAvg: 0.125, netAvg: -0.075, netTotal: -0.3, breakeven: 0.4, small: true },
      A: { n: 2, wins: 1, winRate: 0.5, lo: 0.0945, hi: 0.9055, grossAvg: 0.5, netAvg: 0.3, netTotal: 0.6, breakeven: 0.4, small: true },
      B: { n: 2, wins: 1, winRate: 0.5, lo: 0.0945, hi: 0.9055, grossAvg: -0.25, netAvg: -0.45, netTotal: -0.9, breakeven: 0.4, small: true },
      notTriggered: 1, open: 1, noR: 0,
    })
  })
})

describe('qa notes on #101', () => {
  it('(a) break-even from the actual averages, on net R: L̄n ÷ (W̄n + L̄n), the cost is already inside net R', () => {
    // net wins 1.3 and 0.3 → W̄n 0.8; net losses −1.2 and −0.7 → L̄n 0.95
    expect(actualBreakeven([1.3, 0.3, -1.2, -0.7])).toBeCloseTo(0.95 / 1.75, 10)
    expect(actualBreakeven([1.3, 0.3])).toBeNull()       // no loss
    expect(actualBreakeven([-1.2, -0.7])).toBeNull()     // no win
    expect(actualBreakeven(null)).toBeNull()             // no cost → no net R
  })
  it('(a) the actual break-even splits trades like the win rate: a small gross win that is a net loss is a loss', () => {
    // c 0.2: nets 0.6, −1.2, −0.1 → W̄n 0.6, L̄n 0.65 (gross-based would count 0.1 as a win)
    const g = group(forwardTest([plan({ status: 'eod', r: 0.8 }), plan({ status: 'stopped', r: -1 }), plan({ status: 'eod', r: 0.1 })], 0.2), 'scr')
    expect(g.wins).toBe(1)
    expect(g.breakeven).toBeCloseTo(0.4, 10)                           // target 2R
    expect(g.breakevenActual).toBeCloseTo(0.65 / 1.25, 10)
    expect(group(forwardTest([plan({ status: 'eod', r: 0.8 }), plan({ status: 'stopped', r: -1 })], null), 'scr').breakevenActual).toBeNull()
  })
  it('(b) a plan without quality is in neither A nor B but in its own group', () => {
    const g = group(forwardTest([plan({ status: 'target', r: 2, quality: null }), plan({ status: 'stopped', r: -1, quality: 'A' })], 0.2), 'scr')
    expect([g.n, g.byQuality.A.n, g.byQuality.B.n, g.byQuality.none.n]).toEqual([2, 1, 0, 1])
  })
  it('(c) targets are rounded to 0.01 before they are compared', () => {
    const g = group(forwardTest([plan({ status: 'target', r: 2, targetR: 2.0000001 }), plan({ status: 'stopped', r: -1, targetR: 1.9999999 })], 0.2), 'scr')
    expect(g.breakeven).toBeCloseTo(0.4, 10)
  })
  it('(d) net R exactly 0 is not a win', () => {
    const g = group(forwardTest([plan({ status: 'eod', r: 0.25 })], 0.25), 'scr')
    expect([g.n, g.wins, g.netTotal]).toEqual([1, 0, 0])
  })
  it('(d) a partial exit is counted once: exit.r already blends it', () => {
    const p = { ...plan({ status: 'target', r: 1.75 }), partial: { fraction: 0.75, r: 2, price: 12, done: true, time: '11:00' } }
    const g = group(forwardTest([p], 0.2), 'scr')
    expect([g.n, g.grossAvg]).toEqual([1, 1.75])
  })
  it('(d) two rows of the same day with the same key: the closed copy wins, in either order', () => {
    const open = plan({ key: 'k', status: 'triggered' })
    const closed = plan({ key: 'k', status: 'target', r: 2 })
    for (const order of [[open, closed], [closed, open]]) {
      const out = latestPlans([{ day: '2026-12-01', plans: [order[0]] }, { day: '2026-12-01', plans: [order[1]] }])
      expect(out.map(p => [p.key, p.status])).toEqual([['k', 'target']])
    }
  })
})

describe('qa notes on #104', () => {
  it('(1) same day: a closed status beats an open one when neither filled (expired over waiting), in either order', () => {
    const waiting = plan({ key: 'k', status: 'waiting' })
    const expired = plan({ key: 'k', status: 'expired' })
    for (const order of [[waiting, expired], [expired, waiting]]) {
      const out = latestPlans([{ day: '2026-12-01', plans: [order[0]] }, { day: '2026-12-01', plans: [order[1]] }])
      expect(out.map(p => p.status)).toEqual(['expired'])
    }
  })
  it('(1) across days: a more advanced snapshot is not lost to a later, less advanced one; a tie goes to the later day', () => {
    const closed = plan({ key: 'k', status: 'target', r: 2 })
    const open = plan({ key: 'k', status: 'triggered' })
    expect(latestPlans([{ day: '2026-12-01', plans: [closed] }, { day: '2026-12-02', plans: [open] }]).map(p => p.status)).toEqual(['target'])
    const expired = plan({ key: 'j', status: 'expired' })
    const waiting = plan({ key: 'j', status: 'waiting' })
    expect(latestPlans([{ day: '2026-12-01', plans: [expired] }, { day: '2026-12-02', plans: [waiting] }]).map(p => p.status)).toEqual(['expired'])
    const early = { ...plan({ key: 'm', status: 'triggered' }), rNow: 0.1 }
    const late = { ...plan({ key: 'm', status: 'triggered' }), rNow: 0.7 }
    expect(latestPlans([{ day: '2026-12-02', plans: [late] }, { day: '2026-12-01', plans: [early] }]).map(p => p.rNow)).toEqual([0.7])
  })
  it('(2) actualBreakeven: a net R of exactly 0 is a loss of size 0, like the win rate', () => {
    // wins [0.5] → W̄n 0.5; losses [0, 1] → L̄n 0.5
    expect(actualBreakeven([0.5, 0, -1])).toBeCloseTo(0.5, 10)
    // a 0 alone on the loss side: L̄n 0 → break-even 0
    expect(actualBreakeven([0.5, 0])).toBe(0)
  })
})

describe('an exit R too large to trust (Bollinger option 2 with a stop a cent from the fill, 18.12)', () => {
  it('above MAX_TRUSTED_R it stays out of n, the win rate, the averages and the total, and is counted as not checked', async () => {
    const { MAX_TRUSTED_R } = await import('./forwardTest')
    expect(MAX_TRUSTED_R).toBe(20)
    const plans = [plan({ strategy: 'boll2', status: 'target', r: 385 }), plan({ strategy: 'boll2', status: 'target', r: 1.5 }), plan({ strategy: 'boll2', status: 'stopped', r: -1 })]
    const g = group(forwardTest(plans, 0), 'boll2')
    expect(g.n).toBe(2)
    expect(g.grossAvg).toBeCloseTo(0.25, 10)
    expect(g.netTotal).toBeCloseTo(0.5, 10)
    expect(g.winRate).toBeCloseTo(0.5, 10)
    expect(g.untrusted).toBe(1)
    expect(g.noR).toBe(0)
    expect(g.byQuality.A.n).toBe(2)
  })
  it('exactly MAX_TRUSTED_R still counts, and a large loss is held to the same bound', () => {
    const g = group(forwardTest([plan({ strategy: 'boll2', status: 'target', r: 20 }), plan({ strategy: 'boll2', status: 'stopped', r: -20.5 })], 0), 'boll2')
    expect(g.n).toBe(1)
    expect(g.untrusted).toBe(1)
  })
  it('a trade with no R and an outlier together: each counted apart, and the B and no-quality groups skip the outlier (qa on #132)', () => {
    const g = group(forwardTest([
      plan({ strategy: 'boll2', status: 'eod', r: Number.NaN, quality: 'A' }),
      plan({ strategy: 'boll2', status: 'target', r: 128.33, quality: 'B' }),
      plan({ strategy: 'boll2', status: 'stopped', r: -1, quality: 'B' }),
      plan({ strategy: 'boll2', status: 'target', r: 2, quality: null }),
      plan({ strategy: 'boll2', status: 'target', r: -35, quality: null }),
    ], 0), 'boll2')
    expect(g.noR).toBe(1)
    expect(g.untrusted).toBe(2)
    expect(g.n).toBe(2)
    expect(g.netTotal).toBeCloseTo(1, 10)
    expect(g.byQuality.A.n).toBe(0)
    expect(g.byQuality.B).toMatchObject({ n: 1, grossAvg: -1 })
    expect(g.byQuality.none).toMatchObject({ n: 1, grossAvg: 2 })
  })
})
