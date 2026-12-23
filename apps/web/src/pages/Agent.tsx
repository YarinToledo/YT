import {useEffect,useState} from 'react'
import {Link,useSearchParams} from 'react-router-dom'
import {supabase} from '../lib/data'
import ResearchOne,{type ResearchReport} from '../components/research/ResearchOne'
type Report=ResearchReport & {checked:string;secChecked?:string;pending?:string}
export default function Agent(){
 const [params,change]=useSearchParams()
 const [reports,load]=useState<Report[]|null>(null)
 const [failed,fail]=useState(false)
 const [attempt,refresh]=useState(0)
 useEffect(()=>{
  if(!supabase){load([]);return}
  const client=supabase
  let active=true,busy=false
  async function fetchReports(){
   if(busy||!active)return
   busy=true
   try{
    const {data,error}=await client.rpc('ttt_r1_reports')
    if(error||!Array.isArray(data)||data.some(r=>!r.symbol||r.rows?.length!==12))throw Error()
    if(active){load(data);fail(false)}
   }catch{if(active){load(null);fail(true)}}finally{busy=false}
  }
  function visible(){if(!document.hidden)void fetchReports()}
  void fetchReports()
  document.addEventListener('visibilitychange',visible)
  const timer=setInterval(visible,300000)
  return ()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',visible)}
 },[attempt])
 const symbol=params.get('s')?.toUpperCase()||reports?.[0]?.symbol
 const r=reports?.find(x=>x.symbol===symbol)
 const age=(d:string)=>(Date.now()-Date.parse(d))/3600000
 return <div className="stack" dir="rtl">
  <div className="r1bar"><Link to="/analyze">חזרה לניתוח מניה</Link><Link to="/research">מחקר ידני</Link></div>
  {failed?<article className="card" role="alert">טעינת המחקר נכשלה. <button onClick={()=>{fail(false);refresh(n=>n+1)}}>ניסיון נוסף</button></article>:!reports?<p role="status">טוען מחקר מהענן…</p>:<>
   <div className="r1bar" role="group" aria-label="בחירת חברה">{reports.map(v=><button type="button" key={v.symbol} aria-pressed={symbol===v.symbol} onClick={()=>change({s:v.symbol},{replace:true})}>{v.symbol}</button>)}</div>
   {!r?<article className="card">{reports.length?'אין דוח אוטומטי לסימול הזה. אפשר לבחור חברה מהרשימה.':'אין כרגע דוחות אוטומטיים בחשבון הזה.'}</article>:<>
    <small>בדיקת ענן אחרונה · <bdi>{new Date(r.checked).toLocaleString('he-IL')}</bdi> · קריאה בלבד</small>
    {(age(r.checked)>12||age(r.day)>168)&&<strong role="status">הנתונים עלולים להיות ישנים. בדוק את התאריכים לפני שימוש בדוח.</strong>}
    <small>{r.secChecked ? "בדיקת דיווחי SEC · "+new Date(r.secChecked).toLocaleString("he-IL") : "טרם אומתה בדיקת דיווחי SEC"}</small>
    {r.pending&&<strong>נמצא דיווח חדש מ־{r.pending} שטרם נכלל בתזה.</strong>}
    <ResearchOne key={r.symbol} report={{...r,survey:r.survey&&age(r.survey.day)<=168?r.survey:undefined}}/>
   </>}
  </>}
 </div>
}
