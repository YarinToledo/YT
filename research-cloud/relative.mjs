import {allocate,transition} from './transition.mjs'
import {filing} from './changes.mjs'
const finite=Number.isFinite
const names={price:'תמחור',retention:'שימור לקוחות',expansion:'התרחבות'}
export function commercial(text,doc,day){
 const age=(Date.parse(day)-Date.parse(doc.date))/86400000
 if(doc.form!=='8-K'||!(age>=0&&age<=180)||!doc.url.startsWith('https://www.sec.gov/Archives/'))return []
 const patterns={price:/\b(?:higher selling prices|positive pricing|pricing actions contributed|increased selling prices|price realization improved)\b/i,retention:/\b(?:net (?:dollar |revenue )?retention|customer retention|renewal rate) (?:was |of |reached |rose to )?(?:9[0-9]|1[0-9]{2})(?:\.\d+)?%/i,expansion:/\b(?:gained market share|opened (?:a total of )?\d+ new (?:stores|locations)|entered (?:a new|\d+ new) markets?)\b/i}
 const sentences=text.split(/[.!?]\s+/)
 return Object.entries(patterns).flatMap(([k,re])=>{
 const s=sentences.find(t=>t.length<850&&re.test(t)&&!/(?:did not|expect|projected|without|may |plan to|declined|failed|decreased)/i.test(t))
 return s?[{kind:k,name:names[k],phrase:s.match(re)[0],date:doc.date,url:doc.url}]:[]
 })
}
export function relative(m,e,prior,outlook){
 const d=m.durability||{},margins=d.margins||[],sales=d.revenue||[]
 const stable=margins.length>=3&&margins.every(finite)?Math.min(...margins)>=margins.at(-1)-.025:null
 const persistent=sales.length>=3&&sales.every(v=>v>0)?sales.slice(1).every((v,i)=>sales[i]>v):null
 const estimated=!finite(m.fcf)&&finite(d.estimatedFcf)
 const fcf=estimated?d.estimatedFcf:m.fcf
 const signals=(e.commercial||[]).filter(v=>names[v.kind]&&v.date<=m.day)
 const tr=transition({...m,fcf},prior,outlook)
 const valid=!!filing({symbol:m.s,day:m.day},m)&&!m.fin&&m.rev>0&&m.price>0&&!m.flags?.some(k=>k==='pe_inconsistent'||k==='foreign_filer')
 const values=[m.revY,m.revQ,m.om,m.longResearch?.roicProxy,finite(fcf)&&m.rev>0?fcf/m.rev:null,m.ps>0?-m.ps:null]
 const blocked=tr.risks.length>0
 const quality=stable===true&&persistent===true
 const eligible=valid&&!blocked&&values.filter(finite).length>=4&&finite(fcf)&&m.revY>0&&
 ((fcf>0&&m.ni>0)||tr.lossGrowth&&m.ps>0&&m.ps<=tr.ceiling)
 const flags=[...tr.risks]
 if(!valid)flags.push('דוח לא מתאים או לא עדכני')
 if(!finite(fcf))flags.push('תזרים חופשי חסר')
 if(!(m.revY>0))flags.push('אין צמיחה שנתית מאומתת')
 if(!eligible&&!flags.length)flags.push('רווחיות, מימון או כיסוי נתונים לא מספיקים')
 const text=[eligible?'עומדת בסף לדירוג ענפי':'מחוץ לדירוג',...flags,estimated?'אומדן תזרים מפעילות נמשכת בלבד':'',quality?'הכנסות עלו לאורך מספר שנים והמרווח הגולמי נשמר':'לא אומתה התמדה גם בהכנסות וגם במרווחים',
 signals.length?'סימנים בדיווח לבדיקה — '+signals.map(v=>v.name).join(', '):'לא אומתו סימנים ישירים בדיווח'].filter(Boolean).join(' · ')
 return {symbol:m.s,sector:m.sector,day:m.day,end:m.end,valid,eligible,values,stable,persistent,quality,estimated,fcf,signals,flags,text}
}
// Rank within a point-in-time peer set. Unknown values receive no credit.
// Qualitative fragments are shown for review but cannot raise a score.
export function rankSector(rows){
 const seen=new Set(),groups=new Map()
 for(const r of rows){
 if(!r.symbol||seen.has(r.symbol)||r.day!==rows[0].day||!r.sector)throw Error('invalid peer snapshot')
 seen.add(r.symbol)
 if(!groups.has(r.sector))groups.set(r.sector,[])
 groups.get(r.sector).push(r)
 }
 const all=[]
 for(const group of groups.values()){
 const peers=group.filter(r=>r.valid)
 const scored=group.map(r=>{
 const parts=r.values.map((x,i)=>{
 const a=peers.map(p=>p.values[i]).filter(finite)
 if(!r.valid||!finite(x)||a.length<3)return null
 return (a.filter(v=>v<x).length+.5*a.filter(v=>v===x).length)/a.length
 })
 const score=100*(parts.reduce((s,v)=>s+(v??0),0)+Number(r.stable===true)+Number(r.persistent===true))/8
 return {...r,score,parts}
 }).sort((a,b)=>b.score-a.score||a.symbol.localeCompare(b.symbol))
 let rank=0
 for(const r of scored){
 const qualified=r.eligible&&peers.length>=4&&r.parts.filter(finite).length>=4
 r.rank=qualified?++rank:null
 r.selected=qualified&&r.rank<=2&&r.score>=45
 all.push(r)
 }
 }
 return {rows:all,...allocate(all.filter(r=>r.selected))}
}
export function reviewThesis(first,last,now){
 if(!last)return {status:'ראשונה',reasons:[]}
 if(!first||first.symbol!==now.symbol||last.symbol!==now.symbol||last.day>=now.day)throw Error('thesis order')
 const reasons=[]
 if(!now.valid)reasons.push('אין דוח עדכני')
 if(last.selected!==now.selected)reasons.push(now.selected?'נכנסה לסל':'יצאה מהסל')
 if(first.quality&&!now.quality)reasons.push('התמדה לא אומתה מחדש')
 if(first.fcf>0&&finite(now.fcf)&&now.fcf<=0)reasons.push('אבד התזרים החיובי')
 if(finite(first.values[2])&&finite(now.values[2])&&now.values[2]<first.values[2]-.03)reasons.push('שחיקה של מעל 3 נקודות אחוז ברווחיות')
 return {status:now.end>last.end?'תקופת דיווח חדשה':'ללא תקופה חדשה',reasons}
}
