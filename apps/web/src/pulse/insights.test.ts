import {describe,it,expect} from 'vitest'
import {insights,overlap,periods,type Entry} from './insights'
import type {Trade} from '../lib/types'
const row={id:'a',status:'CLOSED',symbol:'TEST',direction:'LONG',entry_price:15,exit_price:10,quantity:2,fees:1,closed_at:'2026-11-12',opened_at:'2026-11-10'} as Trade
const note={kind:'review',trade:'a',date:'2026-11-13',text:'Example'} as Entry
describe('Decision review',()=>{
 it('separates investment, missing exit and paper practice from trading',()=>{
  const a=insights([row,{...row,investment_horizon:'LONG_TERM'},{...row,exit_price:null}],[{...note,kind:'practice'}])
  expect([a.net,a.pending,a.missing,a.avgWin]).toEqual([-11,1,1,null])
 })
 it('counts one review per trade even with multiple records',()=>expect(insights([row],[note,note]).pending).toBe(0))
 it('excludes retrospective plans',()=>expect(periods([row],[{...note,kind:'plan'}],Date.parse('2026-11-14'))[0].planned).toBe(0))
 it('only counts matched positions and reports a separate indirect value',()=>{
  expect(overlap([{sym:'QQQ',value:200},{sym:'TEST',value:30}],{as_of:'2026-09-30',holdings:[{symbol:'TEST',pct:5}]})).toEqual([{sym:'TEST',direct:30,indirect:10,combined:40}])
 })
})
