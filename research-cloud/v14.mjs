import {basket18} from './v18.mjs'
import {modes15,bands,discovery,extraSlot,size15} from './v15.mjs'
import {rankSector} from './relative.mjs'
import {decision131} from './v131.mjs'
import {allocate} from './transition.mjs'
const n=Number.isFinite, bounded=x=>Math.min(1,Math.max(-1,x))
const pct=x=>n(x)?(x*100).toFixed(1)+'%':'חסר'
export function analyze14(m,e,r,study,safety,v13){
 const h=m.longResearch||{}, d=h.dilution,roic=h.roicProxy
 const calls=(e.calls||[]).filter(x=>x.date<x.verifiedOn&&x.verifiedOn<=m.day&&[x.low,x.high,x.actual].every(n)&&x.high>=x.low&&x.low>0&&x.url?.startsWith('https://www.sec.gov/Archives/'))
 const misses=calls.filter(x=>x.actual<x.low).length
 const conversion=m.ni>0&&n(m.fcf)?m.fcf/m.ni:null
 const financed=m.fcf>0&&n(m.buyback)?m.buyback/m.fcf:null
 const stewardship=[n(roic)?bounded((roic-.1)/.1):null,n(d)?bounded(-d/.05):null,n(financed)&&financed>1?-1:null,calls.length>=2?1-2*misses/calls.length:null].filter(n)
 const capital=stewardship.length>=2?stewardship.reduce((s,x)=>s+x,0)/stewardship.length:null
 const reit=/נדלן|נדל״ן|real estate|reit/i.test(m.sector||'')
 const scenario=reit?null:study.scenarios?.[1]
 const fair=r.valid&&scenario?.value>0&&m.price>0?scenario.value:null
 const gap=fair?fair/m.price-1:null
 const low=fair?study.scenarios[0].value:null
 const cash=m.end&&m.resilience?.balanceDate===m.end?m.resilience?.cash:null
 const flags=safety.flags.filter(x=>!x.includes('מספר המניות'))
 const dilutionOnly=safety.flags.length>0&&!flags.length
 const runway=n(cash)&&cash>=0&&m.fcf<0?12*cash/-m.fcf:null
 const interest=m.durability?.interestCover
 if(r.valid&&m.ocf<0&&n(interest)&&interest<1&&n(m.curRatio)&&m.curRatio<1&&!flags.length)flags.push('תזרים שלילי ומחסור בנזילות לכיסוי ריבית')
 // Incomplete data must never clear an observed liquidity warning.
 const risk=flags.length?'blocked':v13.risk==='review'||(dilutionOnly&&safety.stress.length>=2)?'review':!r.valid||!n(r.fcf)?'unknown':dilutionOnly?'clear':v13.risk
 const label={blocked:'חסימת סיכון',review:'נדרשת בדיקה',clear:'אין התרעה משולבת',unknown:'חסר מידע'}[risk]
 const finance=[label,...flags,...safety.stress,dilutionOnly?'דילול נבדק בנפרד':null,n(runway)?'חודשי מזומן בקצב התזרים הנוכחי '+runway.toFixed(1):null,'יש לאמת את פירעונות החוב לשנה הקרובה'].filter(Boolean).join(' · ')
 const price=fair?'שווי בסיס משוער $'+fair.toFixed(2)+' מול $'+m.price.toFixed(2)+' · תרחיש חלש $'+low.toFixed(2)+' · צמיחת רווח שנתית משתמעת '+pct(study.implied)+' בהנחת תשואה של 10% לחמש שנים':reit?'נדרשים נתוני תזרים מותאמים לנדל״ן. מכפיל רווח לא שימש לתמחור':'אין בסיס אמין לטווח שווי'
 const management='תשואה משוערת על ההון המושקע '+pct(roic)+' · דילול '+pct(d)+' · רכישות עצמיות ביחס לתזרים '+pct(financed)+' · '+(calls.length?misses+' החמצות של הגבול התחתון מתוך '+calls.length+' יעדי הכנסות מאומתים':'אין היסטוריית יעדים מאומתת')
 const moat=r.persistent&&r.stable?'הכנסות עלו והמרווח הגולמי נשמר. יש לאמת כוח תמחור ושימור לקוחות':'לא הוכחה התמדה בהכנסות ובמרווחים'
 const focus=risk!=='clear'?'בדיקת מימון':!fair?'השלמת נתוני שווי':gap<0?'המחיר מעל תרחיש הבסיס':'מועמדת להעמקת מחקר'
 return {risk,flags,gap,low,fair,capital,conversion,roic,finance,price,management,moat,focus,confirmed:calls.length,
 summary:[focus,price,management,moat,finance].join('\n')}
}
export function packet(r){
 const {symbol,day,relative,resilience,v13,v14,v16,v17}=r
 return {symbol,day,relative,resilience,v13,v14,v16,v17}
}
// A single issuer can be reviewed, but only a complete cohort can allocate weights.
export function decide14(reports,last,mode='full'){
 if(!['base','rank','value','management','risk','full','discover141','price141','management141','cash141','all141',...modes15].includes(mode)||!reports.length)throw Error('invalid batch')
 const active=modes15.includes(mode), add=k=>mode==='all15'||mode===k+'15'
 const enabled=k=>active||mode==='full'||mode.endsWith('141')||mode===k
 const day=reports[0].day
 if(last&&(day<=last.day||last.mode!==mode))throw Error('invalid prior')
 if(reports.some(r=>r.day!==day||r.relative.day!==day||r.relative.symbol!==r.symbol||!r.relative.sector))throw Error('inconsistent cohort')
 const ranked=rankSector(reports.map(r=>r.relative).sort((a,b)=>a.symbol.localeCompare(b.symbol)))
 const by=new Map(reports.map(r=>[r.symbol,r]))
 const actions=ranked.rows.map(row=>{
  const r=by.get(row.symbol),v=r.v14,prior=last?.actions[row.symbol]
  const adjusted=enabled('risk')?{...r,v13:{...r.v13,risk:v.risk},resilience:{...r.resilience,flags:v.flags,status:v.risk}}:r
  const a=decision131(row,adjusted,prior)
  if(enabled('rank')&&n(row.score)){
   const quality=[row.parts[0],row.parts[2],row.parts[3],row.parts[4],n(v.conversion)?Math.min(1,Math.max(0,v.conversion)):null].filter(n)
   if(quality.length>=3)a.priority=100*quality.reduce((s,x)=>s+x,0)/quality.length
  }
  const use=k=>(active&&!(k==='discover'&&add('split')))||mode==='all141'||mode===k+'141'
  const d=v.extension
  if(use('discover')&&d?.discover&&!prior?.held&&row.valid&&v.risk==='clear'&&row.score>=35&&row.parts.filter(n).length>=4){
   a.enter=true;a.priority+=6
  }
  if(use('management')&&n(d?.managementScore))a.priority+=10*d.managementScore
  if(use('cash')&&n(d?.cashScore))a.priority+=10*d.cashScore
  const band=bands(v)
  if(active){
   a.watch15=discovery(row,v)
   a.band15=band
   a.quality15=!!(row.valid&&row.score>=55&&row.fcf>0&&v.risk==='clear'&&row.eligible)
   a.caution15=v.risk!=='clear'||row.fcf<=0||r.resilience.stress?.length>0
   a.coverage15=([v.capital,d?.cashScore,d?.managementScore,band?.base,...row.parts].filter(n).length)/(4+row.parts.length)
   if(add('sector')&&a.quality15&&!prior?.held&&row.rank===3)a.enter=true
  }
  const gap=add('range')?band?.base:use('price')&&d?d.gap:v.gap
  if(enabled('value')&&n(gap)){
   a.priority+=20*bounded(gap)
   if(a.enter&&(add("range")?band.high<-.2:gap<-.2)){a.enter=false;a.reason=add('range')?'מחיר מעל הטווח האופטימי ביותר מ־25%':'המחיר גבוה מתרחיש הבסיס ביותר מ־25%'}
  }
  if(enabled('management')&&n(v.capital))a.priority+=10*v.capital
  if(enabled('risk')&&v.risk!=='clear'){if(!a.held)a.reason=v.finance.split(' · ')[0];a.enter=false;if(v.risk==='blocked'){a.held=a.keep=false;a.reason=v.flags[0]}}
  return a
 })
 const chosen=actions.filter(a=>a.keep)
 for(const a of actions.filter(x=>x.enter).sort((a,b)=>b.priority-a.priority||a.symbol.localeCompare(b.symbol))){
  if(ranked.rows.filter(r=>r.valid&&r.sector===a.sector).length<4||chosen.filter(x=>x.sector===a.sector).length>=2&&!extraSlot(a,chosen.filter(x=>x.sector===a.sector),add("sector"))){a.reason='מגבלת ענף';continue}
  a.held=true;a.weak=0;a.reason='כניסה';chosen.push(a)
 }
 const basket=allocate(chosen)
 return {day,mode,...(add("size")?size15(basket,chosen):basket),actions:Object.fromEntries(actions.map(a=>[a.symbol,a]))}
}
export function membership(snapshot,symbol){
 const a=snapshot?.actions[symbol]
 return a?{...a,weight:snapshot.weights[symbol]??0}:null
}
export async function record14(store,universe,report){
 const tickers=[...new Set(universe)].sort(),day=report.day
 if(!store||!tickers.includes(report.symbol)||!report.relative.sector||!report.v14)return null
 const key='study18/latest',previous=await store.get(key,'json')
 if(previous?.day>=day)return previous.day===day?previous:null
 const root='study18/'+day+'/'
 await store.put(root+report.symbol,JSON.stringify(packet(report)),{expirationTtl:172800})
 const batch=[]
 for(const t of tickers){
  const r=t===report.symbol?packet(report):await store.get(root+t,'json')
  if(!r||r.symbol!==t||r.day!==day)return null
  batch.push(r)
 }
 const next=basket18(batch)
 await store.put(key,JSON.stringify(next))
 return next
}
