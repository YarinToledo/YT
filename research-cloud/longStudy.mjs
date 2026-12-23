import {observation} from './policy.mjs'
import {reviewThesis} from './relative.mjs'
import {filing} from './changes.mjs'
const num=Number.isFinite
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const pct=x=>num(x)?(100*x).toFixed(1)+'%':'לא זמין'
export function longStudy(m,p,e,base){
 const l=m.longResearch||{},g=m.revY,q=m.revQ,c=l.annualGrowth,d=l.dilution
 const checks={
 'צמיחה לשלוש שנים':num(c)?c>=.05:null,
 'האצה':num(q)&&num(g)?q>g&&q>0:null,
 'תשואה על ההון המושקע בקירוב':num(l.roicProxy)?l.roicProxy>=.10:null,
 'שמירת מרווח גולמי':num(m.gmTrend)?m.gmTrend>=-.01:null,
 'המרת רווח למזומן':num(m.fcf)&&m.ni>0?m.fcf>=.8*m.ni:null,
 'רווחיות עקבית':num(m.profYears)?m.profYears>=3:null,
 'צמיחה מול הענף':p?.n>=5&&num(p.growth)&&num(g)?g>p.growth:null,
 'עמידה ביעדי הנהלה':base.verified>=2?base.misses===0:null
 }
 const known=Object.values(checks).filter(numOrBool=>typeof numOrBool==='boolean').length
 const passed=Object.values(checks).filter(Boolean).length
 const missing=Object.keys(checks).filter(k=>checks[k]===null)
 const valid=!!filing({symbol:m.s,day:m.day},m)&&!m.fin&&!m.flags?.includes('pe_inconsistent')
 const ready=valid&&[g,q,c,m.eps,m.ni,m.nm,m.fcf,m.price,d].every(num)&&m.eps>0&&m.ni>0&&m.nm>0&&m.price>0&&Math.abs(d)<.5
 const quality=known>=5&&passed>=4
 let scenarios=[],implied=null
 if(ready){
  const rate=clamp(.5*c+.3*g+.2*q,-.08,.18)
  const multiple=clamp(p?.n>=5&&p.pe>0?p.pe:18,12,28)
  implied=(m.price/(multiple*m.eps))**.2*1.1-1
  scenarios=[-1,0,1].map(k=>{
   const growth=rate+k*.045, dilution=clamp(d-k*.01,-.04,.08)
   const margin=clamp(m.nm*(1+.15*k),.001,1)
   const eps=m.eps*((1+growth)/(1+dilution))**5*margin/m.nm
   return {growth,dilution,margin,eps,exit:multiple+4*k,value:eps*(multiple+4*k)/1.1**5}
  })
 }
 const selected=ready&&quality&&!base.capped&&m.fcf>0&&q>0&&m.price<=scenarios[1].value
 const risks=Object.keys(checks).filter(k=>checks[k]===false)
 const stop={growth: num(c)?Math.max(0,c-.05):0, margin:num(m.nm)?m.nm*.85:null}
 const counter=['צמיחה שנתית מתחת ל־'+pct(stop.growth),num(stop.margin)&&stop.margin>0?'שיעור רווח נקי מתחת ל־'+pct(stop.margin):null,'תזרים חופשי שלילי'].filter(Boolean).join(' או ')
 const status=!valid?'דיווח או בסיס השוואה לא מתאים':!ready?'חסר בסיס לשווי לפי רווח למניה':base.capped?'אירוע מהותי או החמצת יעדים':!quality?'אין די עדויות לאיכות':m.fcf<=0||q<=0?'חולשה בתזרים או בצמיחה':selected?'מועמדת למחקר':'מחיר מעל תרחיש הבסיס'
 return {version:1,selected,status,checks,known,passed,missing,risks,quality,scenarios,implied,stop,counter,
   guidance:e.guidance??null, incentives:e.pay||[],
   explanation:status+'. '+passed+' מתוך '+known+' בדיקות זמינות עברו. '+(scenarios.length?'הצמיחה השנתית ברווח למניה שהמחיר דורש היא '+pct(implied)+'. שווי בתרחיש חלש, בסיסי וחזק בדולרים — '+scenarios.map(x=>x.value.toFixed(2)).join(' / ')+'. ':'')+'בדיקה מחדש במקרה של '+counter+'.'}
}
// Never change the original call. Only compare new reporting periods.
export async function trackLong(store,report,m,benchmark){
 const snapshot=filing(report,m),r=report.longStudy
 if(!store||!snapshot||!r)return null
 const root='longStudy/v1/'+report.symbol+'/'
 const original=await store.get(root+'initial','json')
 const last=await store.get(root+'latest','json')||original
 if(last&&snapshot.end<=last.end)return last
 const reasons=[]
 if(original){
  if(num(m.revY)&&m.revY<original.stop.growth)reasons.push('צמיחה')
  if(num(m.nm)&&num(original.stop.margin)&&m.nm<original.stop.margin)reasons.push('מרווח')
  if(num(m.fcf)&&m.fcf<0)reasons.push('תזרים')
 }
 const matched=original&&benchmark?.symbol===report.symbol&&benchmark.start===original.day&&benchmark.end===report.day&&[benchmark.stock,benchmark.spy,benchmark.sector].every(num)
 const record={...snapshot,selected:r.selected,stop:r.stop,originalDay:original?.day||report.day,reasons,
  vsMarket:matched?benchmark.stock-benchmark.spy:null,vsSector:matched?benchmark.stock-benchmark.sector:null,study:r}
 if(report.sectorReview){
  if(report.development&&(!last?.discipline||last.day<report.day)){
   record.watch=observation(report.sectorReview,report.development,last?.watch)
   record.resilience=report.resilience
   record.v13=report.v13
   record.v14=report.v14
   if(report.membership?.day===report.day&&report.membership.symbol===report.symbol)record.discipline=report.membership
  }
  record.relative=report.sectorReview
  if(original?.relative&&last?.relative&&last.day<report.day)
   record.sectorChange=reviewThesis(original.relative,last.relative,record.relative)
 }
 if(!original)await store.put(root+'initial',JSON.stringify(record))
 await store.put(root+snapshot.end,JSON.stringify(record))
 await store.put(root+'latest',JSON.stringify(record))
 return record
}
