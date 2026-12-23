import type {Signal} from './engine.ts'
import {sessionInfo,calendarKnown,etInstant,addSessions,isSessionDay} from '../_shared/scan/marketClock.ts'
export type Candle=[string,number,number,number,number,number]
type Fees={quantity:number;bps:number;perSide:number}
export const example:Fees={quantity:100,bps:5,perSide:1}
export function full(day:string){return calendarKnown(day)&&isSessionDay(day)&&sessionInfo(day).closeEt==='16:00'}
export function valid(b:Candle){
 const [,o,h,l,c,v]=b
 return [o,h,l,c,v].every(Number.isFinite)&&l>0&&l<=Math.min(o,c)&&h>=Math.max(o,c)&&v>=0
}
export function paper(s:Signal,bars:Candle[],now:number,fees=example){
 const skip=(state:string)=>({state,r:null})
 const day=s.first,levels=s.levels
 if(s.late||s.outcome==='review')return skip('review')
 if(!levels)return skip('no-levels')
 const {entry,stop,target}=levels
 if(![entry,stop,target].every(Number.isFinite)||!(0<stop&&stop<entry&&entry<target))return skip('invalid')
 if(!calendarKnown(s.date)||!isSessionDay(s.date)||!full(day)||addSessions(s.date,1)!==day)return skip('calendar')
 const start=etInstant(day,'09:30')
 if(!Number.isFinite(s.observed)||s.observed>=start||s.observed<etInstant(s.date,sessionInfo(s.date).closeEt!))return skip('late')
 if(!Number.isFinite(now)||now<start+78*300000)return skip('waiting')
 if(bars.length!==78||bars.some((b,i)=>!valid(b)||Date.parse(b[0])!==start+i*300000))return skip('missing')
 const {quantity,bps,perSide}=fees
 if(!Number.isSafeInteger(quantity)||quantity<1||!Number.isFinite(bps)||bps<0||bps>=10000||!Number.isFinite(perSide)||perSide<0)return skip('costs')
 let entered=-1
 const exit=(state:string,i:number,p:number)=>{
  const costs=(entry+p)*quantity*bps/10000+2*perSide
  const net=quantity*(p-entry)-costs
  return {state,entered:bars[entered][0].slice(11,16),exited:state==='close'?'16:00':bars[i][0].slice(11,16),net,costs,r:net/((entry-stop)*quantity)}
 }
 for(let i=0;i<bars.length;i++){
  const [,o,h,l,,v]=bars[i]
  if(!v)continue
  if(entered<0){
   if(o>entry)return skip('gap')
   if(h<entry)continue
   entered=i
   if(o!==entry&&l<=stop)return skip('uncertain')
  }else{
   if(o<=stop)return exit('stop',i,o)
   if(o>=target)return exit('target',i,target)
  }
  if(l<=stop&&h>=target)return skip('uncertain')
  if(l<=stop)return exit('stop',i,stop)
  if(h>=target)return exit('target',i,target)
 }
 if(entered<0)return skip('no-entry')
 return bars[77][5]>0?exit('close',77,bars[77][4]):skip('missing')
}
export type Sample={key:string;date:string;source:string;strategy:string;regime:string;volumeRatio:number|null;r:number|null;entered?:string}
export function learn(rows:Sample[],before:string){
 const groups=new Map<string,Sample[]>()
 for(const row of new Map(rows.map(r=>[r.key,r])).values()){
  if(!calendarKnown(row.date)||addSessions(row.date,1)>=before||!Number.isFinite(row.r))continue
  const group=[row.source,row.strategy,row.regime,row.volumeRatio==null?'unknown':row.volumeRatio>=2?'high':'normal',row.entered?.slice(0,2)??'unknown'].join('|')
  if(!groups.has(group))groups.set(group,[])
  groups.get(group)!.push(row)
 }
 return [...groups].map(([group,list])=>{
  const n=list.length,days=new Set(list.map(r=>r.date)).size
  const avg=list.reduce((t,r)=>t+r.r!,0)/n
  const variance=list.reduce((t,r)=>t+(r.r!-avg)**2,0)/Math.max(1,n-1)
  return {group,n,days,avg,score:n>=30&&days>=10?avg-Math.sqrt(variance/n):null}
 }).sort((a,b)=>(b.score??-Infinity)-(a.score??-Infinity))
}
// Shadow comparison: lock a rule using only older dates. Never edit the scanner.
export function shadow(rows:Sample[],split:string,end:string){
 const training=learn(rows,split).filter(g=>g.score!==null&&g.score>0)
 const holdout=learn(rows.filter(r=>r.date>=split),end)
 return training.map(g=>{
  const test=holdout.find(t=>t.group===g.group)
  return {group:g.group,train:g.avg,test:test?.avg??null,review:!!test&&test.score!==null&&test.score>0}
 })
}
export function coverage(day:string,feeds:{feed:string;expected:string[];actual:string[];missing:number;invalid:number;closed:boolean}[]){
 return full(day)&&feeds.length===2&&feeds.some(f=>f.feed==='IBKR')&&feeds.some(f=>f.feed==='FMP')&&feeds.every(f=>f.closed&&f.missing===0&&f.invalid===0&&
  f.expected.length===f.actual.length&&new Set(f.actual).size===f.actual.length&&new Set(f.expected).size===f.expected.length&&f.expected.every(k=>f.actual.includes(k)))
}

type SessionReport={day:string;feed:'IBKR'|'FMP';records:Signal[];invalid:number}
type Depth={day:string;feed:string;symbol:string;stamp:string;n:number}
export function ledger(reports:SessionReport[],events:Depth[],tape:Record<string,Candle[]>,now:number,fees=example){
 const depths=new Map(events.map(e=>[[e.feed,e.day,e.symbol,Date.parse(e.stamp)].join('|'),e.n]))
 const seen=new Set<string>()
 return reports.flatMap(report=>report.records.map(s=>{
  if(s.source!==report.feed||s.date!==report.day||s.key!==[report.feed,report.day,s.symbol,s.strategy].join('|')||seen.has(s.key))throw Error('Invalid signal identity')
  seen.add(s.key)
  const n=depths.get([s.source,s.date,s.symbol,s.observed].join('|'))
  const data=tape[s.first+'|'+s.symbol]??[]
  const outcome=report.invalid!==0||n===undefined||!(n>=53)?{state:'incomplete',r:null}:paper(s,data,now,fees)
  return {...s,...outcome,priceSource:data.length?'IBKR':null}
 }))
}
// Compare an unchanged universe against a frozen ranking on later, closed sessions.
// No same-day information may be used to select a new setup.
export function rankCandidates(candidates:Signal[],history:Sample[],day:string){
 const groups=learn(history,day)
 return candidates.map(s=>{
  if(s.date!==day||s.late||!s.levels||s.outcome==='review')return {key:s.key,score:null}
  const matches=groups.filter(g=>g.group.startsWith([s.source,s.strategy,s.regime,s.volumeRatio==null?'unknown':s.volumeRatio>=2?'high':'normal'].join('|')+'|'))
  // A trigger hour is not known at scan time. Do not cherry-pick the best hour.
  if(matches.length===0||matches.some(m=>m.score===null))return {key:s.key,score:null}
  return {key:s.key,score:matches.reduce((n,m)=>n+m.score!*m.n,0)/matches.reduce((n,m)=>n+m.n,0)}
 }).sort((a,b)=>(b.score??-Infinity)-(a.score??-Infinity))
}

// Freeze the filter at the split and compare it to taking all simulated fills
// over the same later interval. Evaluate feeds independently.
export function comparePolicy(rows:Sample[],split:string,end:string){
 if(!full(split)||!calendarKnown(end)||split>=end)throw Error('Invalid evaluation window')
 const keys=new Set<string>()
 for(const r of rows){
  if(keys.has(r.key))throw Error('Duplicate observation')
  keys.add(r.key)
 }
 const future=rows.filter(r=>r.date>=split)
 return ['FMP','IBKR'].map(source=>{
  const baseline=learn(future.filter(r=>r.source===source),end)
  const selected=new Set(learn(rows,split).filter(g=>g.score!==null&&g.score>0).map(g=>g.group))
  const trial=baseline.filter(g=>selected.has(g.group))
  const pool=(groups:typeof baseline)=>{
   const count=groups.reduce((n,g)=>n+g.n,0)
   return {count,meanR:count?groups.reduce((t,g)=>t+g.avg*g.n,0)/count:null}
  }
  const a=pool(baseline),b=pool(trial)
  const comparable=a.meanR!==null&&b.meanR!==null&&a.count>b.count&&trial.every(g=>g.score!==null)
  return {source,baseline:a,trial:b,delta:comparable?b.meanR!-a.meanR!:null,autoApply:false}
 })
}
