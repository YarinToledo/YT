import {useEffect,useState} from 'react'
import {accountRead} from './accountRead'
import {isDemo,supabase} from './data'
import type {Input51} from './compute51'
import type {LtScreen} from './ltApi'
import type {buildLtPlan} from './ltPlan'
import type {forwardTest} from './forwardTest'

type Answers={screen:LtScreen;balance:ReturnType<typeof buildLtPlan>;forward:ReturnType<typeof forwardTest>}
export type Request51<M extends keyof Answers>=Extract<Input51,{mode:M}>
export const computeEnabled=import.meta.env.VITE_TTT5==='1'&&!isDemo
export async function calculate51<M extends keyof Answers>(p:Request51<M>):Promise<Answers[M]|null>{
 const db=supabase
 if(!computeEnabled||!db)return null
 try{
  const body=JSON.stringify(p)
  if(new Blob([body]).size>2000000)return null
  const {data,error}=await accountRead(()=>db.functions.invoke('compute51',{body:p}),1800)
  if(error||!data||data.mode!==p.mode||!data.result)return null
  const req:Input51=p
  const r=data.result
  if(req.mode==='screen'&&(!Array.isArray(r.rows)||r.rows.length!==req.metrics.length||r.ctx?.today!==req.today||!r.stats))return null
  if(p.mode==='balance'&&(!Array.isArray(r.proposal?.slots)||!Array.isArray(r.plan?.rows)||!Number.isFinite(r.plan.base)))return null
  if(p.mode==='forward'&&!Array.isArray(r.strategies))return null
  return r
 }catch{return null}
}
// Null selects the existing local engine. Undefined means the current request is still pending.
export function useCompute51<M extends keyof Answers>(input:Request51<M>|null){
 const [reply,set]=useState<{input:Request51<M>;answer:Answers[M]|null}>()
 useEffect(()=>{
  if(!input||!computeEnabled)return
  let active=true
  const timer=setTimeout(()=>{void calculate51<M>(input).then(answer=>{if(active)set({input,answer})})},40)
  return ()=>{active=false;clearTimeout(timer)}
 },[input])
 if(!input||!computeEnabled)return null
 return reply?.input===input?reply.answer:undefined
}
