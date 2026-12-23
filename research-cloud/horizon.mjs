// Hypotheses from dated company releases. Each category counts only once.
export function drivers(text,doc,asOf){
 const age=(Date.parse(asOf)-Date.parse(doc.date))/86400000
 if(doc.form!=='8-K'||!(age>0&&age<=210))return []
 const patterns=[
 ['מוצר חדש',/\b(?:launched|introduced|unveiled|began shipping|received (?:FDA |regulatory )?approval|FDA approved|commercial launch of)\b/i],
 ['התרחבות',/\b(?:opened (?:over |approximately |more than )?[\d,]+ (?:net )?(?:new )?(?:stores|restaurants|locations)|entered (?:the |a )?new market|expanded (?:into|distribution|capacity)|international expansion)\b/i],
 ['טכנולוגיה',/\b(?:first[- ]in[- ]class|industry[- ]first|proprietary technology|patented technology|technology leadership|next[- ]generation|breakthrough therapy)\b/i]]
 const sentences=text.split(/[.!?]\s+/)
 return patterns.flatMap(([name,rx])=>{
 const sentence=sentences.find(s=>rx.test(s)&&!/(?:may not|not yet|failed to|has not|expected to|plans to|will be|risk factors|no assurance)/i.test(s))
 if(!sentence)return []
 const match=sentence.match(rx)
 return [{name,date:doc.date,url:doc.url,term:match[0]}]
 })
}
const clip=(n,a,b)=>Math.max(a,Math.min(b,n))
export function horizon(x,prior,evidence=[]){
 const {eps,price,g,latest,peerPE,fcf,ni}=x
 const seen=new Set()
 const signals=evidence.filter(e=>!seen.has(e.name)&&seen.add(e.name))
 const base={...prior,signals,originalRange:prior.range}
 if(prior.score==null||![eps,price,g,latest,fcf,ni].every(Number.isFinite)||eps<=0||ni<=0||price<=0)return {...base,side:0,verdict:'אין די נתונים',range:[],levels:[],score:null}
 const bonus=latest>0&&fcf>0?Math.min(2,signals.length):0
 const growth=clip(Math.round(100*(.5*clip(g,-.15,.25)+.3*clip(latest,-.15,.25)+.2*.05)+bonus),-5,20)
 const exit=clip(Math.round(0.5*(Number.isFinite(peerPE)?peerPE:20)+.5*(15+growth*.6)),12,30)
 const levels=[growth-6,growth,growth+5],exits=[exit-5,exit,exit+4]
 const range=levels.map((rate,i)=>eps*exits[i]*((100+rate)/110)**5)
 const fair=price<=range[1]||price<=range[1]*1.25&&bonus>0&&latest>=.08&&fcf/ni>=.8
 const factors=prior.factors.slice(0,4).map(f=>({...f}))
 factors.push({name:'תמחור גמיש',pass:fair,reason:fair?'עוברת את בדיקת התמחור':'המחיר חורג מסף השווי'})
 const count=factors.filter(f=>f.pass).length
 const strong=bonus>0&&latest>.05&&fcf>=ni*.8&&g>0
 const positive=!prior.capped&&latest>0&&fcf>0&&price<=range[2]&&count>=3&&(fair||strong&&count>=4)
 const side=positive?1:prior.side<0?-1:0
 const pro=factors.filter(f=>f.pass).map(f=>f.reason),con=factors.filter(f=>!f.pass).map(f=>f.reason)
 if(prior.capped)con.push('אירוע מהותי או החמצות של תחזית חסמו בחירה')
 if(price>range[2])con.push('המחיר מעל התרחיש האופטימי')
 if(latest<=0)con.push('אין צמיחה ברבעון האחרון')
 if(!con.length)con.push('ירידה בקצב הצמיחה או במכפיל תפגע בתזה')
 return {...base,bonus,range,levels,exits,factors,pro,con,score:count*20,side,verdict:side===1?'מועמדת לעקוף את המדד':side<0?'תזה זהירה':'המשך מעקב'}
}
export function quarterly(original,last,now){
 if(!(original.day<=last.day&&last.day<now.day)||original.symbol!==now.symbol||last.symbol!==now.symbol)throw Error('snapshot order')
 const delta=Number.isFinite(now.growth)&&Number.isFinite(last.growth)?now.growth-last.growth:null
 const cash=Number.isFinite(now.cash)&&Number.isFinite(last.cash)&&Math.sign(now.cash)!==Math.sign(last.cash)
 const gap=now.excess
 const alert=Number.isFinite(gap)&&(original.side===1?gap<-.10:gap>.10)
 const reasons=[delta!=null&&Math.abs(delta)>=.03?(delta>0?'האצה בצמיחה':'האטה בצמיחה'):'',cash?'התזרים החליף סימן':'',alert?(original.side===1?'פיגור מעל 10 נקודות אחוז':'יתרון מעל 10 נקודות אחוז ללא בחירה'):'',now.growth==null?'חסר דיווח בר השוואה':''].filter(Boolean)
 return {...now,alert,delta,reasons}
}

// Immutable per-day records in a dedicated private store. Relative return requires
// two total-return series on the same dates. Never substitute a raw price change.
export async function recordThesis(store,report,m,relative=null){
 const {symbol,day,outlook}=report
 if(!store||symbol!==m.s||day!==m.day||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!outlook)throw Error('snapshot')
 const root='horizon/v1/'+symbol+'/'
 const original=await store.get(root+'initial','json')
 const now={symbol,day,growth:m.revQ??null,cash:m.fcf??null,side:outlook.side,price:m.price,sourceDay:m.end,thesis:outlook,excess:null}
 if(!original){await store.put(root+'initial',JSON.stringify(now));return now}
 const quarter=d=>Number(d.slice(0,4))*4+Math.floor((Number(d.slice(5,7))-1)/3)
 const last=await store.get(root+'latest','json')||original
 if(quarter(day)<=quarter(last.day))return last
 if(relative?.symbol===symbol&&relative.start===original.day&&relative.end===day&&Number.isFinite(relative.excess))now.excess=relative.excess
 const key=root+'q'+quarter(day)
 const next=await store.get(key,'json')||quarterly(original,last,now)
 await store.put(key,JSON.stringify(next));await store.put(root+'latest',JSON.stringify(next))
 return next
}
