import { describe, expect, it } from 'vitest'
import { etInstant } from '../_shared/scan/marketClock.ts'
import type { Plan } from '../_shared/scan/planTypes.ts'
import {
  blockForLoss, closedPnl, LOSS_NOTE_KEY, lossAlertRows, lossBlocked, lossKey, lossMessages, lossPaths, lossState, type ClosedTradeRow, type LossState,
} from './loss.ts'

const DAY = '2026-12-02'
const closedAt = (time: string, day = DAY) => new Date(etInstant(day, time)).toISOString()
const trade = (pnl: number, over: Partial<ClosedTradeRow> = {}): ClosedTradeRow => ({
  direction: 'LONG', status: 'CLOSED', entry_price: 100, exit_price: 100 + pnl / 10, quantity: 10, fees: 0, closed_at: closedAt('11:00'), investment_horizon: null, ...over,
})
// equity 4000 → daily limit 4000 × 0.25 × 3% = 30 (before today's P&L)
const SETTINGS = { starting_capital: 4000, daily_loss_limit_pct: 3 }

describe('closedPnl', () => {
  it('is the app’s tradePnl: direction, quantity and fees; null without a usable exit', () => {
    expect(closedPnl(trade(-20))).toBeCloseTo(-20)
    expect(closedPnl(trade(0, { direction: 'SHORT', entry_price: 50, exit_price: 48, quantity: 5, fees: 1 }))).toBeCloseTo(9)
    expect(closedPnl(trade(0, { exit_price: null }))).toBeNull()
    expect(closedPnl(trade(0, { exit_price: 0 }))).toBeNull()
    expect(closedPnl(trade(0, { status: 'OPEN' }))).toBeNull()
    expect(closedPnl(trade(0, { entry_price: '100', exit_price: '99', quantity: '10', fees: '0.5' }))).toBeCloseTo(-10.5)
  })
})

describe('lossState', () => {
  it('measures today’s trading loss against the limit sized from equity at the start of the day', () => {
    // earlier gain 40 (not today) → equity before today 4040; today −24 → limit (4016 + 24) × 0.25 × 3% = 30.3
    const s = lossState({ settings: SETTINGS, trades: [trade(40, { closed_at: closedAt('11:00', '2026-12-01') }), trade(-24)], flows: [] }, DAY)!
    expect(s.limit).toBeCloseTo(30.3)
    expect(s.loss).toBeCloseTo(24)
    expect(s.level).toBe(0.75)
    expect(s.locked).toBe(false)
  })

  it('reaches 100% and locks; deposits count in equity', () => {
    const s = lossState({ settings: SETTINGS, trades: [trade(-31)], flows: [] }, DAY)!
    expect(s.level).toBe(1)
    expect(s.locked).toBe(true)
    // a 400 deposit raises the limit to 33: 31 is under 100%
    expect(lossState({ settings: SETTINGS, trades: [trade(-31)], flows: [{ amount: 400 }] }, DAY)!.locked).toBe(false)
  })

  it('leaves out long-term holdings, trades closed on another day and trades without an exit price', () => {
    const s = lossState({
      settings: SETTINGS,
      trades: [trade(-50, { investment_horizon: 'LONG_TERM' }), trade(-50, { closed_at: closedAt('15:00', '2026-12-01') }), trade(0, { exit_price: null }), trade(-10)],
      flows: [],
    }, DAY)!
    expect(s.loss).toBeCloseTo(10)
    expect(s.level).toBeNull()
  })

  it('is null when the settings cannot size a limit', () => {
    expect(lossState({ settings: {}, trades: [], flows: [] }, DAY)).toBeNull()
    expect(lossState({ settings: { starting_capital: 0, daily_loss_limit_pct: 3 }, trades: [], flows: [] }, DAY)).toBeNull()
    expect(lossState({ settings: { starting_capital: 4000, daily_loss_limit_pct: 0 }, trades: [], flows: [] }, DAY)).toBeNull()
  })
})

describe('alerts', () => {
  const at = (loss: number): LossState => lossState({ settings: SETTINGS, trades: [trade(-loss)], flows: [] }, DAY)!

  it('records every level reached, so a jump past 100% does not send 75% later', () => {
    expect(lossAlertRows(at(10))).toEqual([])
    expect(lossAlertRows(at(23)).map(r => r.event)).toEqual(['75'])
    expect(lossAlertRows(at(40))).toEqual([{ plan_key: lossKey(DAY), event: '75', trading_day: DAY }, { plan_key: lossKey(DAY), event: '100', trading_day: DAY }])
    expect(lossAlertRows(null)).toEqual([])
  })

  it('sends one message for the highest new level, none when nothing is new', () => {
    const s = at(40)
    const both = lossMessages(s, lossAlertRows(s))
    expect(both).toHaveLength(1)
    expect(both[0]).toContain('הגעת למגבלת ההפסד היומי')
    expect(both[0]).toContain('$40.00 מתוך $30.00')
    const warn = lossMessages(at(24), lossAlertRows(at(24)))
    expect(warn[0]).toContain('80%')
    expect(warn[0]).toContain('נשארו $6.00')
    expect(lossMessages(s, [])).toEqual([])
    expect(lossMessages(s, [{ plan_key: lossKey('2026-12-01'), event: '100' }])).toEqual([])
  })
})

describe('blockForLoss', () => {
  const plan = (status: Plan['status']) => ({ key: `k:${status}`, status, notes: [], track: null, stop: 1, target: 2, risk: 1, fill: null, triggeredAt: null,
    exit: null, rMax: null, rNow: null, partial: null, sessionsHeld: 0 }) as unknown as Plan
  const locked = lossState({ settings: SETTINGS, trades: [trade(-40)], flows: [] }, DAY)

  it('blocks unfilled orders only, keeps their unblocked state in track, and adds the note once', () => {
    const out = blockForLoss([plan('waiting'), plan('forming'), plan('triggered'), plan('target')], locked)
    expect(out.map(p => p.status)).toEqual(['blocked', 'blocked', 'triggered', 'target'])
    expect(out[0].track?.status).toBe('waiting')
    expect(out[0].notes).toEqual([{ key: LOSS_NOTE_KEY, vars: { loss: '$40.00', limit: '$30.00' } }])
    expect(lossBlocked(out[0])).toBe(true)
    expect(blockForLoss(out, locked)[0].notes).toHaveLength(1)
  })

  it('changes nothing under the limit', () => {
    const p = [plan('waiting')]
    expect(blockForLoss(p, lossState({ settings: SETTINGS, trades: [trade(-25)], flows: [] }, DAY))).toEqual(p)
    expect(blockForLoss(p, null)).toEqual(p)
  })

  it('a plan the 2-trade limit blocked is not loss-only', () => {
    const p = { ...plan('blocked'), notes: [{ key: LOSS_NOTE_KEY }, { key: 'Daily limit: {n} trades opened today (the lesson allows {max})' }] } as Plan
    expect(lossBlocked(p)).toBe(false)
  })
})

describe('lossPaths', () => {
  it('reads only the single user’s rows, closed trades, with fixed limits', () => {
    const p = lossPaths('u-1')
    expect(p.settings).toContain('user_id=eq.u-1')
    expect(p.trades).toContain('status=eq.CLOSED')
    expect(p.trades).toContain('user_id=eq.u-1')
    expect(p.flows).toContain('user_id=eq.u-1')
  })
})
