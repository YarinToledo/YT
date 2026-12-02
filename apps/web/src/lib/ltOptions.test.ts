import { describe, expect, it } from 'vitest'
import { LT_CRITERIA_V1, LT_CRITERIA_V2, upgradeV1 } from './ltCriteria'
import {
  breakEven, daysBetween, expiryReminder, intrinsicValue, longCallChecks, maxLossLong, optionExitCheck, optionPayoff, optionPotential,
  partialExit, premiumShare, requiredMovePct, stockVsCall, straddle, timeValue,
} from './ltOptions'
import type { LongCallInput } from './ltOptions'
import type { OptionCheck } from './ltTypes'
import { optionBreakEven } from './ltValue'

const O = LT_CRITERIA_V2.options
const TODAY = '2024-06-30'
const byId = (cs: OptionCheck[]) => Object.fromEntries(cs.map(c => [c.id, c]))

describe('long-dated call checks (invest3-merged §5.4, today 2024-06-30)', () => {
  const mu: LongCallInput = { side: 'long', spot: 131.53, strike: 150, premium: 35, expiry: '2026-12-18', futureValue: 446, epsYearAnalysts: 16, underlying: 'pass' }

  it('MU demo: 901 days, strike +14.04%, potential 141.08%, BE 185, max loss $3,500', () => {
    const c = byId(longCallChecks(mu, O, TODAY))
    expect(c.days_to_expiry).toMatchObject({ mode: 'score', st: 'pass', v: { days: 901 } })
    expect(c.strike_not_itm).toMatchObject({ st: 'pass', v: { strikeAbovePct: 14.04 } })
    expect(c.strike_near).toMatchObject({ mode: 'info', st: 'pass' })
    expect(c.potential).toMatchObject({ st: 'pass', v: { potentialPct: 141.08, breakEven: 185 } })
    expect(c.eps_year_analysts.st).toBe('pass')
    expect(c.underlying_pass.st).toBe('pass')
    expect(c.buy_only.st).toBe('pass')
    expect(c.risk_reward).toMatchObject({ mode: 'info', v: { stockToFvPct: 239.09, callToFvPct: 745.71, maxLoss: 3500 } })
    expect(maxLossLong(35)).toBe(3500)
    // FV = 12.74 × 35 = 445.9 gives 141.03%; the sheet's cell holds 446.
    expect(optionPotential(445.9, 150, 35)).toBeCloseTo(141.03, 2)
    expect(optionPotential(446, 150, 35)).toBeCloseTo(141.08, 2)
    // Every check carries its citation.
    for (const x of longCallChecks(mu, O, TODAY)) expect(x.src).toMatch(/@|^A/)
  })

  it('AAPL demo: strike +9.20%, potential 8.16% fails, BE 266, call to FV 60.28%', () => {
    const c = byId(longCallChecks({ side: 'long', spot: 210.62, strike: 230, premium: 36, expiry: '2026-12-18', futureValue: 8.22 * 35, epsYearAnalysts: 16 }, O, TODAY))
    expect(c.days_to_expiry.v.days).toBe(901)
    expect(c.strike_not_itm).toMatchObject({ st: 'pass', v: { strikeAbovePct: 9.2 } })
    expect(c.potential).toMatchObject({ st: 'fail', v: { potentialPct: 8.16, breakEven: 266 } })
    expect(optionPotential(287.7, 230, 36)).toBeCloseTo(8.1579, 4)
    expect(c.risk_reward.v.callToFvPct).toBe(60.28)
    expect(c.risk_reward.v.maxLoss).toBe(3600)
    // No screen status given: unknown, never a pass.
    expect(c.underlying_pass.st).toBe('unknown')
  })

  it('AAPL intro: strike −0.78% is in the money; required move 20.48%, BE 255', () => {
    const c = byId(longCallChecks({ side: 'long', spot: 211.66, strike: 210, premium: 45, expiry: null }, O, TODAY))
    expect(c.strike_not_itm).toMatchObject({ st: 'fail', v: { strikeAbovePct: -0.78 } })
    expect(c.potential.v).toMatchObject({ breakEven: 255, requiredMovePct: 20.48 })
    expect(requiredMovePct(breakEven('call', 210, 45)!, 211.66)).toBeCloseTo(20.48, 2)
    expect([c.days_to_expiry.st, c.potential.st, c.eps_year_analysts.st]).toEqual(['unknown', 'unknown', 'unknown'])
  })

  it('OPRA (V1 test, kept): BE 16, required move 47.06%; ltValue.optionBreakEven wraps it', () => {
    expect(breakEven('call', 12.5, 3.5)).toBe(16)
    expect(requiredMovePct(16, 10.88)).toBeCloseTo(47.06, 2)
    expect(optionBreakEven(12.5, 3.5, 10.88)).toEqual({ breakEven: 16, movePct: requiredMovePct(16, 10.88) })
    expect(optionBreakEven(12.5, -1, 10.88)).toBeNull()
  })

  it('GCT own (201 days) and USO catalyst (5 days) fail days_to_expiry', () => {
    expect(byId(longCallChecks({ side: 'long', spot: 30, strike: 30, premium: 3, expiry: '2025-01-17' }, O, TODAY)).days_to_expiry).toMatchObject({ st: 'fail', v: { days: 201 } })
    expect(byId(longCallChecks({ side: 'long', spot: 75, strike: 80, premium: 1, expiry: '2024-07-05' }, O, TODAY)).days_to_expiry).toMatchObject({ st: 'fail', v: { days: 5 } })
    expect(daysBetween(TODAY, '2026-12-18')).toBe(901)
    expect(daysBetween(TODAY, '2026-02-30')).toBeNull()
  })

  it('a long put: strike, potential and future-value checks are call-only, so na, never pass', () => {
    const c = byId(longCallChecks({ ...mu, kind: 'put', spot: 100, strike: 110, premium: 15 }, O, TODAY))
    for (const id of ['strike_not_itm', 'strike_near', 'potential', 'eps_year_analysts', 'risk_reward'] as const) expect(c[id].st).toBe('na')
    expect(c.strike_not_itm.v.note).toBe('call_only')
    expect(c.potential.v).toMatchObject({ potentialPct: null, breakEven: 95 })
    expect(c.days_to_expiry.st).toBe('pass')
  })

  it('a written option, the farthest expiry and the checklist', () => {
    const c = byId(longCallChecks({ ...mu, side: 'short', underlying: null, checklistDone: true, farthestExpiry: '2026-12-18' }, O, TODAY))
    expect(c.buy_only.st).toBe('fail')
    expect(c.underlying_pass.st).toBe('pass')
    expect(c.farthest_expiry).toMatchObject({ mode: 'info', st: 'pass' })
    expect(byId(longCallChecks({ ...mu, isFarthest: false }, O, TODAY)).farthest_expiry.st).toBe('fail')
    expect(byId(longCallChecks(mu, O, TODAY)).farthest_expiry.st).toBe('unknown')
  })

  it('a stored version-1 row has the checks off', () => {
    expect(longCallChecks(mu, upgradeV1(LT_CRITERIA_V1).options, TODAY)).toEqual([])
  })

  it('sizing: one MU contract at 35 is 3.5% of $100,000 and 23.33% of a 15% sleeve', () => {
    const s = premiumShare(3500, 100_000, 15)!
    expect(s.pctOfPortfolio).toBeCloseTo(3.5, 9)
    expect(s.sleeve).toBe(15_000)
    expect(s.pctOfSleeve).toBeCloseTo(23.33, 2)
    const c = byId(longCallChecks({ ...mu, portfolioValue: 100_000, optionsPct: 15 }, O, TODAY)).premium_share
    expect(c).toMatchObject({ mode: 'info', st: 'pass', v: { pctOfPortfolio: 3.5, pctOfSleeve: 23.33 } })
    // SHOULD once all open premiums exceed the sleeve's share of the portfolio.
    const over = byId(longCallChecks({ ...mu, portfolioValue: 100_000, optionsPct: 20, openPremiums: 17_000 }, O, TODAY)).premium_share
    expect(over).toMatchObject({ mode: 'score', st: 'fail', v: { openPctOfPortfolio: 20.5 } })
    expect(byId(longCallChecks(mu, O, TODAY)).premium_share.st).toBe('unknown')
  })
})

describe('payoff at expiry (L5 §8)', () => {
  const pay = (kind: 'call' | 'put', side: 'long' | 'short', K: number, prem: number, S: number) => optionPayoff({ kind, side, strike: K, premium: prem }, S)!
  it.each([
    ['call', 'long', 210, 8, 220, 2, 200],
    ['call', 'long', 220, 4, 230, 6, 600],
    ['call', 'long', 220, 4, 210, -4, -400],
    ['call', 'long', 220, 4, 222, -2, -200],
    ['put', 'long', 220, 12, 200, 8, 800],
    ['put', 'long', 220, 12, 225, -12, -1200],
    ['call', 'short', 220, 4, 230, -6, -600],
    ['call', 'short', 230, 1, 240, -9, -900],
    ['call', 'short', 230, 1, 220, 1, 100],
    ['put', 'short', 230, 20, 200, -10, -1000],
    ['put', 'short', 230, 20, 260, 20, 2000],
    ['call', 'short', 50, 2, 100, -48, -4800],
    ['put', 'short', 20, 2, 0, -18, -1800],
  ] as const)('%s %s K %d prem %d at %d → %d / $%d', (kind, side, K, prem, S, per, total) => {
    const p = pay(kind, side, K, prem, S)
    expect(p.perShare).toBeCloseTo(per, 9)
    expect(p.total).toBeCloseTo(total, 9)
  })

  it('break-evens of the slides', () => {
    expect(breakEven('call', 50, 2)).toBe(52)
    expect(breakEven('put', 20, 2)).toBe(18)
    expect(breakEven('put', 80, 2)).toBe(78)
    expect(breakEven('put', 220, 29)).toBe(191)
    expect(breakEven('call', 0, 2)).toBeNull()
    expect(optionPayoff({ kind: 'call', side: 'long', strike: 220, premium: 4, contracts: 3 }, 230)!.total).toBe(1800)
  })

  it('intrinsic and time value', () => {
    expect(intrinsicValue('call', 80, 86)).toBe(6)
    expect(intrinsicValue('call', 25, 22)).toBe(0)
    expect(intrinsicValue('call', 45, 50)).toBe(5)
    expect(timeValue('call', 8, 45, 50)).toBe(3)
    expect(timeValue('call', 5, 70, 60)).toBe(5)
    expect(intrinsicValue('put', 80, 70)).toBe(10)
  })

  it('straddle K 25, call 2 + put 2: BE 21 / 29, max loss 4 (the formula, not the slide drawing)', () => {
    expect(straddle(25, 2, 2)).toEqual({ low: 21, high: 29, maxLoss: 4 })
    const legs = (S: number) => pay('call', 'long', 25, 2, S).perShare + pay('put', 'long', 25, 2, S).perShare
    expect([legs(21), legs(29), legs(25)]).toEqual([0, 0, -4])
    expect(straddle(25, -1, 2)).toBeNull()
  })

  it('stockVsCall', () => {
    const s = stockVsCall(446, 131.53, 150, 35)!
    expect(s.stockToFvPct).toBeCloseTo(239.09, 2)
    expect(s.callToFvPct).toBeCloseTo(745.71, 2)
    expect(stockVsCall(100, 131.53, 150, 35)!.callToFvPct).toBe(-100)
  })
})

describe('management checks (§5.3)', () => {
  const X = O.exit
  it('GCT 8.10 → 6.35 is −21.60%: no alert', () => {
    expect(optionExitCheck({ entry: 8.10, current: 6.35 }, X)).toMatchObject({ id: 'loss_alert', mode: 'info', st: 'pass', code: 'no_alert', v: { pnlPct: -21.6 } })
  })
  it('8.10 → 4.05 is −50%: the question, then the lesson\'s answer', () => {
    expect(optionExitCheck({ entry: 8.10, current: 4.05 }, X)).toMatchObject({ st: 'fail', code: 'ask_fundamental_change', v: { pnlPct: -50 } })
    expect(optionExitCheck({ entry: 8.10, current: 4.05, fundamentalChange: false }, X).code).toBe('hold_per_lesson')
    expect(optionExitCheck({ entry: 8.10, current: 4.05, fundamentalChange: true }, X).code).toBe('lesson_sell_condition_met')
    expect(optionExitCheck({ entry: null, current: 4.05 }, X)).toMatchObject({ st: 'unknown' })
    expect(optionExitCheck({ entry: 8.10, current: 4.05 }, { ...X, sellOnlyOnFundamentalChange: false }).code).toBe('lesson_sell_condition_met')
  })
  it('AMZN Sep 20 \'24 K 130 call on 2024-08-25 at 180: 26 days, in the money, exercise capital $13,000', () => {
    const r = expiryReminder({ strike: 130, expiry: '2024-09-20', spot: 180 }, X, '2024-08-25')
    expect(r).toMatchObject({ id: 'expiry_soon', st: 'fail', v: { days: 26, itm: true, exerciseCapital: 13_000 } })
    expect(expiryReminder({ strike: 200, expiry: '2024-09-20', spot: 180 }, X, '2024-08-25').st).toBe('pass')
    expect(expiryReminder({ strike: 130, expiry: '2024-12-20', spot: 180 }, X, '2024-08-25').st).toBe('pass')
    expect(expiryReminder({ strike: 130, expiry: '2024-09-20', spot: null }, X, '2024-08-25').st).toBe('unknown')
    expect(expiryReminder({ strike: 130, expiry: '2024-09-20', spot: 180 }, { ...X, expiryReminderDays: null }, '2024-08-25').st).toBe('na')
  })
  it('partial: one of two contracts', () => {
    expect(partialExit(2)).toMatchObject({ id: 'partial', st: 'na', v: { partialPossible: true } })
    expect(partialExit(1).v.partialPossible).toBe(false)
  })
})
