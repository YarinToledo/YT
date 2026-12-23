import {durableDecision} from './durable.mjs'
import {allocate} from './transition.mjs'
import {filing} from './changes.mjs'
const n=Number.isFinite
export function outlook13(m,row,safety){
 const fresh=!!filing({day:m.day,symbol:m.s},m)
 const status=safety.status
 const cover=m.durability?.interestCover
 // Only relax a soft liquidity warning when current operating earnings cover debt service.
 const override=status==='review'&&fresh&&m.fcf>0&&m.ocf>0&&m.nm>0&&m.revY>0&&cover>=4&&m.resilience?.balanceDate===m.end
 const high=fresh&&m.ocf>0&&m.nm>=.08&&m.longResearch?.roicProxy>=.12&&m.revY>0&&row.fcf>0
 const delta=n(m.om)&&n(m.longResearch?.previousMargin)?m.om-m.longResearch.previousMargin:null
 const lead=fresh&&m.revQ>=.1&&n(m.revY)&&m.revQ-m.revY>=.05&&delta>=.01&&m.ocf>0
 const risk=override?'clear':status
 const label=({blocked:'חסימת סיכון',review:'נדרשת בדיקה',unknown:'חסר מידע',clear:'ללא חסימה'})[risk]
 return {risk,override,high,lead,delta,summary:[label,override?'התרעה רכה הוסרה בזכות רווח, תזרים וכיסוי ריבית':'',high?'רווחיות ותשואה על ההון עומדות בסף':'',lead?'האצה ושיפור תפעולי למעקב בלבד':'',...safety.flags,...safety.stress].filter(Boolean).join(' · ')}
}
export function decision13(row,r,prev){
 const v=r.v13
 const a=durableDecision(row,{resilience:{...r.resilience,status:v.risk}},prev)
 const fresh=!prev||row.end>prev.end
 a.streak=v.high?(prev?.streak||0)+Number(fresh):0
 a.priority=a.score+(v.high?6:0)+(a.streak>=2?4:0)
 if(prev?.held&&!a.keep&&row.valid&&v.risk==='clear'&&a.weak===2&&row.fcf>0&&row.values[0]>=0&&
    (prev.streak>0||prev.wasStrong)&&a.score>=28){
  a.keep=a.held=true;a.reason='ארכה לחברה רווחית'
 }
 a.wasStrong=fresh?!!prev?.streak:!!prev?.wasStrong
 return a
}
export function cycle13(c,reports,last,protect=true){
 const actions=reports.map(r=>decision13(c.rows[r.symbol],r,last?.actions[r.symbol]))
 const chosen=actions.filter(a=>a.keep)
 for(const a of actions.filter(x=>x.enter).sort((a,b)=>b.priority-a.priority||a.symbol.localeCompare(b.symbol))){
  if(Object.values(c.rows).filter(r=>r.valid&&r.sector===a.sector).length<4||chosen.filter(x=>x.sector===a.sector).length>=2){a.reason='מגבלת ענף';continue}
  a.held=true;a.weak=0;a.reason='כניסה';chosen.push(a)
 }
 const basket=allocate(chosen)
 const valid=Object.values(c.rows).filter(r=>r.valid&&n(r.values[0]))
 const contraction=valid.length>=20&&valid.filter(r=>r.values[0]<0).length/valid.length>=.4
 if(protect){
  for(const t in basket.weights)basket.weights[t]=Math.min(.08,basket.weights[t])*(contraction?.75:1)
  basket.cash=1-Object.values(basket.weights).reduce((s,x)=>s+x,0)
  for(const s of basket.sectors)s.weight=chosen.filter(a=>a.sector===s.sector).reduce((sum,a)=>sum+basket.weights[a.symbol],0)
 }
 return {...basket,contraction,actions:Object.fromEntries(actions.map(a=>[a.symbol,a]))}
}
