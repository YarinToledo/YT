import {describe,expect,it} from 'vitest'
import {compute51} from './compute51'
import {demoMetrics,demoInputs} from './ltDemo'
import {LT_CRITERIA_V2 as criteria} from './ltCriteria'
import {screenUniverse,type LtInputsRow} from './ltApi'
import {forwardTest} from './forwardTest'
import {buildLtPlan} from './ltPlan'
import {LESSON_MODEL as model} from './allocation'
import type {Plan} from './planTypes'

describe('private server calculations',()=>{
 const today='2026-12-22'
 it('ranks the same companies with the same inputs as the local screen',()=>{
  const metrics=demoMetrics(today),inputs=demoInputs(today)
  const rows=Object.fromEntries(Object.entries(inputs).map(([symbol,data])=>[symbol,{symbol,data,source:'manual',asOf:today,createdAt:today,id:symbol} satisfies LtInputsRow]))
  expect(compute51({mode:'screen',metrics:Object.values(metrics),inputs,criteria,today})).toEqual(screenUniverse(metrics,criteria,rows,today))
 })
 it('accepts a 1508-company screen, preserving the full ranking universe',()=>{
  const first=Object.values(demoMetrics(today))[0]
  const metrics=Array.from({length:1508},(_,i)=>({...first,s:'S'+i}))
  const request={mode:'screen' as const,criteria,today,inputs:{},metrics}
  expect(compute51(request)).toMatchObject({rows:expect.any(Array)})
  expect((compute51(request) as {rows:unknown[]}).rows).toHaveLength(metrics.length)
  expect(()=>compute51({...request,metrics:Array(3001).fill(first)})).toThrow()
 })
 it('keeps cost and strategy grouping intact',()=>{
  const plans=Array.from({length:100},(_,i)=>({entryDay:today,quality:i%2?'A':'B',strategy:'scr',fill:{},exit:{r:i%3?-1:3},status:i%3?'stopped':'target',targetR:3} as Plan))
  for(const cost of [null,0,0.05])expect(compute51({mode:'forward',plans,cost})).toEqual(forwardTest(plans,cost))
 })
 it('reconstructs holdings and rejects oversized batches',()=>{
  const plan={model,equity:5000,candidates:[],prices:{QQQ:100},holdings:new Map([['QQQ',{symbol:'QQQ',price:100,value:100,quantity:1}]])}
  expect(compute51({mode:'balance',plan:{...plan,holdings:[...plan.holdings]}})).toEqual(buildLtPlan(plan))
  const many=Array.from({length:1508},(_,i)=>({s:'S'+i,status:null,sector:null,cap:null}))
  expect(compute51({mode:'balance',plan:{...plan,candidates:many,holdings:[...plan.holdings]}})).toEqual(buildLtPlan({...plan,candidates:many}))
  expect(()=>compute51({mode:'forward',plans:Array(5001),cost:0})).toThrow()
 })
})
