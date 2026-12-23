import type {Brief5} from './live5'
import type {RiskUsage} from './calc'
import {supabase,toFlow,toTrade,toSettings} from './data'
import type {WatchItem} from './types'
import {accountRead} from './accountRead'

export type Summary51={
 learning?:{signals:{feed:string;strategy:string;n:number;targets:number;stops:number;days:number;latest:string}[];months:{period:string;n:number;net:number}[]}
 stats:import('./calc').TradeStats;overRisk:number;missingRisk:number
 watch:{symbol:string;day:string|null;move:number|null}[]
 weights:{symbol:string;pct:number}[]
 forward:{strategy:string;n:number;mean_r:number;last_day:string}[]
 research:{ticker:string;latest:string;reports:number}[]
}
function parse51(s:Summary51){
 if(!s?.stats||![s.watch,s.weights,s.forward,s.research].every(Array.isArray)||
  ![s.stats.net,s.stats.closed,s.overRisk,s.missingRisk].every(Number.isFinite))return
 if(s.stats.grossProfit>0&&s.stats.grossLoss===0)s.stats.profitFactor=Infinity
 return s
}
type Position={sym:string;name:string;qty:number;cost:number;price:number;value:number;gain:number;history:[string,number][];day:number}
export type Closing5={rows:Position[];daily:number;total:number;invested:number;cash:number;capital:number;real:number;closed:number;date:string}

function checkClosing(c:Closing5|null){
  if(c===null)return null
  if(!c||![c.daily,c.total,c.invested,c.cash,c.capital,c.real,c.closed].every(Number.isFinite)
      ||c.total<=0||!Array.isArray(c.rows)||c.rows.length<2||!/^\d\d\.\d\d\.\d{4}$/.test(c.date))throw Error('Invalid summary')
  const day=c.date.split('.').reverse().join('-')
  const rows=c.rows.map(r=>{
    if(!/^[-A-Z0-9.^]+$/.test(r.sym)||![r.qty,r.cost,r.price,r.value,r.gain,r.day].every(Number.isFinite)
      ||!Array.isArray(r.history)||r.history.length<22||r.history[r.history.length-1][0]!==day
      ||r.history.some(([d,p],i)=>!/^\d{4}-\d\d-\d\d$/.test(d)||!Number.isFinite(p)||p<=0||(i>0&&r.history[i-1][0]>=d)))throw Error('Invalid history')
    return {...r,name:r.name?.replace(/[<>&"']/g,'')||r.sym}
  })
  return {...c,rows}
}
function validBrief(row:Brief5){
  const b=row?.summary
  return ['IBKR','FMP'].includes(row?.source)&&b&&/^\d{4}-\d{2}-\d{2}$/.test(b.day)&&/^\d{4}-\d{2}-\d{2}$/.test(b.target)
    &&[b.invalid,b.short,b.complete,b.signals,b.review,b.late].every(n=>Number.isSafeInteger(n)&&n>=0)
    &&Array.isArray(b.candidates)&&b.candidates.every(c=>typeof c?.symbol==='string'&&/^[-A-Z0-9.^]+$/.test(c.symbol))
}
// Cache only a missing RPC, never account data. Retry after a rolling deploy.
let retryV6At=0
export async function readBackend5(version:string|null){
  const db=supabase
  if(!db||import.meta.env.VITE_TTT5!=='1')return null
  return accountRead(async signal=>{
    const args={known_version:version,local_zone:Intl.DateTimeFormat().resolvedOptions().timeZone}
    const first=import.meta.env.VITE_TTT_ACCOUNT_API!=='account_v51'&&performance.now()>=retryV6At?await db.rpc('account_v6',args).abortSignal(signal):null
    if(first?.error?.code==='PGRST202')retryV6At=performance.now()+60_000
    const {data,error}=!first||first.error?.code==='PGRST202'?await db.rpc('account_v51',args).abortSignal(signal):first
    if(error||!data||!data.revision)return null
    if(data.unchanged)return version&&version===data.revision?{same:true as const}:null
    if(!data.settings||![data.trades,data.watch,data.flows].every(Array.isArray))return null
    return {same:false as const,revision:String(data.revision),closing:checkClosing(data.closing),
      summary51:parse51(data.summary51),risk:data.risk as RiskUsage,briefs:(Array.isArray(data.briefs)?data.briefs.filter(validBrief):[]) as Brief5[],settings:toSettings(data.settings),trades:(data.trades as Record<string,unknown>[]).map(toTrade),
      watch:data.watch as WatchItem[],flows:(data.flows as Record<string,unknown>[]).map(toFlow)}
  },3500).catch(()=>null)
}
