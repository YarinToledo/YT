import {tradePnl, realizedTrades} from '../lib/calc'
import type {Trade} from '../lib/types'

export type Entry = {
 kind:'plan'|'during'|'review'|'practice'|'research'
 trade:string
 text:string
 outcome?:string
 lesson?:string
 grade?:string
 risk?:number
 snapshot?:string
 date:string
}
export type Fund={as_of:string,holdings:{symbol:string,pct:number}[]}
export function insights(trades:Trade[],entries:Entry[]){
 const closed=realizedTrades(trades.filter(t=>t.investment_horizon!=='LONG_TERM')).sort((a,b)=>(b.closed_at||'').localeCompare(a.closed_at||''))
 const reviewed=new Set(entries.filter(e=>e.kind==='review').map(e=>e.trade))
 const unreviewed=closed.filter(t=>!reviewed.has(t.id))
 const missing=unreviewed.filter(t=>!t.notes?.trim())
 const pnl=closed.map(t=>tradePnl(t)!)
 const win=pnl.filter(x=>x>0), loss=pnl.filter(x=>x<0)
 const sum=(a:number[])=>a.reduce((v,n)=>v+n,0)
 const avg=(a:number[])=>a.length?sum(a)/a.length:null
 return {closed,pending:unreviewed.length,missing:missing.length,next:missing[0]||unreviewed[0],avgWin:avg(win),avgLoss:avg(loss),net:sum(pnl),worst:Math.min(0,...pnl),wins:win.length}
}
export function overlap(rows:{sym:string,value:number}[],fund?:Fund){
 const q=rows.find(r=>r.sym==='QQQ')
 if(!q||!fund)return []
 return rows.flatMap(r=>{
  const part=fund.holdings.find(h=>h.symbol===r.sym)
  if(r.sym==='QQQ'||!part||!(part.pct>0&&part.pct<=100))return []
  const indirect=q.value*part.pct/100
  return [{sym:r.sym,direct:r.value,indirect,combined:r.value+indirect}]
 }).sort((a,b)=>b.combined-a.combined)
}

export function periods(closed:Trade[],entries:Entry[],now=Date.now()){
 const week=7*86400000
 return Array.from({length:4},(_,i)=>{
  const end=now-week*i,start=end-week
  const rows=closed.filter(t=>t.closed_at&&Date.parse(t.closed_at)>start&&Date.parse(t.closed_at)<=end)
  const reviews=rows.map(t=>entries.find(e=>e.trade===t.id&&e.kind==='review')).filter(Boolean)
  return {label:new Date(start+1).toLocaleDateString('he-IL'),total:rows.length,reviewed:reviews.length,
    planned:rows.filter(t=>entries.some(e=>e.kind==='plan'&&e.trade===t.id&&t.opened_at&&Date.parse(e.date)<=Date.parse(t.opened_at))).length,
    deviations:reviews.filter(e=>e?.grade==='חרגתי מהתוכנית').length}
 })
}
