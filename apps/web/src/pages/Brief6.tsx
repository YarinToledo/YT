import {useEffect,useRef,useState} from 'react'
import {supabase} from '../lib/data'

type Metric={current:number|null;previous:number|null;pct:number|null;filing?:{accn:string;form:string}|null}
type Report={period_end:string;currency:string;cik:string;facts:Record<string,Metric>;questions:string[];margin_delta_pp:number|null;derived:boolean}
type Row={report:Report;revision:number;observed_at:string}
const metrics=[
 ['rev','הכנסות','Revenue'],['op','רווח תפעולי','Operating profit'],['ocf','תזרים מפעילות','Operating cash flow'],
 ['capex','השקעות הוניות','Capital spending'],['debt','חוב במאזן','Debt']
]
const prompts:Record<string,string[]>={
 cash_gap:['ההכנסות עלו והתזרים מפעילות ירד. מה השתנה בגבייה ובמלאי?','Revenue rose while operating cash flow fell. What changed in collections and inventory?'],
 margin_down:['שיעור הרווח התפעולי ירד. אילו הוצאות צמחו מהר יותר מההכנסות?','Operating margin fell. Which costs grew faster than revenue?'],
 debt_up:['החוב עלה. מה מימן הגידול בחוב?','Debt increased. What did the borrowing finance?'],
 missing:['חלק מהנתונים חסרים. מקף מציין נתון חסר או שינוי שאינו בר השוואה.','Some data is missing. A dash indicates unavailable data or a non-comparable change.']
}
const amount=(v:number|null)=>v==null?'—':v.toLocaleString('en-US',{notation:'compact',maximumFractionDigits:2})
export function Brief6({symbol,he}:{symbol:string;he:boolean}){
 const [row,set]=useState<Row|null>(null)
 const [state,status]=useState<'idle'|'loading'|'error'|'empty'|'ok'>('idle')
 const pending=useRef<AbortController|null>(null)
 useEffect(()=>()=>pending.current?.abort(),[])
 if(!supabase||!/^[-A-Z0-9.]{1,12}$/.test(symbol))return null
 const t=(a:string,b:string)=>he?a:b
 async function load(){
  const ctrl=new AbortController()
  pending.current?.abort()
  pending.current=ctrl
  status('loading')
  try{
   const {data,error}=await supabase!.from('lt_briefs6').select('report,revision,observed_at').eq('symbol',symbol).order('period_end',{ascending:false}).limit(1).abortSignal(ctrl.signal)
   if(ctrl.signal.aborted)return
   if(error)throw error
   set(data?.[0]??null);status(data?.length?'ok':'empty')
  }catch{if(!ctrl.signal.aborted)status('error')}
 }
 const r=row?.report
 return <section className="card brief6" aria-live="polite">
  <button type="button" className="btn secondary" disabled={state==='loading'} onClick={()=>state==='ok'?status('idle'):void load()}>
   {state==='loading'?t('טוען…','Loading…'):state==='ok'?t('סגירת הסקירה','Close brief'):t('מה השתנה ברבעון?','Quarterly changes')} · <bdi>{symbol}</bdi>
  </button>
  {state==='error'&&<p>{t('הסקירה אינה זמינה כרגע. אפשר לנסות שוב.','Brief unavailable. Try again.')}</p>}
  {state==='empty'&&<p>{t('עדיין אין סקירה רבעונית לחברה.','No quarterly brief yet.')}</p>}
  {state==='ok'&&r&&row&&<>
   <p>{t('מול הרבעון המקביל','Year over year')} · <bdi>{r.period_end} · {r.currency}</bdi></p>
   {metrics.map(([k,a,b])=>{
    const m=r.facts[k],id=m?.filing?.accn
    if(!m)return null
    const link=id&&/^\d{10}-\d{2}-\d{6}$/.test(id)&&/^\d{1,10}$/.test(r.cik)?'https://www.sec.gov/Archives/edgar/data/'+Number(r.cik)+'/'+id.split('-').join('')+'/'+id+'-index.html':null
    return <div key={k} style={{display:'flex',justifyContent:'space-between',flexWrap:'wrap',gap:6,paddingBlock:6}}>
     {link?<a href={link} target="_blank" rel="noreferrer">{t(a,b)} ↗</a>:<span>{t(a,b)}</span>}
     <bdi dir="ltr">{amount(m.previous)} → {amount(m.current)} · {m.pct==null?'—':m.pct+'%'}</bdi>
    </div>
   })}
   {r.margin_delta_pp!=null&&<p>{t('שינוי בשיעור הרווח התפעולי בנקודות אחוז','Operating margin change in percentage points')} <bdi>{r.margin_delta_pp}</bdi></p>}
   {r.questions.map(k=>prompts[k]&&<p key={k}>{prompts[k][he?0:1]}</p>)}
   <small>{t('עודכן','Updated')} <bdi>{row.observed_at.slice(0,10)} · v{row.revision}</bdi> {r.derived&&t('· כולל נתונים מחושבים','· includes derived values')}</small>
  </>}
 </section>
}
