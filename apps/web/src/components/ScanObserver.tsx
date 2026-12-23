import {useEffect,useState} from 'react'
import {supabase} from '../lib/data'
import {observe,cohort,type Feed,type Observation} from '../lib/scanObserver'
import type {Bar} from '../lib/indicators'
import {STRATEGY_TAG,type StrategyHit} from '../lib/strategyScan'
import './scanObserver.css'

const status:Record<Observation['outcome'],string>={
  waiting:'ממתין לסגירה',missing:'נתון חסר',review:'לסקירה בלבד','no-levels':'אין רמות מלאות',
  'no-entry':'ללא כניסה',gap:'פער פתיחה',uncertain:'סדר לא ידוע',target:'נגע ביעד',stop:'נגע בסטופ',open:'ללא הכרעה'
}
const pct=(v?:number|null)=> v==null?'—':(v>0?'+':'')+v.toFixed(2)+'%'
type Props={hits:StrategyHit[];bars:Map<string,Bar[]>;source:Feed;at:string|null;sample?:Observation[]}
export default function ScanObserver({hits,bars,source,at,sample}:Props){
  const [key,identify]=useState('')
  const [rows,setRows]=useState<Observation[]>(sample??[])
  const [enabled,toggle]=useState(false)
  const [error,fail]=useState(false)
  const [period,periodChange]=useState<'one'|'five'>('one')
  const [filter,select]=useState('')
  useEffect(()=>{
    if(sample||!supabase)return
    let alive=true
    void supabase.auth.getUser().then(({data})=>{
      if(!alive||!data.user)return
      const k='ttt-observer-v1-'+data.user.id
      try{
        const stored=JSON.parse(localStorage.getItem(k)??'[]')
        if(!Array.isArray(stored)||stored.some(r=>!r||!Object.prototype.hasOwnProperty.call(STRATEGY_TAG,r.strategy)||typeof r.symbol!=='string'||typeof r.date!=='string'))throw Error()
        setRows(stored);toggle(localStorage.getItem(k+'-enabled')==='1');identify(k)
      }catch{fail(true)}
    }).catch(()=>{if(alive)fail(true)})
    return ()=>{alive=false}
  },[sample])
  useEffect(()=>{
    if(!enabled||!key||!at||sample||!bars.size)return
    try{
      const saved=JSON.parse(localStorage.getItem(key)??'[]')
      const next=observe(saved,hits,bars,source,Date.now(),Date.parse(at))
      if(JSON.stringify(next)!==JSON.stringify(saved))localStorage.setItem(key,JSON.stringify(next))
      setRows(next);fail(false)
    }catch{fail(true)}
  },[enabled,key,at,sample,bars,source,hits])
  const filtered=rows.filter(r=>r.source===source&&(!filter||r.strategy===filter))
  const stats=cohort(filtered,period)
  const review=filtered.length-stats.total
  return <details dir="rtl" className="observer" open={sample?true:undefined}>
    <summary>מעקב אחרי הצעות הסורק <span>{sample?'הדגמה':enabled?'פעיל במכשיר':'מושהה'} · {source}</span></summary>
    <div className="obsContent">
      <div className="obsRow">
        <strong>{sample?'נתוני תרגול בלבד':'תיעוד מקומי בזמן פתיחת הסורק'}</strong>
        {!sample&&<button type="button" disabled={!key} aria-pressed={enabled} onClick={()=>{
          try{localStorage.setItem(key+'-enabled',enabled?'0':'1');toggle(!enabled)}catch{fail(true)}
        }}>{enabled?'השהיית המעקב':'הפעלת המעקב'}</button>}
      </div>
      {error&&<p role="alert">הגישה להיסטוריה המקומית נכשלה. לא ניתן לאמת שמירה.</p>}
      {!sample&&(!at||!Number.isFinite(Date.parse(at)))&&<p>אין סריקה עם זמן מקור תקין. המעקב ממתין.</p>}
      <div className="obsRow">
        <select aria-label="אסטרטגיה במעקב" value={filter} onChange={e=>select(e.target.value)}>
          <option value="">כל האסטרטגיות</option>
          {Object.entries(STRATEGY_TAG).map(([v,name])=><option key={v} value={v}>{name}</option>)}
        </select>
        <div>{(['one','five'] as const).map(p=><button type="button" key={p} aria-pressed={period===p} onClick={()=>periodChange(p)}>{p==='one'?'יום מסחר':'5 ימי מסחר'}</button>)}</div>
      </div>
      <div className="obsStats">
        <span>נמדדו מתוך המועמדות<b dir="ltr">{stats.count} / {stats.total}</b></span>
        <span>סיימו בעלייה<b>{stats.positive}</b></span>
        <span>שינוי ממוצע<b dir="ltr">{pct(stats.mean)}</b></span>
      </div>
      <p>השינוי נמדד מסגירת יום האיתות לסגירה הבאה או החמישית. הוא אינו תשואת עסקה. חסרות {stats.total-stats.count} תוצאות. עוד {review} הצעות תוך־יומיות מוצגות לסקירה בלבד.</p>
      {!filter&&stats.total>0&&<div>
        <strong>השוואה לפי אסטרטגיה</strong>
        <p>לחיצה על שורה מציגה את ההצעות שמאחורי הממוצע. מדגם קטן או חלקי עלול להטעות.</p>
        {Object.entries(STRATEGY_TAG).map(([id,label])=>{
          const group=cohort(filtered.filter(r=>r.strategy===id),period)
          return group.total>0?<button type="button" className="obsLine" style={{width:'100%',marginTop:6}} key={id} onClick={()=>select(id)}>
            <bdi>{label}</bdi><span>{group.count} מתוך {group.total}</span><bdi>{pct(group.mean)}</bdi>
          </button>:null
        })}
      </div>}
      <div className="obsList">{filtered.slice().reverse().map(r=><div key={r.key} className="obsLine">
        <span><strong>{r.symbol}</strong> · {STRATEGY_TAG[r.strategy]}<small>{r.date}</small></span>
        <span>{status[r.outcome]}<small>ביום הבא</small></span><bdi>{pct(r[period])}</bdi>
      </div>)}</div>
      {!filtered.length&&<p>טרם תועדו התאמות לבחירה הזו. הצעה חדשה נרשמת רק אחרי סגירת יום האיתות ולפני הפתיחה הבאה.</p>}
      <details><summary>איך המעקב עובד?</summary><p>כל התאמה נרשמת פעם אחת לכל מקור, נייר, אסטרטגיה ויום, גם אם לא בחרת אותה. הרמות הראשונות נשמרות. בדיקת יעד וסטופ מתייחסת ליום הבא בלבד. כשאי אפשר לקבוע את סדר האירועים מנר יומי התוצאה מסומנת בנפרד.</p>
      <p>המעקב מתעדכן בעת טעינת תוצאות בסורק במכשיר הזה. נייר שנעלם מהנתונים יישאר ללא מדידה עד לקבלת הנר החסר. אין שינוי אוטומטי בכללים ואין שליחת הוראות מסחר.</p></details>
    </div>
  </details>
}
