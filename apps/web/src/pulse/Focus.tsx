import {useState} from 'react'
import {Link} from 'react-router-dom'
import {useStore} from '../lib/store'
import {tradePnl,tradeRisk} from '../lib/calc'
import {money,signedMoney} from '../lib/format'
import type {Trade} from '../lib/types'
import type {Book} from './book'
import Filter from './Filter'
import {insights,periods,type Entry} from './insights'

const names={plan:'לפני הכניסה',during:'במהלך העסקה',review:'סקירה',practice:'תרגול',research:'מחקר'}
const cash=(x:number|null)=>x==null?'—':signedMoney(x)
function Metric({label,value}:{label:string,value:string|number}){
 return <div><small>{label}</small><bdi>{value}</bdi></div>
}
function Records({rows}:{rows:Entry[]}){return <>{rows.map((e,i)=><div className="fxRecord" key={i}><small>{names[e.kind]} · {new Date(e.date).toLocaleString('he-IL')}　{e.grade}</small><strong>{e.snapshot}</strong><p>{e.text}</p>{e.outcome&&<p>{e.outcome}</p>}{e.lesson&&<p>לבדיקה הבאה · {e.lesson}</p>}</div>)}</>}
function Editor({t,book}:{t:Trade,book:Book}){
 const history=book.entries.filter(e=>e.trade===t.id)
 const kind=t.status==='CLOSED'?'review':t.status==='OPEN'?'during':'plan'
 const before=history.find(e=>e.kind==='plan'&&t.opened_at&&Date.parse(e.date)<=Date.parse(t.opened_at))
 const pnl=tradePnl(t)
 const [msg,set]=useState(''),[busy,lock]=useState(false)
 const risk=tradeRisk(t)
 return <form className="fxEditor" onSubmit={async e=>{
  e.preventDefault()
  const form=e.currentTarget,d=new FormData(form),get=(k:string)=>String(d.get(k)||'').trim()
  if(!get('text')||kind==='review'&&!get('lesson')){set('יש להשלים את השדות המסומנים');return}
  lock(true)
  try{
   await book.save({kind,trade:t.id,text:get('text'),outcome:get('outcome'),lesson:get('lesson'),grade:get('grade'),date:new Date().toISOString(),risk:t.stop_loss==null?undefined:risk,snapshot:[t.symbol,t.setup,t.direction,t.quantity+' × '+money(t.entry_price),'סטופ '+(t.stop_loss==null?'—':money(t.stop_loss)),'יעד '+(t.take_profit==null?'—':money(t.take_profit))].filter(Boolean).join(' · ')})
   form.reset();set('נשמר ביומן · אפשר לראות ברשומות למטה')
  }catch{set('השמירה נכשלה. הטקסט נשאר כאן לניסיון נוסף.')}finally{lock(false)}
 }}>
 <div className="fxRow"><Metric label="מחיר כניסה" value={money(t.entry_price)}/><Metric label="סיכון לפי הסטופ הרשום" value={t.stop_loss===null?'—':money(risk)}/><Metric label="תוצאה נטו" value={kind==='review'?cash(pnl):'—'}/><Metric label="סיכון לפני כניסה" value={before?.risk!=null?money(before.risk):'לא תועד'}/></div>
 {before?<p>{before.text} · {before.outcome} {pnl!=null&&pnl<0&&before.risk!=null&&kind==='review'?' · הפרש ההפסד מהסיכון שתועד '+cash(-pnl-before.risk):''}</p>:kind==='review'&&<small>הסטופ הנוכחי אינו מוכיח מה תוכנן לפני הכניסה. אין הסקה של הפרת כלל.</small>}
 {t.notes&&<details><summary>הערות העסקה המקוריות</summary><p>{t.notes}</p></details>}
 <div className="fxForm"><label>{kind==='review'?'מה קרה בפועל?':kind==='plan'?'מה נדרש לכניסה?':'מה השתנה?'} *<textarea name="text" required maxLength={600}/></label>
 <label>{kind==='review'?'מה אבדוק בפעם הבאה? *':kind==='plan'?'מה מבטל את התוכנית?':'איזו החלטה קיבלתי?'}<textarea name={kind==='review'?'lesson':'outcome'} required={kind==='review'} maxLength={600}/></label></div>
 {kind==='review'&&<div className="fxActions"><select name="grade" aria-label="עמידה בתוכנית"><option>אין מספיק תיעוד</option><option>פעלתי לפי התוכנית</option><option>חרגתי מהתוכנית</option></select><input name="outcome" maxLength={240} placeholder="סיבת הפער, אם ידועה" aria-label="סיבת הפער"/></div>}
 <div className="fxActions"><button disabled={busy||book.status!=='ready'}>שמירה ביומן</button><span role="status">{book.status==='offline'?'היומן אינו זמין לשמירה':msg}</span></div>
 <Records rows={history}/>
 </form>
}
function Journal({book}:{book:Book}){
 const {trades}=useStore(),a=insights(trades,book.entries)
 const options=[...trades.filter(t=>['PLANNED','OPEN'].includes(t.status)&&t.investment_horizon!=='LONG_TERM'),...a.closed]
 const [id,select]=useState(a.next?.id||options[0]?.id)
 const chosen=options.find(t=>t.id===id)||options[0]
 const [setup,filter]=useState('')
 const subset=options.filter(t=>!setup||t.setup===setup)
 return <><div className="fxTitle"><h2>תכנון מול ביצוע</h2><small>{a.closed.length-a.pending} מתוך {a.closed.length} נסקרו ביומן החדש</small></div>
 <div className="fxActions"><select aria-label="שיטת מסחר" value={setup} onChange={e=>{filter(e.target.value);select(options.find(t=>!e.target.value||t.setup===e.target.value)?.id||'')}}><option value="">כל השיטות</option>{[...new Set(options.map(t=>t.setup))].map(x=>x&&<option key={x}>{x}</option>)}</select>
 <select aria-label="בחירת עסקה" value={chosen?.id} onChange={e=>select(e.target.value)}>{subset.map(t=><option key={t.id} value={t.id}>{t.symbol} · {t.setup} · {(t.closed_at||t.opened_at||t.created_at).slice(0,10)} · {t.status==='CLOSED'?cash(tradePnl(t)):t.status==='OPEN'?'פתוחה':'בתכנון'}</option>)}</select></div>
 {chosen&&<Editor key={chosen.id} t={chosen} book={book}/>}
 <details><summary>ספר דוגמאות · {subset.length} עסקאות בשיטה שנבחרה</summary>{subset.map(t=><div key={t.id}><button onClick={()=>select(t.id)}>{t.symbol} · {t.setup} · {t.status==='CLOSED'?cash(tradePnl(t)):t.status}</button><Records rows={book.entries.filter(e=>e.trade===t.id)}/></div>)}</details>
 <details><summary>תרגולים ומחקר שנשמרו בנפרד</summary><Records rows={book.entries.filter(e=>!e.trade)}/></details></>
}
export default function Focus({book,path}:{book:Book,path:string}){
 const {trades,usage,hasData,error}=useStore()
 const a=insights(trades,book.entries)
 const [slip,set]=useState(''),[qty,quantity]=useState(''),[query,search]=useState('')
 if(!hasData||error)return null
 const risk=['/plan','/today','/risk'].includes(path)
 const stats=['/analytics','/forward-test'].includes(path)
 const scan=path==='/opportunities'
 if(!risk&&!stats&&!scan&&path!=='/journal')return null
 const weeks=periods(a.closed,book.entries)
 const tags=[...new Set(a.closed.map(t=>t.setup).filter(Boolean))]
 const samples=a.closed.filter(t=>!query||t.setup===query)
 const remain=Math.max(0,usage.dailyLimit-usage.dailyLoss)
 return <section dir="rtl" className="fxPanel">
 {path==='/journal'&&<Journal book={book}/>}
 {scan&&<Filter/>}
 {risk&&<><div className="fxTitle"><h2>{usage.weeklyLocked?'מגבלה שבועית פעילה':usage.dailyLocked?'מגבלה יומית פעילה':'לפני פעולה'}</h2><Link to="/journal">תיעוד תוכנית ←</Link></div><div className="fxRow"><Metric label="יתרת מגבלת הפסד יומית" value={money(remain)}/><Metric label="סיכון פתוח" value={money(usage.openRisk)}/><Metric label="מסגרת לעסקה" value={money(usage.riskPerTrade)}/><Metric label={usage.weeklyLocked?"הפסד שבועי מול מגבלה":"יתרת מגבלה שבועית"} value={usage.weeklyLocked?money(usage.weeklyLoss)+' / '+money(usage.weeklyLimit):money(Math.max(0,usage.weeklyLimit-usage.weeklyLoss))}/></div>
 {usage.weeklyLocked&&<p>המגבלה השבועית גוברת על היתרה היומית. <Link to="/analytics">לניתוח התוצאות</Link> · <Link to="/journal">סקירת עסקה</Link></p>}
 <details><summary>מה קורה אם הביצוע גרוע מהמתוכנן?</summary><p>מגבלת ההפסד מבוססת על תוצאות ממומשות. חשיפה פתוחה מוצגת בנפרד. אפשר להמתין גם אם נשארה מסגרת.</p><div className="fxActions"><input type="number" min="0" placeholder="כמות" aria-label="כמות" value={qty} onChange={e=>quantity(e.target.value)}/><input type="number" min="0" step="any" placeholder="פער בדולר ליחידה" aria-label="פער בדולר ליחידה" value={slip} onChange={e=>set(e.target.value)}/><b>תוספת להפסד · {+qty>0&&slip!==''&&+slip>=0?money(+qty*+slip):'—'}</b></div></details></>}
 {stats&&<><div className="fxTitle"><h2>מה השפיע על התוצאה?</h2><Link to="/journal">לסקירת עסקה ←</Link></div><div className="fxRow"><Metric label="רווח ממוצע" value={cash(a.avgWin)}/><Metric label="הפסד ממוצע" value={cash(a.avgLoss)}/><Metric label="ההפסד הגדול" value={a.worst?cash(a.worst):'—'}/><Metric label="נטו בלעדיו" value={a.worst?cash(a.net-a.worst):'—'}/></div><small>בדיקת רגישות בלבד · {a.closed.length} עסקאות מסחר סגורות בכל התקופות · {a.pending} ללא סקירה חדשה</small></>}
 {stats&&<details><summary>ארבעה שבועות · תכנון, סקירות וחריגות</summary><div className="fxRow">{weeks.map((week,i)=><div key={i}><b>{i===0?'7 ימים אחרונים':'לפני '+i+' שבועות'}</b><p>{week.total?week.total+' סגורות · '+week.planned+' תוכננו מראש · '+week.reviewed+' נסקרו · '+week.deviations+' חריגות מדווחות':'אין עסקאות בתקופה'}</p></div>)}</div><small>חלונות של שבעה ימים לפי זמן סגירה. חסר תיעוד אינו מעיד על עמידה בכללים.</small></details>}
 {(scan||stats)&&<details><summary>התוצאות שלי לפי שיטה · היסטוריית מסחר</summary><div className="fxActions"><select aria-label="סינון לפי שיטה" value={query} onChange={e=>search(e.target.value)}><option value="">כל השיטות</option>{tags.map(t=><option key={t}>{t}</option>)}</select><b>{samples.length} עסקאות · {cash(samples.reduce((v,t)=>v+(tradePnl(t)||0),0))}</b><small>מדגם תיאורי בלבד · אין דירוג או תחזית</small></div></details>}
 </section>
}
