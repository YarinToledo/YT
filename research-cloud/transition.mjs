import {filing} from './changes.mjs'
const n=Number.isFinite
const pct=v=>n(v)?(100*v).toFixed(1)+'%':'לא ידוע'
// Apply identical accounting and solvency tests in the worker and in historical replays.
export function transition(m,prior,outlook){
 const h=m.resilience||{},l=m.longResearch||{}
 const valid=!!filing({symbol:m.s,day:m.day},m)&&!m.fin&&m.price>0&&m.rev>0&&
  !m.flags?.some(k=>['pe_inconsistent','foreign_filer'].includes(k))
 const cash=h.balanceDate===m.end&&n(h.cash)&&h.cash>=0?h.cash:null
 const runway=n(cash)&&m.fcf<0?12*cash/-m.fcf:null
 const netDebt=n(cash)&&n(m.debt)?m.debt-cash:null
 const risks=[]
 if(outlook.capped)risks.push('אירוע מהותי או החמצת תחזיות')
 if(n(runway)&&runway<12)risks.push('מזומן לפחות משנה בקצב הנוכחי')
 if(n(m.curRatio)&&m.curRatio<1&&m.fcf<0)risks.push('יחס שוטף מתחת לאחד ותזרים שלילי')
 if(n(netDebt)&&netDebt>0&&m.fcf<0&&m.ni<0)risks.push('חוב נטו עם הפסד ותזרים שלילי')
 if(n(h.shareChange)&&h.shareChange>.2)risks.push('גידול של יותר מ־20% במספר המניות')
 const omDelta=[m.om,l.previousMargin].every(n)?m.om-l.previousMargin:null
 const netDelta=[m.nm,h.previousNetMargin].every(n)?m.nm-h.previousNetMargin:null
 const cashFlip=n(h.previousFcf)&&h.previousFcf<=0&&m.fcf>0
 const accelerating=n(m.revY)&&n(m.revQ)&&m.revQ-m.revY>=.05
 const evidence=[omDelta>=.03,netDelta>=.03,cashFlip,accelerating].filter(Boolean).length
 const missing=['revY','revQ','ni','fcf','ps'].filter(k=>!n(m[k]))
 const operational=valid&&evidence>=2&&(cashFlip||omDelta>=.03)&&m.revQ>0
 const funded=m.fcf>=0&&n(m.fcf)||n(runway)&&runway>=24
 const lossGrowth=valid&&m.ni<0&&m.revY>=.20&&m.revQ>=.15&&m.gm>=.4&&
   (omDelta>=.015||cashFlip||m.fcf>0)&&funded
 const improving=operational&&m.ni>0&&m.fcf>0&&m.revY>0&&m.om>0
 // Sales multiples are a research screen only, never an EPS valuation for a loss-maker.
 const ceiling=lossGrowth?Math.min(12,4+15*m.revY):improving?Math.min(6,2+10*m.om):null
 const priced=n(ceiling)&&m.ps>0&&m.ps<=ceiling
 const eligible=valid&&!risks.length
 const selected=eligible&&(prior.selected||(!missing.length&&priced&&(lossGrowth||improving)))
 const route=!valid?'מידע לא מתאים':risks.length?'חסימת סיכון':prior.selected?'מודל הרווח':lossGrowth?'צמיחה בהפסד':improving?'שינוי עסקי':missing.length?'מידע חסר':'ללא בחירה'
 const reason=risks.length?risks.join(' · '):!valid?'אין בסיס תקף להשוואה':prior.selected?prior.status:missing.length?'חסר מידע לחישוב':n(ceiling)?'מכפיל מכירות '+m.ps.toFixed(2)+' מול תקרה '+ceiling.toFixed(2):'לא התקיימו תנאי הסינון'
 return {version:1,selected,route,reason,sector:m.sector,risks,missing,operational,lossGrowth,runway,netDebt,omDelta,netDelta,accelerating,cashFlip,ceiling,
 text:(selected?'עברה לסקירה. ':'לא עברה לסקירה. ')+route+' · '+reason+'. שינוי בשיעור הרווח התפעולי בנקודות אחוז — '+(n(omDelta)?(omDelta*100).toFixed(1):'לא זמין')+'. צמיחת מכירות ברבעון לעומת אשתקד — '+pct(m.revQ)+(n(runway)?'. מזומן לכ־'+runway.toFixed(1)+' חודשים לפי התזרים החופשי האחרון, לפני פירעון חוב.':'')}
}
// Equal sector budgets with redistribution only to sectors below both limits.
export function allocate(candidates){
 const seen=new Set(),groups=new Map()
 for(const {symbol,sector} of candidates){
  if(!symbol||seen.has(symbol))throw Error('duplicate or missing symbol')
  seen.add(symbol)
  const key=sector||'unknown'
  if(!groups.has(key))groups.set(key,[])
  groups.get(key).push(symbol)
 }
 const weights={},sectors=[]
 let cash=1
 const sorted=[...groups].sort((a,b)=>a[1].length-b[1].length)
 for(const [i,[sector,members]] of sorted.entries()){
  const weight=Math.min(cash/(sorted.length-i),.35,.20*members.length)
  for(const t of members)weights[t]=weight/members.length
  sectors.push({sector,weight});cash-=weight
 }
 return {weights,sectors,cash:Math.max(0,cash)}
}

// Batch only reports from one as-of date. No portfolio or broker access.
export function researchBasket(reports,legacy=false){
 const names=new Set(),candidates=[]
 for(const r of reports){
  if(!r.day||r.day!==reports[0].day||!/^[A-Z][A-Z0-9.-]{0,9}$/.test(r.symbol)||names.has(r.symbol))throw Error('invalid basket')
  names.add(r.symbol)
  if((legacy?r.longStudy:r.transition)?.selected)candidates.push({symbol:r.symbol,sector:r.transition.sector})
 }
 return {day:reports[0]?.day??null,...allocate(candidates)}
}
