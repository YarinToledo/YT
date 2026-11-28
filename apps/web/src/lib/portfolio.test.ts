import { describe, expect, it } from 'vitest'
import { portfolioSnapshot } from './portfolio'
import type { Trade } from './types'
const now = Date.parse('2026-11-28T12:00:00Z')
const trade = (patch: Partial<Trade> = {}): Trade => ({ id: 'a', symbol:'A', company:null, direction:'LONG', status:'OPEN', entry_price:100, quantity:2, stop_loss:90, take_profit:130, exit_price:null, fees:2, opened_at:'2026-11-01', closed_at:null, setup:null, notes:null, created_at:'2026-11-01', ...patch })
const quote = (symbol: string, price: number, at = now) => ({symbol,price,at,change:null,changePct:null})
describe('portfolio accounting', () => {
  it('reconciles cash, equity and gains without charging open fees twice', () => {
    const s=portfolioSnapshot([trade()],1000,{A:quote('A',110)},now)
    expect(s.cash).toBe(798); expect(s.unrealized).toBe(18);expect(s.equity).toBe(1018)
  })
  it('uses a common cost basis for every holding if one quote is missing',()=>{
    const s=portfolioSnapshot([trade({investment_horizon:'LONG_TERM'}),trade({id:'b',symbol:'B',quantity:1,investment_horizon:'SHORT_TERM'})],1000,{A:quote('A',200)},now)
    expect(s.basis).toBe('cost');expect(s.invested).toBe(300);expect(s.buckets[0].share).toBeCloseTo(2/3);expect(s.equity).toBeNull();expect(s.unrealized).toBeNull()
  })
  it('does not silently allocate old holdings to the target or count planned trades',()=>{
    const s=portfolioSnapshot([trade(),trade({status:'PLANNED',quantity:200})],1000,{},now)
    expect(s.rows).toHaveLength(1);expect(s.buckets[0].amount).toBe(0);expect(s.buckets[2].share).toBe(1)
  })
  it('rejects stale, future, zero and undated quotes',()=>{
    for(const q of [quote('A',110,now-16*60000),quote('A',110,now+1),quote('A',0),{...quote('A',110),at:undefined}]) expect(portfolioSnapshot([trade()],1000,{A:q},now).rows[0].price).toBeNull()
  })
  it('includes realized net results and excludes closed holdings from allocation',()=>{
    const s=portfolioSnapshot([trade({status:'CLOSED',exit_price:120,fees:3})],1000,{},now)
    expect(s.realized).toBe(37);expect(s.cash).toBe(1037);expect(s.equity).toBe(1037);expect(s.rows).toHaveLength(0)
  })
  it('withholds total value and cash when open shorts exist',()=>{
    const s=portfolioSnapshot([trade({direction:'SHORT'})],1000,{},now)
    expect(s.hasShorts).toBe(true);expect(s.cash).toBeNull();expect(s.equity).toBeNull()
  })
  it('uses market weights for all holdings only with complete recent quotes',()=>{
    const s=portfolioSnapshot([trade({investment_horizon:'LONG_TERM'}),trade({id:'b',symbol:'B',investment_horizon:'SHORT_TERM'})],1000,{A:quote('A',150),B:quote('B',50)},now)
    expect(s.basis).toBe('value');expect(s.buckets[0].share).toBe(.75);expect(s.buckets[1].share).toBe(.25)
  })
})
