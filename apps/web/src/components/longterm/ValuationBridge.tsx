import {useLang} from '../../lib/i18n'
import type {ValueMissing} from '../../lib/ltTypes'
export default function ValuationBridge({missing,eps,price}:{missing:ValueMissing[];eps:number|null;price:number|null}){
 const he=useLang().lang==='he'
 const fields:Array<[ValueMissing,string,string,string]>= [
 ['growth','lt-ltg','צמיחת רווח למניה','EPS growth'],['multiple','lt-mult','מכפיל יציאה','Exit multiple'],['wacc','lt-wacc','עלות הון','WACC'],['eps','lt-eps','רווח מתואם','Adjusted EPS']]
 const pe=eps!=null&&eps>0&&price!=null&&price>0?price/eps:null
 return <article className="card stack">
  <strong>{he?'השלמת נתונים לחישוב השווי':'Complete the valuation inputs'}</strong>
  {pe!=null&&missing.includes('multiple')&&<p>{he?'מכפיל רווח נוכחי':'Current P/E'} <bdi>{pe.toFixed(2)}×</bdi> · {he?'להשוואה בלבד. מכפיל היציאה תלוי בהנחה שלך.':'For reference only. Choose your own exit multiple.'}</p>}
  <p className="subtle">{he?'אפשר להזין הנחות זמניות ולראות את החישוב לפני שמירה. במקום מכפיל יציאה אפשר להזין תחזית רווח לשנה הקרובה.':'Preview assumptions before saving. A next-year earnings estimate can substitute for the exit multiple.'}</p>
  <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{fields.filter(([key])=>missing.includes(key)).map(([key,id,h,e])=><button type="button" key={key} className="btn secondary sm" onClick={()=>{
   const input=document.getElementById(id)
   input?.scrollIntoView({block:'center'});input?.focus({preventScroll:true})
  }}>{he?h:e}</button>)}</div>
 </article>
}
