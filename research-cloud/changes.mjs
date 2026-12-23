// Compare published reporting periods. A change of calendar quarter or price alone
// must never count as a new filing. All writes are confined to scheduled refreshes.
const date=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
const finite=x=>Number.isFinite(x)?x:null
const points=x=>(100*x).toFixed(1)
export function filing(report,m){
 const {symbol,day}=report
 if(!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)||symbol!==m.s||day!==m.day||
  ![day,m.filed,m.end].every(date)||m.end>m.filed||m.filed>day||
  Date.parse(day)-Date.parse(m.end)>200*86400000||!['ttm','fy'].includes(m.basis)||m.cur!=='USD')return null
 return {symbol,day,end:m.end,filed:m.filed,basis:m.basis,growth:finite(m.revQ),margin:finite(m.om),cash:finite(m.fcf)}
}
export function compare(previous,current){
 if(!current)return {status:'unverified',text:'חסר דוח עדכני עם תאריכים ובסיס חישוב מאומתים.'}
 if(!previous)return {status:'baseline',text:'דוח ראשון למעקב. אין עדיין תקופת השוואה.'}
 if(previous.symbol!==current.symbol||previous.basis!==current.basis||previous.end>=current.end||
    previous.day>current.day||previous.filed>current.filed||![previous.end,previous.day,previous.filed].every(date))
    return {status:'incomparable',text:'אין שתי תקופות שניתן להשוות על אותו בסיס.'}
 const notes=[],gaps=[]
 for(const [key,label] of [['growth','קצב צמיחת ההכנסות הרבעוני'],['margin','שולי הרווח התפעולי']]){
  const a=previous[key],b=current[key]
  if(![a,b].every(Number.isFinite)){gaps.push(label);continue}
  if(Math.abs(b-a)>=.03-1e-10)notes.push(label+' עבר מ־'+points(a)+'% ל־'+points(b)+'%')
 }
 if(![previous.cash,current.cash].every(Number.isFinite))gaps.push('תזרים חופשי')
 else if((previous.cash<0)!==(current.cash<0))notes.push(current.cash<0?'התזרים החופשי הפך לשלילי':'התזרים החופשי יצא מתחום שלילי')
 const text=notes.length?notes.join('. '):gaps.length?'אין די נתונים להשוואה מלאה':'לא נחצה סף הבדיקה במדדים שנבדקו'
 return {status:notes.length?'review':gaps.length?'partial':'stable',from:previous.end,to:current.end,notes,gaps,
  text:previous.end+' ← '+current.end+' · '+text+'.'+(gaps.length?' חסר מידע על '+gaps.join(', ')+'.':'')}
}
export async function monitor(store,report,m,save=false){
 const now=filing(report,m)
 if(!now)return compare(null,null)
 if(!store)return {status:'offline',text:'היסטוריית הדוחות אינה מחוברת.'}
 const key='filings/v1/'+now.symbol+'/'+now.basis
 const prior=await store.get(key,'json')
 if(prior?.latest && (prior.latest.end>now.end||prior.latest.day>now.day||prior.latest.filed>now.filed||prior.latest.symbol!==now.symbol))
   return {status:'outdated',text:'קיים דוח חדש יותר. הנתונים הישנים לא החליפו אותו.'}
 const same=prior?.latest?.end===now.end
 const before=same?prior.previous:prior?.latest
 const result=compare(before,now)
 if(save&&(!same||now.filed>prior.latest.filed)){
   await store.put(key,JSON.stringify({latest:now,previous:before??null}))
 }
 return result
}
