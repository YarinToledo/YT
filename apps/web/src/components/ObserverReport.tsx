import {useState,useEffect} from 'react'
import {supabase} from '../lib/data'
import {STRATEGY_TAG} from '../lib/strategyScan'
import {cohort,type Feed,type Observation} from '../lib/scanObserver'
import './observerReport.css'

type Row=Observation & {regime:string;volumeRatio:number|null;trigger?:string;spy1?:number;spy5?:number;late:boolean}
export type Report={records:Row[];scans:number;invalid:number}
const pct=(v?:number|null)=>v==null?'—':(v>0?'+':'')+v.toFixed(2)+'%'
const fixed=(v:number)=>v.toLocaleString('en-US',{maximumFractionDigits:2})
const names:Record<string,string>={up:'SPY בעלייה',down:'SPY בירידה',flat:'ללא שינוי',unknown:'חסר מדד'}
const labels:Record<Row['outcome'],string>={waiting:'ממתין לסגירה',review:'סקירה בדיעבד',missing:'חסר נר',gap:'פתיחה מעל הכניסה',open:'ללא הכרעה',target:'נגיעה ביעד',stop:'נגיעה בסטופ','no-entry':'לא הופעלה כניסה','no-levels':'ללא רמות מלאות',uncertain:'סדר לא ידוע'}
const strategies=Object.entries(STRATEGY_TAG)
export function CloudReport({source}:{source:Feed}){
 const [report,set]=useState<Report|null>(null)
 const [failed,error]=useState(false)
 const [stamp,update]=useState('')
 useEffect(()=>{
  if(!supabase||import.meta.env.VITE_OBSERVER_CLOUD!=='1')return
  const db=supabase
  let alive=true
  async function read(){
   let req=db.from('observer_reports').select('report,updated_at').order('day',{ascending:false}).limit(30)
   req=source==='FMP'?req.neq('scope','IBKR'):req.eq('scope','IBKR')
   const {data,error:problem}=await req
   if(!alive)return
   if(problem||!data){error(true);return}
   const reports=data.map(d=>d.report as Report)
   const records=reports.flatMap(r=>r.records)
   if(records.some(r=>!r||r.source!==source||!Object.prototype.hasOwnProperty.call(STRATEGY_TAG,r.strategy))){error(true);return}
   set({records,scans:reports.reduce((s,r)=>s+r.scans,0),invalid:reports.reduce((s,r)=>s+r.invalid,0)})
   update(data.map(d=>String(d.updated_at)).sort().pop()??'');error(false)
  }
  const sync=()=>{if(!document.hidden)void read().catch(()=>{if(alive)error(true)})}
  sync()
  const id=setInterval(sync,300000)
  document.addEventListener('visibilitychange',sync)
  return ()=>{alive=false;clearInterval(id);document.removeEventListener('visibilitychange',sync)}
 },[source])
 if(import.meta.env.VITE_OBSERVER_CLOUD!=='1'||!supabase)return null
 return <details dir="rtl" className="cloudObserver"><summary>מעקב בענן · {source} · {failed?'שגיאת עדכון':report?report.records.length+' התאמות':'טוען'}</summary>
 {failed&&<p role="alert">העדכון נכשל. הנתונים המוצגים עשויים להיות ישנים.</p>}
 {report&&<><p>עד 30 ימי סריקה אחרונים {stamp?'· עדכון אחרון '+new Date(stamp).toLocaleString('he-IL'):''}</p><ObserverReport data={report} source={source}/></>}
 </details>
}

export function ObserverReport({data,source}:{data:Report;source:Feed}){
 const [days,period]=useState<'one'|'five'>('one')
 const [strategy,choose]=useState(''),[trend,market]=useState(''),[volume,vol]=useState(''),[time,hour]=useState('')
 const [tab,show]=useState('all'),[search,find]=useState('')
 const rows=data.records.filter(r=>(!strategy||r.strategy===strategy)&&(!trend||r.regime===trend)&&
  (!volume||(r.volumeRatio!=null&&(volume==='low'?r.volumeRatio<2:volume==='mid'?r.volumeRatio>=2&&r.volumeRatio<5:r.volumeRatio>=5)))&&
  (!time||(time==='none'?!r.trigger:r.trigger?.startsWith(time))))
 const summary=cohort(rows,days),spy=days==='one'?'spy1':'spy5'
 const pairs=rows.filter(r=>r[days]!=null&&r[spy]!=null)
 const spread=pairs.length?pairs.reduce((t,r)=>t+r[days]!-r[spy]!,0)/pairs.length:null
 const dates=[...new Set(data.records.map(r=>r.date))].sort()
 const pending=rows.filter(r=>r.outcome==='waiting').length
 const missing=rows.filter(r=>r.outcome==='missing').length
 const scope=rows.filter(r=>tab==='all'||(tab==='review'?r.outcome==='review':tab==='done'?r[days]!=null:r.outcome!=='review'&&r[days]==null))
 const list=scope.filter(r=>r.symbol.includes(search.trim().toUpperCase())).sort((a,b)=>b.date.localeCompare(a.date)||a.symbol.localeCompare(b.symbol))
 const select=(value:string,set:(v:string)=>void,label:string,options:string[][])=><select aria-label={label} value={value} onChange={e=>{set(e.target.value);show('all')}}><option value="">{label}</option>{options.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
 const reset=()=>{choose('');vol('');market('');hour('');find('');show('all')}
 return <section className="agent4" dir="rtl">
  <div className="aHeading"><div><small dir="ltr">{source}　/　{dates[0]} — {dates[dates.length-1]}</small><h1>מה קרה אחרי הסריקה?</h1></div>
  <div className="aSeg">{(['one','five'] as const).map(d=><button type="button" key={d} aria-pressed={days===d} onClick={()=>period(d)}>{d==='one'?'יום מסחר':'5 ימי מסחר'}</button>)}</div></div>
  <div className="aFilters">
    {select(strategy,choose,'כל האסטרטגיות',strategies)}
    {select(trend,market,'מצב השוק',Object.entries(names))}
    {select(volume,vol,'מחזור יחסי',[['low','מתחת לפי 2'],['mid','פי 2 עד פחות מ־5'],['high','פי 5 ומעלה']])}
    {select(time,hour,'שעת טריגר',[['09:3','09:30–09:39'],['09:4','09:40–09:49'],['09:5','09:50–09:59'],['none','לא נצפה טריגר']])}
    <button type="button" onClick={reset}>איפוס מסננים</button>
  </div>
  <div className="aStats">
   <article><span>התאמות</span><b>{rows.length}</b><small>{data.scans} רשומות מקור · {data.invalid} פסולות</small></article>
   <article><span>נמדדו להמשך</span><b dir="ltr">{summary.count} / {summary.total}</b><small>{summary.count?summary.positive+' סיימו בעלייה':'ממתינים לנתונים'}</small></article>
   <article><span>שינוי ממוצע</span><b dir="ltr">{pct(summary.mean)}</b><small>מהסגירה ביום האיתות</small></article>
   <article><span>פער מול SPY</span><b dir="ltr">{spread==null?'—':(spread>0?'+':'')+spread.toFixed(2)}</b><small>נקודות אחוז · {pairs.length} השוואות</small></article>
  </div>
  <div className="aGrid">
   <article><h2>כיסוי המדידה</h2><div className="aBar">{[summary.count,summary.total-summary.count,rows.length-summary.total].map((v,i)=><div key={i} style={{width:100*v/Math.max(1,rows.length)+'%'}}/>)}</div>
    <div className="aKey"><span>נמדדו {summary.count}</span><span>טרם נמדדו {summary.total-summary.count}</span><span>סקירה בלבד {rows.length-summary.total}</span></div>
    <p>{days==='one'?'ליום הבא ממתינות '+pending+' התאמות, ול־'+missing+' חסר נר סגירה.':'נדרשת סגירה של יום המסחר החמישי. סופי שבוע וחגים אינם נספרים.'} השינוי במחיר אינו רווח מעסקה.</p></article>
   <article><h2>השוואת אסטרטגיות</h2>
   {strategies.filter(([id])=>rows.some(r=>r.strategy===id&&r.outcome!=='review')).map(([id,name])=>{
    const g=cohort(rows.filter(r=>r.strategy===id),days)
    return <button type="button" className="aGroup" key={id} onClick={()=>{choose(strategy?'':id);show('all')}}><bdi>{name}</bdi><span>{g.count} מתוך {g.total}</span><bdi>{pct(g.mean)}</bdi></button>
   })}
   <p>מדגם חלקי עלול להטעות. הכללים נשארים ללא שינוי.</p></article>
  </div>
  <article><div className="aHeading"><h2>יומן הצעות · {list.length}</h2><input aria-label="חיפוש סימול" placeholder="חיפוש סימול" value={search} onChange={e=>find(e.target.value)}/></div>
  <div className="aTabs">{[['all','הכול'],['done','נמדדו'],['pending','טרם נמדדו'],['review','סקירה בלבד']].map(([k,label])=><button type="button" key={k} aria-pressed={tab===k} onClick={()=>show(k)}>{label}</button>)}</div>
  {!list.length&&<p>אין הצעות בתצוגה שנבחרה.</p>}
  {list.map(r=><details className="aEntry" key={r.key}><summary><strong>{r.symbol}<small>{r.date}</small></strong><bdi>{STRATEGY_TAG[r.strategy]}</bdi><span>{r.late?'מחוץ לחלון':labels[r.outcome]}</span><bdi>{pct(r[days])}</bdi></summary>
   <p>שער בסיס <bdi>${fixed(r.base)}</bdi> · {names[r.regime]} · מחזור יחסי <bdi>{r.volumeRatio==null?'—':fixed(r.volumeRatio)+'×'}</bdi> · שינוי SPY <bdi>{pct(r[spy])}</bdi></p>
   <p>{r.levels?<span>כניסה {r.levels.entry} · סטופ {r.levels.stop} · יעד {r.levels.target} · נר נגיעה ראשון בפתיחה <bdi>{r.trigger??'לא נצפה'}</bdi></span>:'אין רמות מלאות לבדיקת ביצוע.'} {r.outcome==='review'?'הצעה זו לא נספרת במדידת ההמשך.':'יום בדיקה ראשון '+r.first}</p></details>)}
  </article>
  <details className="aExplain"><summary>מה נמדד ואיפה חסר מידע?</summary><p>התאמה נספרת פעם אחת לכל אסטרטגיה, נייר, יום ומקור. מספר אסטרטגיות עשויות להתאים לאותה מניה. מצב השוק נקבע לפי השינוי היומי ב־SPY ביום האיתות. המחזור מושווה ל־20 ימי המסחר הקודמים. שעת הטריגר היא תחילת נר של חמש דקות בניו יורק, בחצי השעה הראשונה למחרת ורק כשקיימת רמת כניסה. נגיעה במחיר אינה אישור לביצוע. ברירת המחדל של SC Swing היא יעד 3R. סטטוס הרמות מתייחס ליום הראשון בלבד. מדידות חמשת הימים מבוססות על שינוי בין סגירות. אין חישוב עמלות או החלקה.</p></details>
 </section>
}
