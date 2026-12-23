import {useStore} from '../lib/store'
import {estimate6} from '../lib/estimate6'

export default function Learning6({id}:{id:number}){
 const {summary51,hasData,error}=useStore()
 const data=summary51?.learning
 if(!hasData||error||!data||![28,30,17,38].includes(id))return null
 if(id===17||id===38)return <details className="detail51 learn6" open={id===38}>
 <summary>סיכום חודשי · מסחר בלבד</summary>
 <p>עד 12 חודשים עם עסקאות סגורות לפי מועד היציאה, אחרי עמלות. השקעות לטווח ארוך מוצגות בנפרד.</p>
 {data.months.map(m=><div className="line6" key={m.period}><bdi>{m.period}</bdi><span>{m.n} עסקאות</span><bdi dir="ltr">{m.net.toLocaleString('en-US',{style:'currency',currency:'USD'})}</bdi></div>)}
 {!data.months.length&&<p>אין עסקאות סגורות עם מחיר יציאה.</p>}</details>
 const rows=data.signals
 const n=rows.reduce((t,r)=>t+r.n,0),resolved=rows.reduce((t,r)=>t+r.targets+r.stops,0)
 return <details className="detail51 learn6" open={id===30}>
 <summary>מה למד הסורק? · {resolved} מתוך {n} איתותים עם תוצאה ברורה</summary>
 <p>90 ימים אחרונים · כל מקור נמדד בנפרד. אותו נייר עשוי להופיע בשניהם. ספירת יעד וסטופ מבוססת על תרחישי הסורק בלבד.</p>
 {rows.map(r=>{
 const estimate=estimate6(r)
 return <div className="line6" key={r.feed+r.strategy}><bdi>{r.feed} · {r.strategy}</bdi><span>יעד {r.targets} · סטופ {r.stops} · מחוץ לחישוב {r.n-r.targets-r.stops}</span><small>{estimate===null?'אין די תוצאות':estimate+'% יעד משוער'}</small></div>
 })}
 {!rows.length&&<p>אין דוחות זמינים בתקופה זו.</p>}
 <p>האומדן כולל רק יעד או סטופ חד־משמעיים בדוחות תקינים שהגיעו בזמן. מוצג אחרי 30 הכרעות בחמישה ימים לפחות, בתוספת תצפית אחת לכל צד למיתון התנודות. אין כאן חישוב רווחיות או שינוי אוטומטי של כללי המסחר.</p>
 </details>
}
