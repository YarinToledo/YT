import { describe, expect, it } from 'vitest'
import {
  applyDailyLimit, costR, DEFAULT_PLAN_SETTINGS, netR, parsePlanSettings, planQuality, planShares, planTargetR, positionWarnings,
  markSideConflicts, rewardRiskCheck, SIDE_CONFLICT_KEYS, takenKey, withQuality,
} from './planRisk'
import { trackPlan } from './planTrack'
import { makePlan, type PlanCheck } from './planTypes'

const chk = (level: PlanCheck['level'], pass: boolean | null): PlanCheck => ({ key: 'k', pass, level, value: '', cite: 'x@00:00', assumption: false })
const plan = (status: 'waiting' | 'triggered' | 'forming' = 'waiting') => makePlan({
  symbol: 'ABC', strategy: 'gap', side: 'long', entryDay: '2026-12-02', status, order: { type: 'STP', entry: 13.51, limit: null, tif: 'DAY' },
  stop: 12.99, target: 14.55, targetR: 2, risk: 0.52, armedAt: '09:35', exitBy: '15:55',
})

describe('shares and costs', () => {
  it('shares round down', () => {
    expect(planShares(13.51, 12.99, 10)).toBe(19)        // 10 / 0.52 = 19.23
    expect(planShares(13.51, 12.99, 100)).toBe(192)      // 192.3
    expect(planShares(10, 9, 10)).toBe(10)                // exact division stays whole
    expect(planShares(13.51, 12.99, 10, true)).toBe(19.23)
    expect(planShares(10, 10, 10)).toBe(0)
    expect(planShares(10, 9, 0)).toBe(0)
  })
  it('costR is 0.20 at $100 and 0.65 at $10', () => {
    expect(costR(100)).toBeCloseTo(0.2)
    expect(costR(10)).toBeCloseTo(0.65)
    expect(costR(0)).toBeNull()
    expect(netR(2, costR(10))).toBeCloseTo(1.35)
  })
})

describe('parsePlanSettings', () => {
  it('defaults: the plan minimum is 1.5R and the lesson targets', () => {
    const s = parsePlanSettings(undefined)
    expect(s).toEqual(DEFAULT_PLAN_SETTINGS)
    expect(s.minRR).toBe(1.5)
    expect(s.targets).toMatchObject({ scSwing: 3, dayAfter: 1.7, boll1: 3, boll2: 'mid', gap: 2, scm: 2, scr: 4, reversal: 2, ipoSwing: 2 })
  })
  it('targets clamp to at least 1.5R, k to at least 2, option-2 offsets to 1–3%', () => {
    const s = parsePlanSettings({ targets: { gap: 1, scr: 25, boll2: 0.5, dayAfter: 'x' }, bollK: 1.5, boll2Pct: { index: 0, stock: 0.09 }, stpLmtPct: 1, minRR: 1 })
    expect(s.targets.gap).toBe(1.5)
    expect(s.targets.scr).toBe(10)
    expect(s.targets.boll2).toBe(1.5)
    expect(s.targets.dayAfter).toBe(1.7)
    expect(s.bollK).toBe(2)
    expect(s.boll2Pct).toEqual({ index: 0.01, stock: 0.03 })
    expect(s.stpLmtPct).toBe(0.05)
    expect(s.minRR).toBe(1.5)
  })
  it('a higher plan minimum lifts the targets below it', () => {
    const s = parsePlanSettings({ minRR: 2, dayAfterStop: 'twoThirds', commission: 1, statusAlerts: true })
    expect(s.targets.dayAfter).toBe(2)
    expect(s.targets.scr).toBe(4)
    expect(s.dayAfterStop).toBe('twoThirds')
    expect(s.commissionUsd).toBe(1)
    expect(s.statusAlerts).toBe(true)
    expect(parsePlanSettings([1, 2])).toEqual(DEFAULT_PLAN_SETTINGS)
  })
  it('SC Swing stop limit defaults to 25% and clamps to 5–50%', () => {
    expect(parsePlanSettings(undefined).scSwingMaxStopPct).toBe(0.25)
    expect(parsePlanSettings({ scSwingMaxStopPct: 0.4 }).scSwingMaxStopPct).toBe(0.4)
    expect(parsePlanSettings({ scSwingMaxStopPct: 0.9 }).scSwingMaxStopPct).toBe(0.5)
    expect(parsePlanSettings({ scSwingMaxStopPct: 0 }).scSwingMaxStopPct).toBe(0.05)
    expect(parsePlanSettings({ scSwingMaxStopPct: 'x' }).scSwingMaxStopPct).toBe(0.25)
  })
})

describe('quality', () => {
  it('required checks decide the plan; one failure is a near miss; preferred checks decide A or B', () => {
    expect(planQuality([chk('required', true), chk('preferred', true), chk('manual', false)]).quality).toBe('A')
    expect(planQuality([chk('required', true), chk('preferred', false)]).quality).toBe('B')
    expect(planQuality([chk('required', null), chk('preferred', true)])).toMatchObject({ verdict: 'ok', quality: 'B' })
    expect(planQuality([chk('required', false), chk('required', true)]).verdict).toBe('near')
    expect(planQuality([chk('required', false), chk('required', false)]).verdict).toBe('fail')
    expect(withQuality({ ...plan(), checks: [chk('required', false)] })!.status).toBe('near')
    expect(withQuality({ ...plan(), checks: [chk('required', false), chk('required', false)] })).toBeNull()
    expect(withQuality({ ...plan(), checks: [chk('required', true)] })!.quality).toBe('A')
  })
  it('target against the plan minimum', () => {
    expect(planTargetR(plan())).toBe(2)
    expect(rewardRiskCheck(1.7, 1.5).pass).toBe(true)
    expect(rewardRiskCheck(1.4, 1.5).pass).toBe(false)
    expect(rewardRiskCheck(null, 1.5).pass).toBeNull()
  })
})

describe('side conflicts', () => {
  const short = (status: 'waiting' | 'triggered' | 'forming' | 'stopped' = 'triggered') => ({ ...plan('waiting'), key: 'short', side: 'short' as const, status })
  it('notes both plans while a long and a short are open on the same stock (CBIO 2026-12-03), statuses unchanged', () => {
    const out = markSideConflicts([plan('waiting'), short('triggered'), { ...plan('waiting'), symbol: 'XYZ' }])
    expect(out.map(p => p.status)).toEqual(['waiting', 'triggered', 'waiting'])
    expect(out[0].notes).toContainEqual({ key: SIDE_CONFLICT_KEYS.long })
    expect(out[1].notes).toContainEqual({ key: SIDE_CONFLICT_KEYS.short })
    expect(out[2].notes).toEqual([])
    expect(markSideConflicts(out)).toEqual(out)
  })
  it('clears the note once the other side is closed', () => {
    const marked = markSideConflicts([plan('waiting'), short('triggered')])
    const later = markSideConflicts([marked[0], { ...marked[1], status: 'stopped' as const }])
    expect(later[0].notes).toEqual([])
  })
})

describe('daily limit', () => {
  it('the third setup is blocked once two trades were opened today', () => {
    const ps = [plan('triggered'), plan('waiting'), plan('forming')]
    expect(applyDailyLimit(ps, 1)).toBe(ps)
    const out = applyDailyLimit(ps, 2)
    expect(out.map(p => p.status)).toEqual(['triggered', 'blocked', 'blocked'])
    expect(out[1].notes[0]).toEqual({ key: 'Daily limit: {n} trades opened today (the lesson allows {max})', vars: { n: 2, max: 2 } })
  })
  it('a blocked plan resumes from its snapshot when tracked again', () => {
    const [b] = applyDailyLimit([plan('waiting')], 3)
    const t = trackPlan(b, [{ time: '09:35', min: 575, open: 13.4, high: 13.6, low: 13.4, close: 13.5, volume: 1 }], { day: '2026-12-02' })
    expect(t.status).toBe('triggered')
  })
  it('a plan the rule fills after the limit was reached stays blocked, with the rule’s fill kept (risk-full@15:38-15:50)', () => {
    const bar = (time: string, open: number, high: number, low: number, close: number) => ({ time, min: +time.slice(0, 2) * 60 + +time.slice(3), open, high, low, close, volume: 1000 })
    const g = makePlan({ symbol: 'G', strategy: 'gap', side: 'long', entryDay: '2026-12-01', order: { type: 'STP', entry: 20, limit: null, tif: 'DAY' }, stop: 19, target: 22, risk: 1, armedAt: '09:35', exitBy: '15:55' })
    const bars = [bar('09:35', 19.5, 19.9, 19.4, 19.8), bar('09:40', 19.8, 20.3, 19.7, 20.2)]
    const o = { day: '2026-12-01' }
    const [before] = applyDailyLimit([trackPlan(g, bars.slice(0, 1), { day: o.day })], 2, undefined, o)
    expect(before.status).toBe('blocked')
    // the next run tracks the blocked plan's snapshot: the 09:40 bar fills the rule's order, and the limit still holds
    const [after] = applyDailyLimit([trackPlan(before, bars, { day: o.day })], 2, undefined, o)
    expect(after.status).toBe('blocked')
    expect(after.fill).toEqual({ price: 20, day: '2026-12-01', time: '09:40' })
    expect(after.track!.status).toBe('triggered')
    expect(after.notes.map(n => n.key)).toContain('Daily limit: {n} trades opened today (the lesson allows {max})')
    // without a day the plan's entry day is the session
    expect(applyDailyLimit([trackPlan(g, bars, { day: o.day })], 2)[0].status).toBe('blocked')
    // the journal's own trade on that symbol and side is one of the two counted: left as it is (A)
    expect(applyDailyLimit([trackPlan(g, bars, { day: o.day })], 2, undefined, { ...o, taken: [takenKey('g', 'long')] })[0].status).toBe('triggered')
    expect(applyDailyLimit([trackPlan(g, bars, { day: o.day })], 2, undefined, { ...o, taken: ['G:short'] })[0].status).toBe('blocked')
    // a journal trade matches one filled plan: a re-arm or another rule on the same stock and side is still blocked
    const other = { ...trackPlan(g, bars, { day: o.day }), key: 'other', strategy: 'scr' as const }
    const rearm = { ...g, key: 'rearm' }
    const outs = applyDailyLimit([trackPlan(g, bars, { day: o.day }), other, rearm], 2, undefined, { ...o, taken: ['G:long'] })
    expect(outs.map(p => p.status)).toEqual(['triggered', 'blocked', 'blocked'])
    // a plan the rule filled after the limit that already hit its stop stays blocked: it was not a trade taken
    const stopped = { ...trackPlan(g, bars, { day: o.day }), status: 'stopped' as const }
    expect(applyDailyLimit([stopped], 2, undefined, o)[0].status).toBe('blocked')
    expect(applyDailyLimit([stopped], 2, undefined, { ...o, taken: ['G:long'] })[0].status).toBe('stopped')
    // a multi-day plan the rule filled on an earlier session is a held position, not a new trade
    const held = { ...trackPlan(g, bars, { day: o.day }), strategy: 'scSwing' as const, exitBy: null }
    expect(applyDailyLimit([held], 2, undefined, { day: '2026-12-02' })[0].status).toBe('triggered')
  })
})

describe('position warnings', () => {
  it('above 6× equity intraday, above 1× for multi-day plans', () => {
    expect(positionWarnings(5000, 1000, 'day')).toEqual([])
    expect(positionWarnings(7000, 1000, 'day')[0].vars).toEqual({ x: 7, max: 6 })
    expect(positionWarnings(1500, 1000, 'multi')).toHaveLength(1)
    expect(positionWarnings(1500, 0, 'multi')).toEqual([])
  })
})
