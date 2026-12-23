import {useStore} from '../lib/store'
import {etDay} from '../lib/marketClock'

export default function Workspace51({id,go}:{id:number;go:(n:number)=>void}){
 const {summary51:s,briefs5,hasData,error}=useStore()
 if(!s||!hasData||error)return null
 const {stats:t}=s
 const today=etDay(Date.now())
 const current=briefs5.filter(b=>b.summary.target===today)
 const symbols=[...new Set(current.flatMap(b=>b.summary.candidates.map(c=>c.symbol)))]
 const sample=t.expectancy==null?'אין מדגם':('$'+t.expectancy.toFixed(2))
 const review=s.overRisk+s.missingRisk
 if(id===1)return <div className="summary51" style={{gridTemplateColumns:"repeat(2,minmax(0,1fr))"}} aria-label="סיכום מסחר">
  <button onClick={()=>go(31)}>יומן מסחר<b>{review?review+' לבדיקת סיכון':t.closed+' סגורות'}</b></button>
  <button onClick={()=>go(17)}>ממוצע לעסקה ({t.closed})<bdi dir="ltr">{sample}</bdi></button>
 </div>
 const journal=[31,32,33,34,35,37].includes(id)
 const scan=[27,28,30].includes(id)
 const title=journal?'בדיקת סיכון ביומן':scan?'סיכום הסריקות':id===13?'משקל ההחזקות לטווח ארוך':id===23?'תוצאות היסטוריות לפי אסטרטגיה':id===29?'שינוי בין שני שערי סגירה':id===24?'דוחות מחקר שמורים':''
 if(!title)return null
 return <details key={id} className="detail51">
  <summary>{title} · {journal?review+' לבדיקה':scan?(current.length?symbols.length+' ניירות להיום':briefs5.length?'אין דוח להיום':'ממתינים לדוח'):'הצגת פירוט'}</summary>
  {journal&&<><p>מתוך {t.closed} עסקאות מסחר עם תוצאה ידועה, ב־{s.overRisk} ההפסד כולל עמלות עבר את מרחק הסטופ הרשום כפול הכמות. ב־{s.missingRisk} לא ניתן לחשב סיכון.</p>
  <p>{s.missingRisk?'כדאי לבדוק תחילה את הסטופים החסרים.':s.overRisk?'כדאי להשוות בין הסטופ הרשום, מחיר הביצוע והעמלות.':'לא נמצאה חריגה לפי הסטופים הרשומים.'} הסטופ עשוי להשתנות במהלך העסקה.</p>
  <button onClick={()=>go(id===31?17:31)}>{id===31?'לניתוח הביצועים':'לפתיחת היומן'} ←</button></>}
  {scan&&<>{briefs5.length===0&&'טרם התקבל דוח'}{briefs5.map(({source,summary:b})=><div key={source}>
  <b>{source} · {b.day} · {b.signals} איתותים</b>
  <p>{[...new Set(b.candidates.map(c=>c.symbol))].join(' · ')||'אין מועמדים'}</p>
  {b.strategies?.map(r=><p key={r.id}><bdi>{r.id}</bdi> · {r.count} איתותים · {r.targets} יעד · {r.stops} סטופ</p>)}
  </div>)}<p>תוצאות מדומות. יתר האיתותים כוללים מקרים שטרם הוכרעו.</p><button onClick={()=>go(18)}>לתוכנית היום ←</button></>}
  {id===13&&<>{s.weights.map(w=><p key={w.symbol}><bdi>{w.symbol}　{w.pct}%</bdi></p>)}<p>{s.weights.length?'מתוך ההחזקות הארוכות המסווגות לטווח ארוך, ללא מזומן.':'אין מספיק נתוני סגירה או החזקות מסווגות.'}</p></>}
  {id===23&&<>{s.forward.map(x=><p key={x.strategy}><bdi>{x.strategy}　{x.mean_r}R</bdi> בממוצע · {x.n} תוצאות עד {x.last_day}</p>)}<p>{s.forward.length?'לפני עלויות, רק תוכניות מדומות שמולאו ונסגרו עד 20R בערך מוחלט.':'אין תוצאות שמורות מתאימות.'}</p></>}
  {id===29&&(s.watch.length?s.watch.map(w=><p key={w.symbol}><bdi>{w.symbol}　{w.move==null?'חסרים שערים':w.move+'%　'+w.day}</bdi></p>):'הרשימה ריקה')}
  {id===24&&(s.research.length?s.research.map(r=><p key={r.ticker}><bdi>{r.ticker}</bdi> · {r.reports} דוחות · האחרון מ־{r.latest.slice(0,10)}</p>):'אין דוחות זמינים בסיכום')}
 </details>
}
