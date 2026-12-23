// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
import { addSessions, calendarKnown, etDay, isSessionDay, sessionInfo, zonedInstant, ET_ZONE } from './marketClock.ts'
import { STRATEGY_TIMING, type StrategyHit, type StrategyId } from './strategyScan.ts'
import type { Bar } from './indicators.ts'

export type Feed = 'IBKR'|'FMP'
type Outcome = 'waiting'|'missing'|'review'|'no-levels'|'no-entry'|'gap'|'uncertain'|'target'|'stop'|'open'
export type Observation = {
  key:string; symbol:string; strategy:StrategyId; source:Feed; date:string; observed:number
  first:string; base:number; levels:StrategyHit['levels']; outcome:Outcome
  one?:number; five?:number
}

function complete(day:string,now:number){
  if(!calendarKnown(day)||!isSessionDay(day))return false
  const end=sessionInfo(day).closeEt
  return !!end && now>=zonedInstant(day,end,ET_ZONE)
}

function levelResult(row:Observation,b:Bar):Outcome {
  const l=row.levels
  if(!l)return 'no-levels'
  if(b.open>l.entry)return 'gap'
  if(b.high<l.entry)return 'no-entry'
  // Daily candles cannot establish whether the low preceded entry or followed the target.
  if(b.low<=l.stop){
    if(b.high>=l.target||b.open!==l.entry)return 'uncertain'
    return 'stop'
  }
  return b.high>=l.target?'target':'open'
}

export function observe(previous:Observation[],hits:StrategyHit[],bars:Map<string,Bar[]>,source:Feed,now:number,asOf=now):Observation[]{
  if(!Number.isFinite(asOf)||asOf>now)return previous
  const rows=new Map(previous.map(r=>[r.key,r]))
  for(const h of hits){
    if(!h.pass||!h.symbol||!Number.isFinite(h.price)||h.price<=0||!/^\d{4}-\d\d-\d\d$/.test(h.date)||Number.isNaN(Date.parse(h.date))||new Date(h.date).toISOString().slice(0,10)!==h.date||!complete(h.date,asOf))continue
    const first=addSessions(h.date,1)
    const open=sessionInfo(first).openEt
    if(!open||!calendarKnown(first)||now>=zonedInstant(first,open,ET_ZONE))continue
    const key=[source,h.date,h.symbol,h.strategy].join('|')
    if(rows.has(key))continue
    const l=h.levels
    const levels=l&&l.stop>0&&l.stop<l.entry&&l.entry<l.target&&Number.isFinite(l.target)?{...l}:null
    rows.set(key,{key,symbol:h.symbol,strategy:h.strategy,source,date:h.date,observed:now,first,
      base:h.price,levels,outcome:STRATEGY_TIMING[h.strategy]==='today'?'review':'waiting'})
  }
  return [...rows.values()].map(row=>{
    if(row.source!==source||row.outcome==='review'||(row.one!=null&&row.five!=null))return row
    const next={...row}
    for(const n of [1,5] as const){
      const field=n===1?'one':'five'
      const day=n===1?row.first:addSessions(row.date,5)
      if(row[field]!=null||day>etDay(now)||!complete(day,asOf))continue
      const matches=bars.get(row.symbol)?.filter(b=>b.date===day)??[]
      const b=matches[0]
      if(matches.length!==1||![b.open,b.low,b.high,b.close].every(v=>Number.isFinite(v)&&v>0)||
        b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close)){
        if(n===1)next.outcome='missing'
        continue
      }
      next[field]=100*(b.close/row.base-1)
      if(n===1)next.outcome=levelResult(row,b)
    }
    return next
  })
}

export function cohort(rows:Observation[],period:'one'|'five'){
  const eligible=rows.filter(r=>r.outcome!=='review')
  const sample=eligible.flatMap(r=>r[period]!=null?[r[period]]:[])
  return {total:eligible.length,count:sample.length,positive:sample.filter(x=>x>0).length,
    mean:sample.length?sample.reduce((a,b)=>a+b,0)/sample.length:null}
}
