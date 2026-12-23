import {describe,it,expect} from 'vitest'
import {observe,cohort} from './scanObserver'
import type {StrategyHit} from './strategyScan'
import type {Bar} from './indicators'
import {etInstant} from './marketClock'

const h:StrategyHit={strategy:'scSwing',pass:true,price:100,name:null,symbol:'AAA',date:'2026-12-18',levels:{entry:101,stop:99,target:107,rr:3},checks:[],refs:{}}
const signal=etInstant(h.date,'16:10'),end=etInstant('2026-12-21','16:01')
const bar:Bar={date:'2026-12-21',open:100,high:108,low:100,close:105,volume:10}
const seed=observe([], [h],new Map(),'IBKR',signal)
const track=(patch:Partial<Bar>={})=>observe(seed,[],new Map([['AAA',[{...bar,...patch}]]]),'IBKR',end)[0]
describe('scanner observation journal',()=>{
 it('records one immutable first signal even after changing target',()=>{
  const log=observe(seed,[{...h,price:999,levels:null}],new Map(),'IBKR',signal+10)
  expect(log).toEqual(seed);expect(log[0].levels?.target).toBe(107)
 })
 it('rejects unpublished, incomplete, late and malformed signals',()=>{
  for(const t of [signal-900000,etInstant('2026-12-21','09:30')]) expect(observe([], [h],new Map(),'IBKR',t)).toEqual([])
  expect(observe([],[{...h,pass:false},{...h,date:'2026-02-30'}],new Map(),'IBKR',signal)).toEqual([])
  expect(observe([],[h],new Map(),'IBKR',signal,signal+1)).toEqual([])
  expect(observe([],[h],new Map(),'IBKR',end,signal)).toEqual([])
 })
 it('skips incomplete bars and weekends',()=>{
  expect(seed[0].first).toBe('2026-12-21')
  expect(observe(seed,[],new Map([['AAA',[bar]]]),'IBKR',end,end-600000)[0].one).toBeUndefined()
 })
 it('isolates data providers',()=>expect(observe(seed,[],new Map([['AAA',[bar]]]),'FMP',end)[0].one).toBeUndefined())
 it('does not infer entry ordering, fill prices or signals from missing daily bars',()=>{
  expect(track({low:98}).outcome).toBe('uncertain')
  expect(track({open:103}).outcome).toBe('gap')
  expect(track({high:100,close:100}).outcome).toBe('no-entry')
  expect(track({high:103,low:97,close:99,open:101}).outcome).toBe('stop')
  expect(track({low:111}).outcome).toBe('missing')
  expect(track({high:103,close:102}).outcome).toBe('open')
  expect(track().outcome).toBe('target')
 })
 it('separates retrospective signals and the lack of levels',()=>{
  const rows=observe([], [{...h,strategy:'gap'},{...h,strategy:'dayAfter',levels:null}],new Map(),'IBKR',signal)
  const log=observe(rows,[],new Map([['AAA',[bar]]]),'IBKR',end)
  expect(log.map(r=>r.outcome)).toEqual(['review','no-levels'])
  expect(cohort(log,'one').count).toBe(1)
  expect(cohort(log,'five').mean).toBeNull()
 })
 it('uses the fifth session over Christmas and does not replace an earlier result',()=>{
  const done=observe([track()],[],new Map([['AAA',[{...bar,close:101},{...bar,date:'2026-12-28',low:94,close:95}]]]),'IBKR',etInstant('2026-12-28','16:05'))
  expect(done[0].one).toBeCloseTo(5);expect(done[0].five).toBeCloseTo(-5)
 })
 it('accepts the early close, rejects matching bars twice and recovers missing data',()=>{
  expect(observe([],[{...h,date:'2026-12-24'}],new Map(),'IBKR',etInstant('2026-12-24','13:01'))[0].first).toBe('2026-12-28')
  const rows=observe(seed,[],new Map([['AAA',[bar,bar]]]),'IBKR',end)
  expect(rows[0].outcome).toBe('missing')
  expect(observe(rows,[],new Map([['AAA',[bar]]]),'IBKR',end)[0].one).toBeCloseTo(5)
 })
})
