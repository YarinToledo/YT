import {observation18,update18} from './v18.mjs'
import {analyst17} from './v17.mjs'
import {analyst16} from './v16.mjs'
import {bands} from './v15.mjs'
import {enrich141} from './v141.mjs'
import {analyze14} from './v14.mjs'
import {outlook13} from './v13.mjs'
import {resilience} from './durable.mjs'
import {observation} from './policy.mjs'
import {development} from './patient.mjs'
import {relative} from './relative.mjs'
import {transition} from './transition.mjs'
import {longStudy} from './longStudy.mjs'
import {discover} from './discovery.mjs'
import {horizon} from './horizon.mjs'
import {winners} from './winners.mjs'
import {review} from './review.mjs'
import {synthesis} from './adaptive.mjs'
import {topics} from './core.mjs'
export function research(x,e,inputs={}){
 const {symbol,m,peers:p}=x
 if(!m||m.s!==symbol||e.symbol!==symbol||e.day!==m.day)throw Error('mismatch')
 const {growth=8,rate=10,exit=20}=inputs
 if(![growth,rate,exit].every(Number.isFinite)||growth< -50||growth>60||rate<1||rate>35||exit<1||exit>90)throw Error('inputs')
 const rows=topics.map(([id,title])=>({id,title,partial:true,text:'אין מספיק נתונים מאומתים לשאלה זו.',refs:[],source:'TTT · '+m.day}))
 const links=e.docs.map(d=>[d.form+' · '+d.date,d.url])
 const num=Number.isFinite,percent=v=>(v*100).toFixed(1)+'%',usd=v=>'$'+(v/1e9).toFixed(2)+' מיליארד'
 const valid=m.cur==='USD'&&['ttm','fy'].includes(m.basis)&&Date.parse(m.day)>=Date.parse(m.end)&&Date.parse(m.day)-Date.parse(m.end)<=200*86400000
 function set(i,text,source='TTT',refs=[],partial=false){
  Object.assign(rows[i],{text,source:source+' · '+m.day,refs,partial})
 }
 const filing=links.slice(0,1)
 const us=['Nasdaq','NYSE','NYSE American','Cboe BZX'].includes(e.exchange)
 if(num(m.cap)&&m.cur==='USD')set(0,(us?e.exchange:'הבורסה לא אומתה')+' · שווי שוק '+usd(m.cap)+'. '+(m.cap>3e8?'מעל סף הגודל.':'אינו מעל הסף.'),'SEC · TTT',[['SEC',e.sec]],!us)
 if(valid&&[m.revY,m.fcfY].every(num))set(1,'צמיחת הכנסות '+percent(m.revY)+' ושינוי של '+percent(m.fcfY)+' בתזרים החופשי. '+(m.revY>0&&m.fcfY<0?'ההכנסות עולות והתזרים יורד. כדאי לבדוק אם ההשקעות יתחילו להניב מזומנים.':'מבחן להמשך הוא שמירה על צמיחה ותזרים חיובי יחד.')+' נושאים שמופיעים בדוח לבדיקה נוספת — '+(e.risks?.join(', ')||'לא אותרו')+'.','TTT · SEC',filing,!e.risks?.length)
 let range=[]
 if(valid&&num(m.eps)&&m.eps>0&&num(m.price)&&m.price>0){
  const calc=g=>m.eps*exit*((100+g)/(100+rate))**5
  range=[growth-5,growth,growth+5].map(g=>[g,+calc(g).toFixed(2)])
  const v=calc(growth)
  set(2,'בתרחיש שהוגדר השווי הוא $'+v.toFixed(2)+' לעומת $'+m.price+' בסגירה. הפער הוא '+percent(v/m.price-1)+'. '+(v>=1.4*m.price?'עובר':'אינו עובר')+' את סף 40%. השווי תלוי בהנחות שהוזנו.','תרחיש לחמש שנים · TTT',filing)
 }
 if(valid&&num(m.revY)&&num(m.nm)&&!num(m.fcfY))set(1,'צמיחת הכנסות '+percent(m.revY)+' ורווח נקי בשיעור '+percent(m.nm)+'. בדוח מוזכרים '+(e.risks?.join(', ')||'גורמי סיכון')+'. בדוק אם הצמיחה ברווח מתורגמת למזומן. לא אומת שיעור השינוי בתזרים החופשי.','SEC · TTT',filing,!e.risks?.length)
 if(e.est){
  const {year,count,eps:[a,b,c]}=e.est
  set(3,(count>=5&&c>b&&b>a?'כן. ':'הסף אינו מתקיים. ')+count+' אנליסטים בטבלת התחזית לשנת '+year+'. רווח מתואם למניה בשנה הקודמת $'+a+', הצפי ל־'+year+' הוא $'+b+' ול־'+(year+1)+' הוא $'+c+'. אין לערבב עם הרווח החשבונאי במודל.','Stock Analysis',[['תחזיות',e.base]])
 }
 if(valid&&[m.rev,m.revY,m.nm,m.ocf,m.debt].every(num))set(4,(m.basis==='fy'?'בשנת הכספים עד ':'ב־12 חודשים עד ')+m.end+' הכנסות של '+usd(m.rev)+' עם שינוי שנתי של '+percent(m.revY)+'. שיעור הרווח הנקי '+percent(m.nm)+'. תזרים מפעילות '+usd(m.ocf)+', תזרים חופשי '+(num(m.fcf)?usd(m.fcf):'לא זמין')+' וחוב '+usd(m.debt)+'.','TTT · SEC',filing)
 if(valid&&p?.n>=5&&[m.revY,m.nm,p.growth,p.nm].every(num)){
  const note=' במדגם '+p.n+' ניירות בענף '+m.sector+' עם עדכון בשבעת הימים האחרונים או ביום הבדיקה. תקופות הדיווח עשויות להשתנות.'
  set(5,'צמיחה '+percent(m.revY)+' מול חציון '+percent(p.growth)+'. שיעור רווח נקי '+percent(m.nm)+' מול '+percent(p.nm)+'.'+note)
  if([m.pe,p.pe].every(v=>num(v)&&v>0))set(6,'מכפיל היסטורי '+m.pe.toFixed(1)+' מול חציון חיובי '+p.pe.toFixed(1)+'. צמיחת ההכנסות '+(m.revY>p.growth?'מעל':m.revY===p.growth?'בגובה':'מתחת ל')+' חציון הענף.'+note)
 }
 const ratings=[e.rating,e.second].flatMap((r,i)=>r?[[i?'MarketBeat':'S&P Global',r,i?e.mb:e.base]]:[])
 if(e.finviz?.day===m.day&&e.finviz.price===m.price)ratings.push(['Finviz',e.finviz,e.finviz.url])
 if(ratings.length)set(7,ratings.map(([site,r])=>site+' · '+r.rating+' ('+r.count+' אנליסטים)'+(site==='Finviz'?' כולל דירוגים קודמים':'')).join('\n')+'\nמדגמי הסקרים עשויים לחפוף. אין לחבר את מספרי האנליסטים.','סקרי אנליסטים',ratings.map(([name,,url])=>[name,url]),ratings.length<2)
 const views=e.reviews
 set(8,'נמצאו '+views.length+' סקירות עם טיעונים אפשריים. אין אימות מלא לשתי סקירות בכל צד.\n'+views.map(v=>v.author+' · '+v.reason).join('\n'),'The Motley Fool',views.map(v=>[v.author,v.url]),true)
 const sides=['support','risk'].map(side=>views.filter(v=>v.side===side).slice(0,2))
 const selected=sides.flat()
 if(selected.length===4&&new Set(selected.map(v=>v.author)).size===4&&new Set(selected.map(v=>v.url)).size===4){
  const label=['בעד','סיכונים']
  set(8,sides.map((list,i)=>label[i]+'\n'+list.map(v=>v.author+' · '+v.reason).join('\n')).join('\n\n')+'\n\nסיווג אוטומטי של טיעונים מארבעה כותבים באתר אחד. ייתכן שכותב מציג גם עמדה הפוכה באותה סקירה.','The Motley Fool',selected.map(v=>[v.author+' · '+v.date,v.url]))
 }
 const prices=[...(x.prices||[])].reverse(),s=prices.map(v=>+v[1])
 if(s.length===21&&prices.at(-1)[0]===m.day&&s.at(-1)===m.price&&s.every((v,i)=>num(v)&&v>0&&(!i||prices[i][0]>prices[i-1][0]))&&Date.parse(m.day)-Date.parse(prices[0][0])<=36*86400000){
  set(9,'השינוי ב־20 ימי מסחר '+percent(m.price/s[0]-1)+'. סגירה $'+m.price+' מול ממוצע 20 סגירות של $'+(s.slice(1).reduce((a,b)=>a+b)/20).toFixed(2)+'. ללא דיבידנדים.','TTT · מחירי סגירה')
  rows[9].series=s
 }
 set(10,(e.outlook?'אותר אזכור בנושא '+e.outlook.subject+' בדיווח מ־'+e.outlook.date+'. ':'')+'לא אומתו יחד מדד, טווח ותקופת יעד. תחזיות אנליסטים אינן תחזית הנהלה.','SEC',links,true)
 if(e.pay?.length)set(11,'מסמך ההצבעה מזכיר '+e.pay.join(', ')+'. כדי להעריך התאמה לבעלי המניות יש לבדוק את משקל כל יעד ואת הביצוע בפועל.','SEC',links.filter(([k])=>k.includes('DEF')),true)
 if(e.call)set(10,e.call.text+' יש לבדוק את הנתון מול התוצאה באותה תקופה ובאותן יחידות.','תמליל שיחת משקיעים · '+e.call.date,[['תמליל מלא',e.call.url],...links.filter(([name])=>name.includes('8-K'))])
 if(e.guidance&&!e.target){
  const g=e.guidance
  const period=g.period?'רבעון '+g.period+' בשנת '+g.year:'שנת הכספים '+g.year
  const metric=g.metric==='net sales'?'מכירות נטו':'הכנסות'
  const unit=g.unit==='million'?'מיליון':'מיליארד'
  set(10,'תחזית ההנהלה ל'+period+' היא '+metric+' של '+g.lo+' עד '+g.hi+' '+unit+' דולר. יש להשוות לדוח בפועל באותה תקופה ובאותן יחידות.','SEC · '+g.date,[['דיווח החברה',g.url]])
 }
 if(e.target){
  const g=e.target
  set(10,'לרבעון '+g.q+' של שנת הכספים '+g.fy+' ההנהלה צופה הכנסות של '+g.revenue+' מיליארד דולר עם סטייה של עד '+g.delta+'% לכל כיוון. טווח מחושב של '+(g.revenue*(1-g.delta/100)).toFixed(2)+' עד '+(g.revenue*(1+g.delta/100)).toFixed(2)+' מיליארד דולר. יש להשוות לדיווח בפועל באותה תקופה.','SEC · '+g.date,[['תחזית החברה',g.url]])
 }
 if(e.incentive){
  const b=e.incentive
  set(11,'מסמך התגמול מצביע על תלות של תגמול מנייתי בתשואה הכוללת לבעלי המניות ביחס '+(b.benchmark?'למדד S&P '+b.benchmark:'לקבוצת הייחוס')+(b.threeYear?' לאורך שלוש שנים':'')+'. זה יוצר תמריץ לעקוף את קבוצת הייחוס. כדאי לבדוק בנפרד אם גם התשואה המוחלטת והתזרים למניה השתפרו.','SEC · '+b.date,links.filter(([k])=>k.includes('DEF')))
 }
 if(valid&&num(m.eps)&&m.eps<=0){
  for(const i of [2,6]){
   rows[i].na=true
   rows[i].text='הרווח המדולל למניה הוא $'+m.eps+'. מכפיל רווח אינו מתאים להערכה במצב זה. נדרש מודל חלופי המבוסס על תזרים או על מכירות ושולי רווח.'
  }
 }
 if(rows[4].partial&&valid){
  const fields=[['הכנסות',m.rev,usd],['צמיחה',m.revY,percent],['שיעור רווח נקי',m.nm,percent],['תזרים מפעילות',m.ocf,usd],['תזרים חופשי',m.fcf,usd],['חוב',m.debt,usd]]
  set(4,fields.map(([name,value,format])=>name+' '+(num(value)?format(value):'לא אומת')).join(' · '),'SEC · TTT',filing,true)
 }
 if(rows[4].text.includes('לא זמין'))rows[4].partial=true
 if(rows[1].text.includes('לא אומת שיעור'))rows[1].partial=true
 if(rows[9].partial)rows[9].text='לא אומתה סדרה של 21 סגירות התואמת לתאריך ולמחיר הבסיס.'
 if(rows[3].partial)rows[3].text='לא נמצאו שתי תחזיות רווח מתואמות רצופות עם מספר האנליסטים ותאריך מתאים.'
 if(rows[7].partial)rows[7].text+=' לא אומתו שני מקורות דירוג.'
 const adaptive=synthesis({g:m.revY,margin:m.om,fcf:m.fcf,ni:m.ni,pe:m.pe,price:m.price,eps:m.eps,latest:m.revQ,financial:m.fin,valid})
 const experimental=review({g:m.revY,latest:m.revQ,price:m.price,ni:m.ni,rv:m.rev,fcf:m.fcf,peer:p?.n>=3?p.growth:null,financial:m.fin,valid},adaptive)
 const signals={g:m.revY,latest:m.revQ,peer:p?.n>=3?p.growth:null,ni:m.ni,rv:m.rev,fcf:m.fcf,pe:m.pe,peerPE:p?.n>=3?p.pe:null,price:m.price,margin:m.om,old:m.previousOperatingMargin,roic:m.roic,events:e.eventFlags||[],pay:e.pay||[],calls:e.calls||[],valid,financial:m.fin}
 const candidate=winners(signals,experimental)
 const outlook=horizon({eps:m.eps,price:m.price,g:m.revY,latest:m.revQ,peerPE:p?.n>=3?p.pe:null,fcf:m.fcf,ni:m.ni},candidate,e.drivers||[])
 const discovery=discover(signals,outlook)
 const study=longStudy(m,p,e,outlook)
 const comparison=relative(m,e,study,outlook)
 const signalReview=development(m,comparison,e,study)
 const safety=resilience(m,comparison,signalReview)
 const v13=outlook13(m,comparison,safety)
 const v14=enrich141(m,e,comparison,analyze14(m,e,comparison,study,safety,v13))
 const v16=analyst16(m,v14)
 const v17=analyst17(m,e,p,v14,v16)
 return {v18:observation18(m,v16,v17,v14),v17,v16,v14,v13,resilience:safety,watch:observation(comparison,signalReview),development:signalReview,relative:comparison,transition:transition(m,study,outlook),longStudy:study,discovery,rows,range,adaptive,experimental,candidate,outlook,summary:rows[2].text,day:m.day,symbol}
}
export function respond(report,q){
 if(report.v18&&/תחקיר מחקר|מה פספס|בדיעבד/.test(q))return report.history18?.outcome||'אין עדיין זוג דוחות שנתי בר השוואה בגרסה זו'
 if(report.v18&&/V18|מחקר מתמשך|התזה המקורית|מה השתנה בתזה|שווי מתעדכן|מחקר עסקי|מחיר למעקב|בחינה חוזרת/i.test(q)){
  const r=report.history18||update18(report.v18)
  return (report.history18?'':'אין גישה להיסטוריה כרגע · ')+r.text
 }
 if(report.v17){
  const z=report.v17
  if(/V17|תזת מחקר|מחקר עסקי/i.test(q))return z.thesis
  if(/תזה נגדית|מה עלול להשתבש/.test(q))return z.bear
  if(/יתרון תחרותי|נתח שוק|שימור לקוחות/.test(q))return z.competition
  if(/הבטחות|עמידה ביעדים/.test(q))return z.management
  if(/בחינה חוזרת|מחיר למעקב/.test(q))return z.price
 }
 if(report.v16&&/תחקיר מחקר|מה פספס|בדיעבד/.test(q)){
  const h=report.v17?report.review17:report.review16
  return h?[h.day,h.prior,h.miss?'הסוכן פספס שיפור עסקי':h.reason].join(' · '):'עדיין אין שתי תצפיות שנתיות בנות השוואה'
 }
 if(report.v16&&/V16|מחקר עסקי|שלב.*חיי|התפתחות עסקית|מה לבדוק בדוח הבא/i.test(q))return report.v16.thesis
 const exact=report.rows.find(r=>r.title===q.trim())
 if(exact)return exact.text
 if(report.v14){
  const v=report.v14
  if(/טווח שווי|תרחישי שווי|V15/i.test(q)){
   const b=bands(v)
   return (b?'פערי שווי משוערים מול המחיר בתרחיש חלש, בסיס וחזק '+[b.low,b.base,b.high].map(z=>(100*z).toFixed(1)+'%').join(' / '):'חסר בסיס לטווח שווי')+' · '+(v.extension?.discover?'אות צמיחה למעקב בלבד':'אין אות צמיחה')+' · '+v.finance
  }
  if(v.extension&&/תזרים.*למניה|השקעה מחדש/.test(q))return v.extension.cashText
  if(/מה לבדוק|מסקנת מחקר|סיכום מחקר|V14/i.test(q))return v.summary
  if(/שווי הוגן|מה המחיר דורש|צמיחה משתמעת/.test(q))return v.price
  if(/הקצאת הון|עמידה ביעדי|איכות ההנהלה/.test(q))return v.management
  if(/יתרון תחרותי/.test(q))return v.moat
  if(/חדלות פירעון|סימני מצוקה|פשיטת רגל|יכולת החזר/.test(q))return v.finance
  if(/החזקה|כלל יציאה|בסל/.test(q))return report.membership?'בסל המחקר · '+report.membership.reason+' · משקל '+(100*report.membership.weight).toFixed(2)+'%':'ממתין להשלמת קבוצת ההשוואה לאותו תאריך. טרם נקבע משקל בסל המחקר.'
 }
 if(report.v13&&/המשך החזקה|למה להחזיק|הארכת החזקה/.test(q))return [report.longReview?.discipline?.reason??'אין החלטת החזקה מתועדת',report.v13.summary,'ארכה עקב ירידה בדירוג מותנית בתזרים חיובי, הכנסות שאינן יורדות והיעדר התרעה.'].join(' · ')
 if(report.v13&&/מנצחת|סימני צמיחה|צמיחה מוקדמת|איכות החברה|סימני מצוקה|חדלות פירעון|פשיטת רגל|חסימת סיכון/.test(q))return report.v13.summary+' · '+(report.watch?.label||'')+' · איתותים מוקדמים למעקב בלבד. '+(report.longReview?.discipline?.reason||'')
 if(report.resilience&&/חדלות פירעון|פשיטת רגל|סימני מצוקה|יכולת החזר|התמדה בצמיחה/.test(q))return report.resilience.summary
 if(report.development&&/החזקה|כלל יציאה|יתרון תחרותי|מה אמרה ההנהלה|צמיחה מוקדמת|מצב מעקב/.test(q))return [report.longReview?.watch?.label??report.watch?.label,"צמיחה מוקדמת מיועדת למעקב בלבד. האיתות אינו משנה ניקוד, כניסה או יציאה.",report.development.summary,report.longReview?.discipline?.reason,...report.development.evidence.map(v=>v.topic+' ('+v.date+') — '+v.review+' · '+v.url)].filter(Boolean).join('\n')
 if(report.relative&&/יתרון תחרותי|תמחור מול|שימור לקוחות|דירוג ענפי|תזרים מפעילות נמשכת/.test(q))return report.relative.text
 if(report.transition&&/שינוי עסקי|צמיחה בהפסד|סיכון נזילות|קצב שריפת|מודל הצמיחה/.test(q))return report.transition.text
 if(report.longStudy&&/תזה נגדית|מה יפריך|תמחור הפוך|מה המחיר מגלם|מחקר מעמיק/.test(q))return report.longStudy.explanation
 if(/למה.*(מעקב|רשימ)|מועמדת למחקר/.test(q)&&report.discovery)return [report.discovery.included?'נכללה ברשימת המחקר.':'מחוץ לרשימת המחקר.',report.discovery.reason,report.discovery.caution].filter(Boolean).join(' ')
 if(/מה השתנה|מה התחדש|לעומת הדוח הקודם|מאז הדוח|שינוי בתזה/.test(q))return report.changes?.text||'אין היסטוריית דוחות זמינה להשוואה.'
 if(/מה חסר|פערי מידע|מה לא אומת/.test(q)){
  const missing=report.rows.filter(x=>x.partial).map(x=>x.title)
  return missing.length?'עדיין נדרש אימות בנושאים הבאים — '+missing.join(' · '):'אין שאלות שסומנו כחלקיות בבדיקה האחרונה.'
 }
 if(/מה יפריך|מה יכול להפיל|מה יבטל|מה עלול לפגוע בתזה/.test(q)){
  const risks=report.outlook?.con
  return report.outlook?.score!=null&&risks?.length?'נקודות לבדיקה בתזה — '+risks.slice(0,3).join(' · '):'אין די נתונים לתזה מבוססת.'
 }
 return topics.flatMap((t,i)=>t[2].test(q)?[report.rows[i].text]:[]).slice(0,3).join('\n\n')||'אין במקורות תשובה מהימנה לשאלה הזו.'
}
