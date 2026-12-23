import {bands} from './v15.mjs'
const n=Number.isFinite
export const variants=['management17','moat17','turn17','value17','bear17','all17']
const pct=x=>n(x)?(100*x).toFixed(1)+'%':'חסר'
export function track17(calls,day){
 const records=new Map()
 for(const x of [...calls].sort((a,b)=>String(a.date).localeCompare(String(b.date)))){
  if(!Number.isInteger(x.year)||x.period!==0||!x.url?.startsWith('https://www.sec.gov/Archives/')||!(x.date<x.year+'-12-31'&&x.year+'-12-31'<=x.verifiedOn&&x.verifiedOn<=day)||![x.actual,x.low,x.high].every(n)||x.high<x.low||x.low<=0||records.has(x.year))continue
  records.set(x.year,{year:x.year,met:x.actual>=x.low,above:x.actual>x.high,url:x.url,delta:x.actual/((x.low+x.high)/2)-1})
 }
 return [...records.values()]
}
export function analyst17(m,e,p,v,a){
 const calls=track17(e.calls||[],m.day)
 const misses=calls.filter(x=>!x.met).length
 const h=m.history141||[]
 const stress=h.filter(y=>y.end<=m.day&&[y.buyback,y.ocf,y.capex].every(n))
 const excess=stress.filter(y=>y.buyback>Math.max(0,y.ocf-y.capex)).length
 const bad=!!(calls.length>=2&&misses*2>=calls.length||stress.length>=2&&excess>=2&&m.longResearch?.dilution>.03)
 const management=(calls.length?calls.length+' תחזיות שנתיות מאומתות, '+misses+' מתחת לטווח':'אין תחזיות שנתיות מאומתות')+' · שנות רכישה עצמית מעל התזרים '+excess+' מתוך '+stress.length+' · דילול '+pct(m.longResearch?.dilution)
 const edge=a.valid&&p?.n>=3&&n(p.growth)&&n(m.gmTrend)?m.revY-p.growth:null
 const moat=n(edge)&&edge>=.05&&m.gmTrend>=0&&m.om>.05
 const evidence=[...new Set((e.commercial||[]).filter(x=>x.date<=m.day&&x.url?.startsWith('https://www.sec.gov/Archives/')).map(x=>x.kind))]
 const competition='פער צמיחה מחציון הקבוצה בנקודות אחוז '+(n(edge)?(100*edge).toFixed(1):'חסר')+' · שינוי במרווח הגולמי '+pct(m.gmTrend)+' · '+(moat?'יתרון יחסי אפשרי':'טרם הוכח יתרון יחסי')+' · '+(evidence.length?evidence.join(', '):'נדרש אימות תמחור, שימור לקוחות ונתח שוק')
 const turn=!!(a.valid&&m.om<0&&m.om>=-.2&&a.delta>=.04&&m.revY>=.1&&m.ocf>0)
 const band=bands(v),quality=!!(a.valid&&m.revY>=.08&&m.om>=.12&&m.fcf>0)
 const expensive=quality&&n(band?.base)&&band.base<0
 const revisit=expensive&&m.price>0?m.price*(1+band.base):null
 const warning=!!(a.valid&&(a.delta<-.04||m.longResearch?.dilution>.12||m.revY<-.1||v.risk==='blocked'))
 const bear=!a.valid?'חסר דוח בר השוואה':v.risk==='blocked'?v.finance:a.delta<-.04?'המרווח נשחק ביותר מארבע נקודות. לבדוק עלויות וכוח תמחור':m.longResearch?.dilution>.12?'דילול גבוה עלול למחוק צמיחה למניה':m.revY<-.1?'המכירות מתכווצות ביותר מעשירית':turn?'השיפור עלול להיעצר לפני מעבר לרווח תפעולי':moat?'פער הצמיחה עלול לנבוע מרכישה חד פעמית ולא משימור לקוחות':expensive?'גם צמיחה בעסק עלולה לא להספיק להצדקת המכפיל':'ירידה במרווח או בתזרים למניה תחליש את התזה'
 const signals={},basket={}
 for(const mode of variants){
  const on=k=>mode==='all17'||mode===k+'17'
  const watch=a.valid&&(a.signals.all16||on('moat')&&moat||on('turn')&&turn||on('value')&&quality)&&!(on('management')&&bad||on('bear')&&warning)
  signals[mode]=watch
  basket[mode]=watch&&a.gate==='עבר סינון'&&!(on('value')&&expensive)
 }
 const reason=!a.valid?'מידע חסר':bad?'בדיקת הקצאת הון':warning?'בדיקת תזה נגדית':!signals.all17?'ללא איתות':expensive?'מעקב מחיר':turn?'מעקב רווחיות':a.gate
 const price=revisit>0?'בחינה חוזרת סביב $'+revisit.toFixed(2)+' בהנחות הנוכחיות':!band?'חסר אומדן שווי':'פער מתרחיש בסיס '+pct(band.base)
 return {signals,basket,reason,management,competition,turn,moat,quality,expensive,revisit,price,bear,warning,bad,calls,
 thesis:[signals.all17?'מועמדת למחקר':'אין איתות מחקר',reason,management,competition,turn?'ההפסד התפעולי מצטמצם והתזרים התפעולי חיובי':'',price,bear,a.question].filter(Boolean).join('\n')}
}
export function basket17(reports,key='all17'){
 if(!variants.includes(key)||!reports.length||new Set(reports.map(r=>r.symbol)).size!==reports.length||reports.some(r=>r.day!==reports[0].day||!r.v17))throw Error('invalid batch')
 const weights={},actions={}
 for(const {symbol,v17:v} of reports){
  const held=v.basket[key]
  actions[symbol]={symbol,held,watch:v.signals[key],reason:key==='all17'?v.reason:held?'בסל':'מחוץ לסל'}
  if(held)weights[symbol]=1
 }
 const count=Object.keys(weights).length
 for(const t in weights)weights[t]=Math.min(.1,1/count)
 return {day:reports[0].day,mode:key,actions,weights,cash:Math.max(0,1-count*.1)}
}
