import {useEffect,useState} from 'react'
import {supabase} from '../lib/data'
import './scanCoverage.css'
export type Coverage={day:string;at:string;origin:string;depth?:number;rows:{symbol:string;source:string;bars?:number;partialSource?:string|null}[]}
export function CoveragePanel({data,partial=false}:{data:Coverage;partial?:boolean}){
 const [selected,select]=useState(-1)
 const [copied,copy]=useState('')
 const groups=[['FMP','מ־FMP'],['IBKR','השלמת IBKR'],['short','היסטוריה קצרה'],['missing',data.depth?'ללא נתונים מאומתים':'ללא כיסוי מלא']]
 const rows=groups.map(([key])=>data.rows.filter(r=>(r.partialSource?'short':['FMP','IBKR'].includes(r.source)?r.source:'missing')===key))
 const n=data.rows.length
 const total=rows[0].length+rows[1].length
 if(!n)return null
 const visible=selected<0||selected===4?data.rows:rows[selected]
 async function copyList(){
  try{await navigator.clipboard.writeText(visible.map(r=>r.symbol).join(', '));copy('הועתקו '+visible.length+' סימולים')}
  catch{copy('העתקה אוטומטית אינה זמינה. אפשר לסמן את הרשימה להעתקה.')}
 }
 return <section dir="rtl" className="scanCoverage">
 <small>{partial?'שחזור חלקי של רשימת הבקשה':data.origin==='scheduled'?'סריקה מתוזמנת':'סריקה ידנית'} · <bdi>{data.day}</bdi></small>
 <h2>{data.depth?'כיסוי מלא':'נתוני מחיר זמינים'} ל־{total} מתוך {n} ניירות</h2>
 <div aria-hidden="true" className="coverageBar">{rows.map((list,i)=><i key={i} hidden={!list.length} style={{flex:list.length}}/>)}</div>
 <div className="coverageKeys">{groups.map(([k,label],i)=>!data.depth&&i===2?null:
 <button type="button" key={k} disabled={!rows[i].length} aria-pressed={i===selected} onClick={()=>{select(i===selected?-1:i);copy('')}}><strong>{rows[i].length}</strong> {label}</button>)}</div>
 {data.depth&&<p>לכיסוי מלא נדרשים לפחות {data.depth} נרות יומיים עד תאריך הסריקה. כיסוי מלא אינו איתות למסחר.</p>}
 {selected<0?<button type="button" className="covLink" onClick={()=>{select(4);copy('')}}>פירוט לפי נייר ומקור ←</button>:null}
 {selected>=0&&<div className="covList">
 <div><strong>{groups[selected]?.[1]??'כל הניירות'}</strong><button className="covLink" type="button" onClick={()=>select(-1)}>סגירה</button></div>
 <div>{visible.map(r=><bdi dir="ltr" key={r.symbol}>{r.symbol}{r.partialSource?' · '+r.partialSource+' · '+r.bars+'/'+data.depth:r.source!=='missing'?' · '+r.source:''}</bdi>)}</div>
 <button type="button" className="covLink" onClick={copyList}>העתקת סימולים</button> <small role="status">{copied}</small>
 </div>}
 {partial&&<p>הרשימה חלקית. אין מידע מספיק על יתר הניירות.</p>}
 </section>
}
export default function LatestCoverage(){
 const [data,set]=useState<Coverage|null>(null)
 const [failed,mark]=useState(false)
 useEffect(()=>{
  const db=supabase
  if(!db||import.meta.env.VITE_OBSERVER_CLOUD!=='1')return
  let active=true,seq=0
  async function reload(){
   if(!db||document.hidden)return
   const id=++seq
   try{
    const r=await db.rpc('latest_scan_coverage')
    if(active&&seq===id){mark(!!r.error);set(r.error?null:r.data as Coverage|null)}
   }catch{if(active&&seq===id)mark(true)}
  }
  void reload()
  const timer=setInterval(reload,300000)
  document.addEventListener('visibilitychange',reload)
  return ()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',reload)}
 },[])
 return failed?<p role="status">נתוני כיסוי הסריקה אינם זמינים כרגע.</p>:data?<CoveragePanel key={data.at} data={data}/>:null
}
