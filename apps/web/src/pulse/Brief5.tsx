import {useStore} from '../lib/store'
import {five} from '../lib/live5'
import {etDay} from '../lib/marketClock'
import {useNavigate} from 'react-router-dom'

export default function Brief5(){
 const {usage:u,risk5,briefs5,hasData,error}=useStore(),go=useNavigate()
 if(!five||!hasData||error)return null
 const locked=u.noCapital||u.dailyLocked||u.weeklyLocked||u.positionsFull
 const date=etDay(Date.now())
 return <section className="brief5" dir="rtl" data-risk={risk5}>
  <header><strong>הכנה ליום המסחר</strong><span>{risk5==='server'?'מגבלות הסיכון אומתו':risk5==='mismatch'?'פער בחישוב · נדרשת בדיקה':'סיכון בחישוב מקומי'}</span></header>
  <div className="brief5limits"><span>{locked?'מגבלה פעילה':'יתרת מגבלת הפסד יומית'} {!locked&&<bdi dir="ltr">${Math.max(0,u.dailyLimit-u.dailyLoss).toFixed(2)}</bdi>}</span>
  <span>סיכון פתוח <bdi dir="ltr">${u.openRisk.toFixed(2)}</bdi></span><button type="button" onClick={()=>go('/risk')}>לבדיקת הסיכון ←</button></div>
  {!briefs5.length&&<p>ממתינים לדוח הסריקה. תוכניות שמורות זמינות בהמשך.</p>}
  {briefs5.map(({source,summary:b})=>{
   const current=b.target===date, symbols=[...new Set(b.candidates.map(c=>c.symbol))]
   return <details key={source}>
    <summary><bdi>{source}</bdi> · {current?'היום':b.target>date?'לקראת':'ארכיון'} <bdi>{b.target}</bdi> · {symbols.length} ניירות לבדיקה</summary>
    <p>בסריקת <bdi>{b.day}</bdi> נמצאו {b.signals} איתותים. {b.review} לסקירה בלבד, {b.late} הגיעו באיחור. היסטוריה קצרה ב־{b.short} ניירות. רשומות שגויות {b.invalid}.</p>
    <div>{symbols.map(s=>current&&!locked&&risk5!=='mismatch'?<button type="button" key={s} onClick={()=>go('/plan?desk='+encodeURIComponent(s))}>{s} ← לתכנון</button>:<bdi key={s}>{s}　</bdi>)}</div>
    <small>סדר הבדיקה נקבע לפי מספר אסטרטגיות שונות שזיהו את הנייר. הרשימה מבוססת על תנאי הסורק. היא אינה מתעדת עסקאות שבוצעו.</small>
   </details>
  })}
 </section>
}
