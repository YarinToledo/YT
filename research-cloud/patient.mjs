import {allocate} from './transition.mjs'
const n=Number.isFinite
// Qualitative evidence is for review, never grant points for a keyword.
export function statements(text,doc,day){
 const age=(Date.parse(day)-Date.parse(doc.date))/86400000
 if(!['10-K','8-K'].includes(doc.form)||!(age>=0&&age<=(doc.form==='10-K'?400:180))||!doc.url.startsWith('https://www.sec.gov/Archives/'))return []
 const rules=[
 ['שימור והכנסה חוזרת',/customer retention|renewal rates?|recurring revenues?|subscription revenues?/i],
 ['מחירים ומרווחים',/pricing actions|higher (?:average )?selling prices|pricing power|price increases?|price realization/i],
 ['מעמד בשוק',/market share|switching costs|proprietary technology|barriers to entry/i],
 ['ריכוז לקוחות',/largest customers?|single customer|customer concentration/i],
 ['דברי הנהלה',/chief executive officer|(?:said|stated|commented|added) [^.!?]{1,60}(?:CEO|president)/i]]
 const sentences=text.split(/(?<=[.!?])\s+(?=[A-Z"“])/)
 return rules.flatMap(([topic,re])=>{
 const s=sentences.find(z=>z.length>45&&z.length<620&&re.test(z)&&!/(table of contents|forward.looking statements|signature page)/i.test(z))
 if(!s)return []
 const risk=/decreas|declin|loss of|unable|advers|pressure|risk|may |could /i.test(s)
 return [{topic,review:risk?'סיכון או הסתייגות':'אזכור לבדיקה',excerpt:s,date:doc.date,form:doc.form,url:doc.url}]
 })
}
export function development(m,relative,e){
 const [y,q,om]=relative.values
 const delta=n(om)&&n(m.longResearch?.previousMargin)?om-m.longResearch.previousMargin:null
 const accelerating=n(q)&&n(y)&&q>=.15&&q>=y+.04
 const funded=relative.fcf>0||(n(relative.fcf)&&relative.fcf<0&&m.resilience?.balanceDate===m.end&&m.resilience.cash>=-2*relative.fcf)
 const early=!!(relative.valid&&n(y)&&y>=.08&&accelerating&&delta>=.02&&funded&&m.gm>=.30&&m.ps>0&&m.ps<=8)
 const threats=relative.flags.filter(x=>/מזומן|חוב נטו|יחס שוטף|אירוע מהותי|מספר המניות/.test(x))
 const evidence=e.statements||[]
 const paired=relative.quality&&evidence.some(a=>a.form==='10-K'&&evidence.some(b=>b.form==='8-K'&&a.topic===b.topic&&a.topic!=='דברי הנהלה'))
 return {early,complete:!!(relative.valid&&[y,q,delta,relative.fcf,m.gm,m.ps].every(n)&&m.ps>0&&(relative.fcf>=0||m.resilience?.balanceDate===m.end&&n(m.resilience?.cash))),delta,threats,evidence,paired,summary:[early?'האצה עם שיפור במרווח ומימון':'לא אומתו כל תנאי הצמיחה המוקדמת',paired?'נושא משותף לשני דיווחים לצד התמדה פיננסית':'אין אישוש כפול ליתרון תחרותי',...new Set(evidence.map(x=>x.topic)),...threats].join(' · ')}
}
export function decision(row,d,prev){
 if(prev&&(row.symbol!==prev.symbol||row.day<=prev.day))throw Error('unordered observations')
 const eligible=(row.eligible||d.early)&&row.valid&&!d.threats.length&&row.parts.filter(n).length>=4
 const score=row.score+(d.early?7:0)
 const weakness=!eligible||score<37||row.values[0]<0||row.fcf<=0
 const fresh=!prev||row.end>prev.end
 const count=!weakness?0:(prev?.weak||0)+Number(fresh)
 const held=!!prev?.held
 const immediate=!row.valid||d.threats.length>0
 const keep=held&&!immediate&&count<2
 const enter=!held&&eligible&&score>=45
 return {symbol:row.symbol,sector:row.sector,day:row.day,end:row.end,score,weak:count,keep,enter,early:d.early,held:keep,
 reason:immediate?(d.threats[0]||'מידע לא תקף'):held?keep?weakness?'חולשה במעקב':'התזה נשמרה':'שני דוחות חלשים':enter?'מועמדת':'מחוץ לסף'}
}
export function patientCycle(c,reports,last){
 const by=new Map(reports.map(r=>[r.symbol,r.development]))
 const actions=Object.values(c.rows).map(r=>decision(r,by.get(r.symbol),last?.actions?.[r.symbol]))
 const chosen=actions.filter(a=>a.keep)
 for(const a of actions.filter(a=>a.enter).sort((a,b)=>b.score-a.score||a.symbol.localeCompare(b.symbol))){
 const group=Object.values(c.rows).filter(r=>r.sector===a.sector&&r.valid)
 if(group.length<4||chosen.filter(x=>x.sector===a.sector).length>=2){a.reason='מגבלת ענף';continue}
 a.held=true;a.weak=0;a.reason=a.early?'כניסה מוקדמת':'כניסה';chosen.push(a)
 }
 return {...allocate(chosen),actions:Object.fromEntries(actions.map(a=>[a.symbol,a]))}
}
// Self-financing fills. Solve Vafter = Vbefore - cost * sum(abs(target - prior)).
export function simulate(days,prices,book,key,fee=.001,rebalance=true){
 if(!(fee>=0&&fee<=.05)||book[0]?.entry!==days[0]||book.some((b,i)=>b.day>=b.entry||!days.includes(b.entry)||(i&&b.entry<=book[i-1].entry)))throw Error('bad inputs')
 let holdings={},cash=1,top=1,dd=0,idx=0,traded=0,trades=0,paid=0
 const path=[]
 const get=(t,d)=>{const p=prices[t]?.[d];if(!n(p)||p<=0)throw Error('bad quote '+t+' '+d);return p}
 for(const [j,day] of days.entries()){
 if(j&&day<=days[j-1])throw Error('date order')
 const old=Object.fromEntries(Object.entries(holdings).map(([t,v])=>[t,v*get(t,day)]))
 let value=cash+Object.values(old).reduce((a,b)=>a+b,0)
 const roll=day===book[idx]?.entry,exit=j===days.length-1
 if(exit||roll&&(rebalance||idx===0)){
 const w=exit?{}:book[idx][key].weights
 const sum=Object.values(w).reduce((a,b)=>a+b,0)
 if(sum>1+1e-8||Object.values(w).some(v=>!n(v)||v<0))throw Error('weight')
 const names=[...new Set([...Object.keys(old),...Object.keys(w)])]
 const change=(t,v)=>Math.abs((w[t]||0)*v-(old[t]||0))
 const total=v=>names.reduce((a,t)=>a+change(t,v),0)
 let net=value
 for(let k=0;k<15;k++)net=value-fee*total(net)
 paid+=value-net;traded+=total(net)/value;trades+=names.filter(t=>change(t,net)>1e-8).length
 cash=net*(1-sum);holdings=Object.fromEntries(Object.keys(w).map(t=>[t,net*w[t]/get(t,day)]));value=net
 }
 if(roll)idx++
 top=Math.max(top,value);dd=Math.min(dd,value/top-1)
 if(roll||exit)path.push({day,ret:value-1})
 }
 return {ret:cash-1,dd,traded,trades,paid,path}
}
