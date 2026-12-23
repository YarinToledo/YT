import {basket16} from './v16.mjs'
import {bands} from './v15.mjs'
const n=Number.isFinite
const pct=x=>n(x)?(x*100).toFixed(1)+'%':'חסר'
const diff=(a,b)=>n(a)&&n(b)?a-b:null
export function observation18(m,a,z,v){
 const gross=m.om,prev=m.resilience?.previousFcf
 const improved=a.valid&&gross<0&&gross>=-.25&&a.delta>=.03&&m.revY>=.08&&n(prev)&&m.fcf>prev
 const value=bands(v)
 const g=n(m.revY)?Math.max(0,Math.min(.12,m.revY)):null
 // Five years, 10% hurdle. Daily changes in the quote do not change the assumptions.
 const model=g!==null&&a.valid&&!m.fin&&m.om>0&&m.fcf>0&&m.cap>0&&m.price>0&&value&&!v.extension?.model?.includes('נדל״ן')
 const calc=(rate,terminal)=>{
  const k=(1+rate)/1.1
  return m.fcf*m.price/m.cap*(k+k**2+k**3+k**4+(1+terminal)*k**5)
 }
 const range=model?{low:calc(g-.04,12),mid:calc(g,16),high:calc(g+.04,20),g}:null
 return {day:m.day,end:m.end,filed:m.filed,valid:a.valid,rev:m.revY,om:m.om,fcf:m.fcf,price:m.price,range,base:a.signals.all16,gate:a.gate,turn:!!improved,delta:a.delta,bear:z.bear,warning:z.warning,question:a.question,thesis:a.thesis}
}
export function update18(obs,history=[]){
 const earlier=history.filter(h=>h.valid&&h.day<obs.day&&h.end<obs.end)
 const anchor=earlier[0],prior=earlier.at(-1)
 const gap=prior?(Date.parse(obs.end)-Date.parse(prior.end))/86400000:0
 const adjacent=obs.valid&&gap>=60&&gap<=125
 const delta=adjacent?diff(obs.om,prior.om):null
 const confirmed=!!(adjacent&&obs.turn&&prior.turn&&delta>0&&obs.fcf>=prior.fcf)
 const stronger=!!(adjacent&&delta>=.01&&obs.rev>=.1&&obs.fcf>prior.fcf)
 const weaker=!!(adjacent&&delta<=-.02&&obs.rev<prior.rev&&obs.fcf<prior.fcf)
 const state=!obs.valid?'מידע חסר':!prior?'תזה ראשונה':!adjacent?'פער בדיווחים':stronger?'התחזקה':weaker?'נחלשה':'ללא שינוי מובהק'
 const watch=!!(obs.valid&&(obs.base||confirmed||stronger))
 const price=obs.range?('שווי תרחיש בסיס $'+obs.range.mid.toFixed(2)+' · טווח $'+obs.range.low.toFixed(2)+' עד $'+obs.range.high.toFixed(2)+' · הנחת צמיחה '+pct(obs.range.g)):'חסר בסיס לתמחור בתזרים'
 const change=adjacent&&prior.range&&obs.range?'הנחת הצמיחה בדוח הקודם '+pct(prior.range.g)+' · שינוי בתזרים החופשי במיליוני דולר '+((obs.fcf-prior.fcf)/1e6).toFixed(1):''
 const text=[state,change,anchor?'התזה הראשונה מ־'+anchor.day+' · '+anchor.thesis:'',obs.thesis,adjacent?'שינוי במרווח מהדוח הקודם בנקודות אחוז '+(100*delta).toFixed(1):'',confirmed?'שיפור חוזר בדרך לאיזון תפעולי':obs.turn?'שיפור ראשוני, נדרש אישור נוסף':'',price,'טיעון נגדי · '+obs.bear,obs.question].filter(Boolean).join('\n')
 return {change,state,stronger,weaker,confirmed,watch,anchor:anchor?.day??null,original:anchor?.thesis??null,prior:prior?.end??null,delta,price,text}
}
export async function remember18(store,cik,report,save=false){
 const {symbol,day,v18:o}=report
 if(!o||o.day!==day||!store||!/^\d+$/.test(String(cik))||!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol))return null
 const key='thesis18/'+cik+'/'+symbol
 const h=await store.get(key,'json')||[]
 const review=update18(o,h)
 // Reconstruct the original signal strictly from records available on that date.
 if(o.valid){
  const year=h.filter(x=>x.day<day&&Math.abs(Date.parse(o.end)-Date.parse(x.end)-365*86400000)<=100*86400000)
   .sort((x,y)=>Math.abs(Date.parse(o.end)-Date.parse(x.end)-365*86400000)-Math.abs(Date.parse(o.end)-Date.parse(y.end)-365*86400000))[0]
  if(year&&(typeof year.savedWatch==="boolean"||h.length<32)){
   const watched=year.savedWatch??update18(year,h.filter(x=>x.day<year.day)).watch
   const hit=o.rev>=.10&&o.om>=year.om&&o.fcf>0
   review.outcome=year.day+' · '+(watched?'סומנה למחקר':'לא סומנה למחקר')+' · '+(hit?'עמדה ביעד העסקי':'לא עמדה ביעד העסקי')
  }
 }
 if(save&&o.valid&&o.filed<=day&&o.end<=o.filed&&(!h.length||h.at(-1).day<day&&h.at(-1).end<o.end)){
  const next=[...h,{...o,savedWatch:review.watch}]
  await store.put(key,JSON.stringify(next.length<=32?next:[next[0],...next.slice(-31)]))
 }
 return review
}
export function basket18(reports){
 // No research flag, price target or dissenting opinion can trigger a trade.
 return {...basket16(reports),mode:'all18'}
}
