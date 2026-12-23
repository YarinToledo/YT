import {bands} from './v15.mjs'
const n=Number.isFinite
const pct=x=>n(x)?(100*x).toFixed(1)+'%':'חסר'
export function analyst16(m,v){
 const old=m.longResearch?.previousMargin
 const delta=n(old)&&n(m.om)?m.om-old:null
 const age=(Date.parse(m.day)-Date.parse(m.end))/86400000
 const valid=!!(m.filed&&m.filed<=m.day&&m.end<=m.filed&&age>=0&&age<=200&&m.cur==='USD'&&m.rev>0&&[m.revY,m.om,m.fcf].every(n))
 const stage=!valid?'חסר מידע':m.revY<-.1&&m.fcf<0?'נסיגה':m.om<0||m.fcf<=0?'פיתוח':m.revY>=.15?'צמיחה':'בשלות'
 const momentum=valid&&n(delta)&&delta>=.015&&m.revY>=.08&&(m.fcf>0||m.fcfY>0)
 const stable=valid&&m.revY>=.05&&m.fcf>0
 const phase=valid&&(stage==='צמיחה'&&m.om>=.05||stage==='בשלות'&&m.om>=.15&&m.revY>=.03||stage==='פיתוח'&&m.revY>=.25&&m.ocf>0)
 const signals={simple16:stable,trend16:stable||momentum,phase16:phase,all16:phase||momentum}
 const question=({'פיתוח':'האם הצמיחה תתורגם לתזרים חיובי לפני צורך בגיוס נוסף?',צמיחה:'האם המרווח נשמר כשההכנסות גדלות?',בשלות:'האם התזרים למניה גדל גם אחרי השקעות?',נסיגה:'האם יש מספיק נזילות עד להתייצבות המכירות?'})[stage]||'האם קיים דוח עדכני עם נתונים בני השוואה?'
 const band=bands(v)
 const gate=!valid?'נתונים חסרים':v.risk!=='clear'?'בדיקת סיכון':!(m.fcf>0&&m.om>0)?'נדרשים רווח תפעולי ותזרים חיובי':!band?'אין אומדן שווי':band.high<-.2?'מחיר גבוה מהתרחיש האופטימי':'עבר סינון'
 const thesis=[stage,signals.all16?'להעמיק במחקר':'אין איתות מחקר', 'צמיחת הכנסות '+pct(m.revY),'שינוי במרווח התפעולי בנקודות אחוז '+(n(delta)?(100*delta).toFixed(1):'חסר'), 'תזרים חופשי '+(n(m.fcf)?(m.fcf/1e6).toFixed(1)+' מיליון '+m.cur:'חסר'),question,gate].join(' · ')
 return {stage,valid,signals,gate,question,thesis,delta,revY:m.revY,om:m.om,fcf:m.fcf,end:m.end,filed:m.filed}
}
export function basket16(reports,key='all16'){
 if(!reports.length||new Set(reports.map(r=>r.symbol)).size!==reports.length||reports.some(r=>r.day!==reports[0].day||!r.v16))throw Error('invalid cohort')
 const actions={},weights={}
 for(const r of reports){
  const a=r.v16
  if(typeof a.signals[key]!=='boolean')throw Error('unknown signal')
  const watch=a.signals[key],held=watch&&a.gate==='עבר סינון'
  actions[r.symbol]={symbol:r.symbol,held,watch,reason:!watch?'ללא איתות':a.gate}
  if(held)weights[r.symbol]=1
 }
 const count=Object.keys(weights).length
 for(const t in weights)weights[t]=Math.min(.1,1/count)
 return {day:reports[0].day,mode:key,actions,weights,cash:Math.max(0,1-Object.values(weights).reduce((s,x)=>s+x,0))}
}
export function review16(row,outcome){
 if(!row.valid||!outcome?.valid||!(outcome.end>row.end)||Math.abs((Date.parse(outcome.end)-Date.parse(row.end))/86400000-365)>100)return null
 const success=outcome.revY>=.10&&outcome.om>=row.om&&outcome.fcf>0
 return {success,miss:success&&!row.signals.all16,reason:!success?'יעד עסקי לא הושג':row.signals.all16?row.gate:'מחוץ לסף המחקר'}
}
