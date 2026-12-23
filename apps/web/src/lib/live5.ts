import {supabase} from './data'
import type {Closing5} from './backend5'
import type {RiskUsage} from './calc'
export const five=import.meta.env.VITE_TTT5==='1'
export type Brief5={source:'IBKR'|'FMP';summary:{day:string;target:string;short:number;complete:number;invalid:number;signals:number;late:number;review:number;strategies?:{id:string;count:number;targets:number;stops:number}[];candidates:{symbol:string;strategy:string}[]}}
export type Cached5={total:number;date:string;user:string;at:number}
const key='ttt5.last'
export function previous5(user:string){
 try{
  if(!user||!five)return null
  const r=JSON.parse(sessionStorage.getItem(key)||'null') as Cached5|null
  if(!r||r.user!==user||!Number.isFinite(r.total)||r.total<=0||!/^\d\d\.\d\d\.\d{4}$/.test(r.date)||!Number.isFinite(r.at)||r.at>Date.now()||Date.now()-r.at>86400000)return null
  return r
 }catch{return null}
}
export function remember5(user:string,c?:Closing5|null){
 try{
  if(!user||!five||!c)sessionStorage.removeItem(key)
  else sessionStorage.setItem(key,JSON.stringify({user,total:c.total,date:c.date,at:Date.now()}))
 }catch{/* Optional display hint. The store still waits for verified account data. */}
}
export function compareUsage(local:RiskUsage,remote?:RiskUsage){
 if(!remote)return false
 return (Object.keys(local) as (keyof RiskUsage)[]).every(k=>{
  const a=local[k],b=remote[k]
  return typeof a==='number'?typeof b==='number'&&Math.abs(a-b)<1e-6:b===a
 })
}
export function follow5(user:string,notify:()=>void,state:(s:boolean)=>void){
 const db=supabase
 if(!user||!five||!db)return ()=>{}
 let active=true
 const connect=(ok:boolean)=>{if(active){state(ok);if(ok)notify()}}
 if(import.meta.env.VITE_TTT5_LOCAL==='1'&&location.hostname==='127.0.0.1'){
  const stream=new EventSource('/changes5')
  stream.onopen=()=>connect(true)
  stream.onmessage=notify
  stream.onerror=()=>connect(false)
  return ()=>{active=false;stream.close()}
 }
 const channel=db.channel('account-v5-'+user)
 channel.on('postgres_changes',{schema:'public',event:'*',table:'account_changes_v5',filter:'user_id=eq.'+user},notify)
   .on('postgres_changes',{schema:'public',event:'UPDATE',table:'market_change51'},notify)
   .subscribe(status=>connect(status==='SUBSCRIBED'))
 return ()=>{active=false;void db.removeChannel(channel)}
}
