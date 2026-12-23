import {watchDecision} from './policy.mjs'
import {allocate} from './transition.mjs'
import {filing} from './changes.mjs'
const n=Number.isFinite
export function resilience(m,r,d){
 const h=m.durability||{}, flags=[...d.threats]
 const current=!!filing({symbol:m.s,day:m.day},m)
 const match=current&&m.resilience?.balanceDate===m.end
 const age=(Date.parse(m.day)-Date.parse(h.annualEnd))/86400000
 const annual=current&&age>=0&&age<=460&&h.annualEnd<=m.end&&n(h.annualFcf)
 const fcf=n(m.fcf)?m.fcf:n(h.estimatedFcf)?h.estimatedFcf:annual?h.annualFcf:null
 const source=n(m.fcf)?'דיווח נוכחי':n(h.estimatedFcf)?'אומדן מפעילות נמשכת':annual?'שנתי בלבד עד '+h.annualEnd:'חסר'
 const stress=[]
 if(current){
 if(n(m.ocf)&&m.ocf<0)stress.push('תזרים תפעולי שלילי')
 if(n(m.nm)&&m.nm<0)stress.push('הפסד נקי')
 if(n(m.revY)&&m.revY<-.1)stress.push('ירידה בהכנסות מעל 10%')
 if(match&&n(m.curRatio)&&m.curRatio<1)stress.push('יחס שוטף נמוך מאחד')
 if(match&&n(m.cashDebt)&&m.cashDebt<.15)stress.push('מזומן נמוך מ־15% מהחוב')
 if(n(h.interestCover)&&h.interestCover<1)stress.push('הרווח התפעולי אינו מכסה ריבית')
 }
 const severe=stress.length>=3&&((n(m.ocf)&&m.ocf<0)||(n(h.interestCover)&&h.interestCover<1))
 if(severe)flags.push('מצוקה משולבת')
 const status=flags.length?'blocked':stress.length>=2?'review':!current||!n(r.fcf)?'unknown':'clear'
 const strong=status==='clear'&&r.valid&&r.eligible&&r.quality&&r.fcf>0&&m.revY>=.08&&m.om>=.1&&m.longResearch?.roicProxy>=.12&&m.ps>0&&m.ps<=8
 return {status,strong:!!strong,flags,stress,source,fcf,summary:[{blocked:'חסימת סיכון',review:'נדרשת בדיקת סיכון',unknown:'כיסוי חסר',clear:'ללא התרעה משולבת'}[status],...flags,...stress,'תזרים חופשי — '+source,strong?'התמדה בצמיחה וברווחיות':''].filter(Boolean).join(' · ')}
}
export function durableDecision(row,report,prev){
 const a=report.resilience
 const x=watchDecision(row,{threats:a.flags},prev)
 const fresh=!prev||row.end>prev.end
 x.qualityRun=a.strong?(prev?.qualityRun||0)+Number(fresh):0
 x.protectedUntil=a.strong?row.end:prev?.protectedUntil
 if(x.enter&&a.status!=='clear'){x.enter=false;x.reason='בדיקת סיכון לפני כניסה'}
 // A single extra weak report only for recently proven companies with positive cash flow.
 if(prev?.held&&!x.keep&&row.valid&&a.status==='clear'&&row.fcf>0&&x.weak===2&&
    Date.parse(row.end)-Date.parse(x.protectedUntil)<=220*86400000&&row.values[0]>=0){
    x.keep=x.held=true;x.reason='רבעון נוסף לבחינת התמדה'
 }
 x.priority=x.score+(x.qualityRun>=2?5:0)
 return x
}
export function durableCycle(c,reports,last){
 const actions=reports.map(r=>durableDecision(c.rows[r.symbol],r,last?.actions[r.symbol]))
 const chosen=actions.filter(a=>a.keep)
 for(const a of actions.filter(x=>x.enter).sort((a,b)=>b.priority-a.priority||a.symbol.localeCompare(b.symbol))){
 if(Object.values(c.rows).filter(r=>r.valid&&r.sector===a.sector).length<4||chosen.filter(x=>x.sector===a.sector).length>=2){a.reason='מגבלת ענף';continue}
 a.held=true;a.weak=0;a.reason='כניסה';chosen.push(a)
 }
 return {...allocate(chosen),actions:Object.fromEntries(actions.map(a=>[a.symbol,a]))}
}
