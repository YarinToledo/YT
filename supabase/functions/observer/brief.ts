import {addSessions} from '../_shared/scan/marketClock.ts'
import {STRATEGY_TIMING} from '../_shared/scan/strategyScan.ts'
import type {Input,Signal} from './engine.ts'

// Derived information is persisted in the existing report, with no additional provider requests.
export function brief(day:string,events:Input[],records:Signal[],invalid:number){
 const target=addSessions(day,1)
 const depth=new Map<string,number>()
 const byReceipt=new Map<string,number>()
 for(const e of events){
   if(e.day!==day||e.kind!=='daily_scan'||!Array.isArray(e.bars))continue
   const bars=e.bars as unknown[][]
   if(!Array.isArray(bars.at(-1))||bars.at(-1)?.[0]!==day)continue
   depth.set(e.symbol,Math.max(depth.get(e.symbol)??0,bars.length))
   byReceipt.set(e.symbol+'|'+Date.parse(e.stamp),bars.length)
 }
 const unique=[...new Map(records.map(r=>[r.key,r])).values()]
 const short=[...depth.values()].filter(n=>n<53).length
 const ready=unique.filter(r=>!invalid&&r.date===day&&!r.late&&r.first===target&&
   STRATEGY_TIMING[r.strategy]==='next'&&(byReceipt.get(r.symbol+'|'+r.observed)??0)>=53)
 const candidates=ready.map(r=>({symbol:r.symbol,strategy:r.strategy}))
 // Prioritize agreement across distinct strategies, never estimated profit.
 const strategies=[...new Set(unique.map(r=>r.strategy))].sort().map(id=>{
   const rows=unique.filter(r=>r.strategy===id)
   return {id,count:rows.length,targets:rows.filter(r=>r.outcome==='target').length,stops:rows.filter(r=>r.outcome==='stop').length}
 })
 const votes=new Map<string,Set<string>>()
 for(const c of candidates){
   if(!votes.has(c.symbol))votes.set(c.symbol,new Set())
   votes.get(c.symbol)!.add(c.strategy)
 }
 candidates.sort((a,b)=>votes.get(b.symbol)!.size-votes.get(a.symbol)!.size||a.symbol.localeCompare(b.symbol))
 return {day,target,strategies,short,complete:depth.size-short,invalid,signals:unique.length,
   late:unique.filter(r=>r.late).length,review:unique.length-ready.length,candidates}
}
