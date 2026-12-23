import {scanStrategies, STRATEGY_TIMING} from '../_shared/scan/strategyScan.ts'
import {observe,type Observation, type Feed} from '../_shared/scan/scanObserver.ts'
import {addSessions,etInstant,sessionInfo,calendarKnown,isSessionDay} from '../_shared/scan/marketClock.ts'
import type {Bar} from '../_shared/scan/indicators.ts'

export type Input={day:string;symbol:string;stamp:string;at:string;bars:unknown[];kind?:string}
export type Signal=Observation & {late:boolean;volumeRatio:number|null;regime:string;spy1?:number;spy5?:number;trigger?:string;signalTime:string}
const dayOK=(s:string)=>/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s&&calendarKnown(s)&&isSessionDay(s)
function candle(r:unknown,intraday=false):Bar|null{
 if(!Array.isArray(r)||typeof r[0]!=='string'||r.length<6)return null
 const [date,open,high,low,close,volume]=r
 if(![open,high,low,close,volume].every(Number.isFinite)||low<=0||volume<0||low>Math.min(open,close)||high<Math.max(open,close))return null
 if(intraday?!/^09:(30|35|40|45|50|55)$/.test(date):!/^\d{4}-\d\d-\d\d$/.test(date))return null
 return {date,open,high,low,close,volume}
}
export function replay(input:Input[],source:Feed,until:number,signalDay?:string){
 const all=new Map<string,Map<string,Bar>>(),signals=new Map<string,Signal>()
 const opens=new Map<string,Bar[]>()
 let invalid=0,scans=0
 const sorted=[...input].sort((a,b)=>Date.parse(a.stamp)-Date.parse(b.stamp)||a.symbol.localeCompare(b.symbol))
 for(const r of sorted){
  const time=Date.parse(r.at),received=Date.parse(r.stamp)
  if(received>until||time>until)continue
  if(!dayOK(r.day)||!Array.isArray(r.bars)||!Number.isFinite(received)||!Number.isFinite(time)){invalid++;continue}
  if(r.kind==='opening_bars'){
   opens.set(r.day+'|'+r.symbol,r.bars.map(x=>candle(x,true)).filter((b):b is Bar=>!!b).sort((a,b)=>a.date.localeCompare(b.date)))
   continue
  }
  const bars=r.bars.map(x=>candle(x)).filter((b):b is Bar=>!!b)
  const last=bars[bars.length-1]
  const close=etInstant(r.day,sessionInfo(r.day).closeEt!)
  const valid=last&&last.date===r.day&&bars.length===r.bars.length&&!bars.some((b,i)=>i>0&&b.date<=bars[i-1].date)
  if(!valid){invalid++;continue}
  const final=time>=close && received>=close
  if(final){
   const history=all.get(r.symbol)??new Map<string,Bar>()
   for(const bar of bars)if(!history.has(bar.date))history.set(bar.date,bar)
   all.set(r.symbol,history)
  }
  if(signalDay&&signalDay!==r.day)continue
  scans++
  const hits=scanStrategies([{symbol:r.symbol,name:null,bars}],3).filter(h=>h.pass)
  for(const hit of hits){
   const first=addSessions(r.day,1)
   const late=!final||Math.max(received,time)>=etInstant(first,'09:30')||!calendarKnown(first)
   const key=[source,r.day,r.symbol,hit.strategy].join('|')
   // An intraday preview cannot suppress the first timely completed scan.
   const prior=signals.get(key)
   if(prior&&(!prior.late||late))continue
   const prev=bars.slice(-21,-1)
   const avg=prev.length===20?prev.reduce((a,b)=>a+b.volume,0)/20:0
   const review=late||STRATEGY_TIMING[hit.strategy]==='today'
   signals.set(key,{key,source,date:r.day,first,observed:received,base:last.close,levels:hit.levels,
    symbol:r.symbol,strategy:hit.strategy,late,signalTime:r.at,regime:'unknown',
    volumeRatio:avg?last.volume/avg:null,outcome:review?'review':'waiting'})
  }
 }
 const spy=all.get('SPY')
 const priceMap=new Map([...all].map(([symbol,days])=>[symbol,[...days.values()]]))
 const records=observe([...signals.values()],[],priceMap,source,until) as Signal[]
 for(const r of records){
  const benchmark=spy?.get(r.date)
  if(benchmark){
   const yesterday=spy?.get(addSessions(r.date,-1))
   if(yesterday)r.regime=benchmark.close>yesterday.close?'up':benchmark.close<yesterday.close?'down':'flat'
   for(const n of [1,5] as const){
    const next=spy?.get(addSessions(r.date,n))
    if(next&&r[n===1?'one':'five']!=null)r[n===1?'spy1':'spy5']=100*(next.close/benchmark.close-1)
   }
  }
  if(r.levels&&!r.late&&r.outcome!=='review'){
   const opening=opens.get(r.first+'|'+r.symbol)??[]
   for(let i=0;i<opening.length;i++){
    const b=opening[i]
    if(b.date!=='09:'+String(30+5*i))break
    if(b.high>=r.levels.entry){r.trigger=b.date;break}
   }
  }
 }
 return {scans,invalid,records}
}
