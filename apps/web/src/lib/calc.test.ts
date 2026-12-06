import { describe, expect, it } from 'vitest'
import { equityCurve, planPosition, riskUsage, tradePnl, tradeStats, rMultiple, startOfWeek } from './calc'
import { DEFAULT_SETTINGS, type Trade } from './types'

const base: Trade = {
  id: 'x', symbol: 'NVDA', company: null, direction: 'LONG', status: 'CLOSED',
  entry_price: 100, stop_loss: 98, take_profit: 106, quantity: 7.5, exit_price: 106,
  fees: 0, opened_at: '2026-11-10T14:00:00Z', closed_at: '2026-11-10T18:00:00Z',
  setup: null, notes: null, created_at: '2026-11-10T13:00:00Z',
}
const t = (o: Partial<Trade>): Trade => ({ ...base, ...o })

describe('planPosition', () => {
  const p = { direction: 'LONG' as const, entry: 100, stop: 98, target: 106, equity: 1000, riskPct: 1.5, fractional: true }

  it('matches the prototype example (7.5 shares, $15 risk, 1:3)', () => {
    const r = planPosition(p)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.quantity).toBe(7.5)
    expect(r.riskAmount).toBeCloseTo(15)
    expect(r.rr).toBeCloseTo(3)
  })

  it('sizes from a fixed dollar risk (examples from the risk-management video)', () => {
    const base = { equity: 0, riskPct: 0, fractional: false }
    const a = planPosition({ ...base, direction: 'LONG', entry: 20, stop: 19, target: 22, riskDollars: 30 })
    expect(a.ok && a.quantity).toBe(30)
    const b = planPosition({ ...base, direction: 'LONG', entry: 65, stop: 64.5, target: 66, riskDollars: 100 })
    expect(b.ok && b.quantity).toBe(200)
    const c = planPosition({ ...base, direction: 'SHORT', entry: 60, stop: 62, target: 56, riskDollars: 100 })
    expect(c.ok && c.quantity).toBe(50)
    expect(c.ok && c.rr).toBeCloseTo(2)
    expect(planPosition({ ...base, direction: 'LONG', entry: 20, stop: 19, target: 22, riskDollars: 0 }).ok).toBe(false)
  })

  it('rounds down to whole shares so risk never exceeds budget', () => {
    const r = planPosition({ ...p, fractional: false })
    expect(r.ok && r.quantity).toBe(7)
    expect(r.ok && r.riskAmount).toBeLessThanOrEqual(15)
  })

  it('rejects stops on the wrong side', () => {
    expect(planPosition({ ...p, stop: 101 }).ok).toBe(false)
    expect(planPosition({ ...p, direction: 'SHORT' }).ok).toBe(false)
  })

  it('sizes shorts', () => {
    const r = planPosition({ ...p, direction: 'SHORT', stop: 103, target: 91 })
    expect(r.ok && r.quantity).toBe(5)
    expect(r.ok && r.rr).toBeCloseTo(3)
  })

  it('reports when the budget cannot buy one whole share', () => {
    const r = planPosition({ ...p, stop: 50, fractional: false })
    expect(r.ok).toBe(false)
  })
})

describe('tradePnl / rMultiple', () => {
  it('long win', () => expect(tradePnl(base)).toBeCloseTo(45))
  it('short loss with fees', () =>
    expect(tradePnl(t({ direction: 'SHORT', stop_loss: 102, take_profit: 94, exit_price: 102, quantity: 5, fees: 1 }))).toBeCloseTo(-11))
  it('open trade has no realized pnl', () => expect(tradePnl(t({ status: 'OPEN', exit_price: null }))).toBe(0))
  it('R multiple', () => expect(rMultiple(base)).toBeCloseTo(3))
})

describe('tradeStats', () => {
  it('computes win rate and profit factor', () => {
    const s = tradeStats([base, t({ exit_price: 98 }), t({ status: 'OPEN', exit_price: null })])
    expect(s.closed).toBe(2)
    expect(s.winRate).toBe(0.5)
    expect(s.profitFactor).toBeCloseTo(45 / 15)
    expect(s.net).toBeCloseTo(30)
  })
  it('handles no trades', () => {
    const s = tradeStats([])
    expect(s.winRate).toBeNull()
    expect(s.profitFactor).toBeNull()
  })
})

describe('equityCurve', () => {
  it('steps up on the close date', () => {
    const pts = equityCurve(DEFAULT_SETTINGS, [base], 3, new Date(2026, 10, 11, 12))
    expect(pts.map(p => p.equity)).toEqual([1000, 1045, 1045])
  })
})

describe('riskUsage', () => {
  const now = new Date(2026, 10, 12, 15) // Thursday
  it('measures risk and loss limits on short-term capital: 25% of the account', () => {
    const acct = { ...DEFAULT_SETTINGS, starting_capital: 3810, risk_per_trade_pct: 1.5, daily_loss_limit_pct: 3, weekly_loss_limit_pct: 6 }
    const u = riskUsage(acct, [], now)
    expect(u.equity).toBeCloseTo(3810)
    expect(u.tradingCapital).toBeCloseTo(952.5)
    expect(u.riskPerTrade).toBeCloseTo(14.2875)
    expect(u.dailyLimit).toBeCloseTo(28.575)
    expect(u.weeklyLimit).toBeCloseTo(57.15)
  })
  it('does not count a long-term holding sold at a loss toward the daily or weekly lock', () => {
    const ltLoss = t({ exit_price: 90, quantity: 8, investment_horizon: 'LONG_TERM', closed_at: new Date(2026, 10, 12, 10).toISOString() }) // -80
    const u = riskUsage(DEFAULT_SETTINGS, [ltLoss], now)
    expect(u.dailyLoss).toBe(0)
    expect(u.weeklyLoss).toBe(0)
    expect(u.dailyLocked).toBe(false)
    expect(u.weeklyLocked).toBe(false)
    const tradeLoss = t({ exit_price: 96, quantity: 8, closed_at: new Date(2026, 10, 12, 11).toISOString() }) // -32
    expect(riskUsage(DEFAULT_SETTINGS, [ltLoss, tradeLoss], now).dailyLoss).toBeCloseTo(32)
  })
  it('locks the day at 3% of short-term capital, not of the whole account', () => {
    const acct = { ...DEFAULT_SETTINGS, starting_capital: 3810 + 29, daily_loss_limit_pct: 3, weekly_loss_limit_pct: 6 }
    const small = t({ exit_price: 97.5, quantity: 8, closed_at: new Date(2026, 10, 12, 10).toISOString() }) // -20
    const big = t({ exit_price: 96.375, quantity: 8, closed_at: new Date(2026, 10, 12, 10).toISOString() }) // -29
    expect(riskUsage({ ...acct, starting_capital: 3830 }, [small], now).dailyLocked).toBe(false)
    expect(riskUsage(acct, [big], now).dailyLocked).toBe(true)
  })
  it('blocks opening when equity is zero or negative instead of failing open (the limits would be ≤ 0)', () => {
    // An old loss of $1,020 on $1,000: equity -$20, so every limit is negative and no loss could ever reach it.
    const wipe = t({ exit_price: 49, quantity: 20, closed_at: new Date(2026, 10, 2, 10).toISOString() })
    const u = riskUsage(DEFAULT_SETTINGS, [wipe], now)
    expect(u.equity).toBeCloseTo(-20)
    expect(u.dailyLocked).toBe(false)
    expect(u.noCapital).toBe(true)
    expect(riskUsage(DEFAULT_SETTINGS, [], now).noCapital).toBe(false)
  })
  it('locks after daily loss limit', () => {
    const loss = t({ exit_price: 96, quantity: 8, closed_at: new Date(2026, 10, 12, 10).toISOString() }) // -32
    const u = riskUsage(DEFAULT_SETTINGS, [loss], now)
    expect(u.dailyLoss).toBeCloseTo(32)
    expect(u.dailyLocked).toBe(true)
  })
  it('leaves long-term holdings out of open risk, as out of the position count', () => {
    const lt = t({ status: 'OPEN', exit_price: null, investment_horizon: 'LONG_TERM' })
    const u = riskUsage(DEFAULT_SETTINGS, [t({ status: 'OPEN', exit_price: null }), lt], now)
    expect(u.openCount).toBe(1)
    expect(u.openRisk).toBeCloseTo(15)
  })
  it('counts open positions', () => {
    const u = riskUsage(DEFAULT_SETTINGS, [t({ status: 'OPEN', exit_price: null }), t({ status: 'OPEN', exit_price: null })], now)
    expect(u.positionsFull).toBe(true)
    expect(u.openRisk).toBeCloseTo(30)
  })
  it('long-term holdings take no open-position slot; one without a stop adds no risk', () => {
    const lt = t({ status: 'OPEN', exit_price: null, investment_horizon: 'LONG_TERM', stop_loss: null })
    const u = riskUsage(DEFAULT_SETTINGS, [t({ status: 'OPEN', exit_price: null }), lt, lt], now)
    expect(u.openCount).toBe(1)
    expect(u.positionsFull).toBe(false)
    expect(u.openRisk).toBeCloseTo(15)
  })
  it('a holding without a stop has no R', () => {
    expect(rMultiple(t({ investment_horizon: 'LONG_TERM', stop_loss: null }))).toBeNull()
  })
  it('week starts Monday', () => {
    expect(startOfWeek(new Date(2026, 10, 15)).getDate()).toBe(9) // Sunday Nov 15 -> Monday Nov 9
  })
})
