import {priority} from './release.mjs'
import {topics} from './core.mjs'
const hosts=/^(?:www\.)?(?:sec\.gov|data\.sec\.gov|stockanalysis\.com|finviz\.com|marketbeat\.com|fool\.com)$/
function safe(s){try{const u=new URL(s);return u.protocol==='https:'&&hosts.test(u.hostname)&&!u.username&&!u.password}catch{return false}}
export async function product(x,e,report,store,inputs={}){
 const {symbol,cik,m}=x
 if(!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)||symbol!==m.s||symbol!==report.symbol||e.day!==m.day||report.day!==m.day||!/^\d+$/.test(String(cik)))throw Error('identity or cutoff')
 const history=report.history18
 const valid=report.v16.valid&&m.filed<m.day
 const facts='https://data.sec.gov/api/xbrl/companyfacts/CIK'+String(cik).padStart(10,'0')+'.json'
 const docs=e.docs.filter(d=>d.date<=m.day&&safe(d.url)).map(d=>[d.form+' · '+d.date,d.url])
 const entries=store?await store.get('thesis18/'+cik+'/'+symbol,'json').catch(()=>null):null
 const periods=(entries||[]).filter(v=>v.valid&&v.filed<v.day&&v.day<=m.day&&v.end<m.end).map(v=>({end:v.end,filed:v.filed,day:v.day,rev:v.rev,om:v.om,fcf:v.fcf}))
 const prices=(x.prices||[]).map(([d,v])=>[d,Number(v)]).filter(([d,v])=>d<=m.day&&v>0).sort((a,b)=>a[0].localeCompare(b[0]))
 const quote=prices.at(-1)?.[0]===m.day&&prices.at(-1)?.[1]===m.price
 const p=x.peers
 const rows=topics.map(([id,title])=>{
  const r=report.rows.find(q=>q.id===id)
  const missing=()=>({id,title,text:'חסר מידע מאומת במועד הזה. נדרש מקור עדכני לפני הסקת מסקנה.',partial:true,refs:[],notes:[]})
  if(!r||!r.text||e.docs.some(d=>d.date>m.day)||m.filed>m.day)return missing()
  const refs=r.refs.filter(([,url])=>safe(url)),notes=[]
  if(['statements','thesis','fairValue','universe','sectorRelative','valuationContext'].includes(id)){
   if(!valid&&id!=='universe')return missing()
   refs.push(['SEC · נתוני הדוחות',facts])
  }
  if(['universe','fairValue','valuationContext','chart'].includes(id)){
   if(!quote)return missing()
   notes.push('סגירת TTT · '+m.day+' · $'+m.price)
  }
  if(['sectorRelative','valuationContext'].includes(id)){
   if(!p||p.n<5)return missing()
   notes.push('מדגם TTT · '+m.sector+' · '+p.n+' ניירות אחרים · חציון נתוני 12 חודשים, עדכון עד שבעה ימים קודם')
  }
  if(id==='fairValue')notes.push('מודל רווח למניה · $'+m.eps+' · צמיחה '+(inputs.growth??8)+'% · היוון '+(inputs.rate??10)+'% · מכפיל סיום '+(inputs.exit??20)+' · חמש שנים')
  if(id==='chart'&&prices.length<21)return missing()
  if(!refs.length&&!notes.length||refs.length<r.refs.length)return missing()
  return {id,title,text:r.text,partial:r.partial,refs,notes}
 })
 const status=!valid?'חסר מידע':priority(report.v16,history)?'עדיפות למחקר':report.v16.signals.all16?'במעקב':report.v18.turn?'שיפור ראשוני':'ללא איתות'
 const state=!history?'אין היסטוריה מאומתת':history.state
 return {symbol,name:x.name,day:m.day,valid,status,state,rows,prices,periods,refs:[...docs,['SEC · נתוני הדוחות',facts]],price:quote?m.price:null,
  current:valid?{end:m.end,filed:m.filed,day:m.day,rev:m.revY,om:m.om,fcf:m.fcf}:null,
  original:history?.original||null,anchor:history?.anchor||null,outcome:history?.outcome||null,
  question:report.v16.question,bear:valid?report.v17.bear:null,
  note:valid&&history?.confirmed?'שני דוחות רצופים מצביעים על צמצום בהפסד התפעולי.':history?.weaker?'קצב הצמיחה, המרווח והתזרים ירדו. יש לבחון מחדש את הנחות התזה.':null}
}
