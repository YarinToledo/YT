import {useState,useEffect} from 'react'
import {planPosition} from '../lib/calc'
import type {PlanView} from '../lib/sessionData'
import {api,editPlan} from '../lib/data'
import {useStore} from '../lib/store'
import {PLAN_STRATEGIES} from '../lib/planTypes'
import {riskBudget} from '../lib/planSizing'
import {useT} from '../lib/i18n'
import {useNavigate} from 'react-router-dom'
import {draftMap,validSymbol,draftFilled} from './draft6'
const usd=(v:number)=>'$'+v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
function Ticket({jump,view}:{jump:(n:number)=>void,view:PlanView|null}){
 const daily=(view?.sections??[]).flatMap(s=>s.items.map(({plan})=>plan)).filter(p=>PLAN_STRATEGIES[p.strategy]?.horizon==='day')
 const symbols=[...new Set(daily.map(p=>p.symbol))]
 const {error,usage:u,trades,settings,reload,prefs}=useStore(),t=useT()
 const nav=useNavigate()
 const drafts=draftMap(reload)
 const last=drafts.get('__last')
 const plans=trades.filter(x=>x.status==='PLANNED'&&x.investment_horizon!=='LONG_TERM')
 const unit=riskBudget(prefs,u.tradingCapital,settings.risk_per_trade_pct).riskUsd
 const start=(p:any)=>({source:p,edited:false,original:p?.quantity||0,auto:false,sym:p?.symbol||'',entry:String(p?.entry_price??''),stop:String(p?.stop_loss??''),target:String(p?.take_profit??''),direction:p?.direction||'LONG',note:p?.notes||'',id:p?.id||'',risk:unit?unit.toFixed(2):'',setup:p?.setup||''})
 const [d,set]=useState(()=>{
 const symbol=new URLSearchParams(location.search).get('desk')
 if(symbol&&validSymbol(symbol))return drafts.get('new'+symbol)||{...start(null),sym:symbol,direction:''}
 const prev=drafts.get(last);return prev&&(!prev.id||plans.some(x=>x.id===prev.id))?prev:start(null)
 }),[msg,tell]=useState(''),[busy,wait]=useState(false),[confirm,ask]=useState(false),[expand,more]=useState(false)
 const change=(patch:any)=>{if(busy)return;set({...d,...patch});ask(false);tell('')}
 useEffect(()=>{
   const key=d.id||'new'+d.sym
   if(!d.id&&(!validSymbol(d.sym)||!draftFilled(d))){
     if(d.edited)drafts.delete(key)
     return
   }
   drafts.set('__last',key);drafts.set(key,d)
 },[d,drafts])
 const recover=!d.id&&validSymbol(d.sym)&&!draftFilled(d)&&!d.edited?drafts.get('new'+d.sym):null
 const recent=[...drafts.entries()].filter(([key,x])=>key!=='__last'&&!x.id&&x.sym!==d.sym&&draftFilled(x))
 const related=validSymbol(d.sym)?trades.filter(t=>t.symbol===d.sym&&t.investment_horizon!=='LONG_TERM'):[]
 const select=(sym:string)=>{const p=daily.find((x:any)=>x.symbol===sym);change(sym&&drafts.get('new'+sym)||{...start(null),sym,direction:p?.side==='short'?'SHORT':p?.side==='long'?'LONG':'',setup:p?PLAN_STRATEGIES[p.strategy].tag:''});document.querySelector('.desk4')?.scrollIntoView({block:'start'})}
 const trigger=!d.id&&daily.find((x:any)=>x.symbol===d.sym)
 const entry=+d.entry,stop=+d.stop,target=+d.target,limit=+d.risk
 const result=planPosition({entry,stop,target,equity:u.tradingCapital,riskPct:0,riskDollars:limit,direction:d.direction,fractional:settings.fractional_shares})
 const dist=Math.abs(entry-stop),ratio=dist?Math.abs(target-entry)/dist:0
 const bad=!d.direction?'יש לבחור לונג או שורט':!/^[A-Z0-9.-]{1,12}$/.test(d.sym)?'יש לבחור סימול':![entry,stop,target,limit].every(x=>Number.isFinite(x)&&x>0)?'מלאו את המחירים ואת הסיכון כדי לחשב כמות':!result.ok?t(result.error):!Number.isFinite(result.quantity)||result.quantity<=0?'סכום הסיכון אינו מספיק למניה אחת':null
 const calculated=result.ok?result.quantity:0
 const quantity=d.id&&!d.auto?d.original:calculated
 const spend=quantity*dist
 const warnings=bad||!result.ok?[]:[spend>limit+.005?'הכמות השמורה חורגת מתקציב הסיכון שהוזן':null,ratio<settings.min_reward_risk?'יחס היעד נמוך מהמינימום שלך':null,quantity*entry>u.tradingCapital?'שווי הפוזיציה עולה על הון המסחר':null,unit!=null&&spend>unit+.005?'הסיכון גבוה מהמסגרת לעסקה':null].filter(Boolean)
 const locked=u.noCapital||u.weeklyLocked||u.dailyLocked||u.positionsFull
 const latest=d.id?trades.find(t=>t.id===d.id):undefined
 const conflict=!!d.id&&(!latest||latest.status!=='PLANNED'||latest.updated_at!==d.source?.updated_at)
 useEffect(()=>{ask(false)},[conflict,quantity,locked,unit])
 const save=async()=>{
 if(conflict||error||busy||bad||!result.ok)return
 if(!confirm){ask(true);return}
 wait(true)
 try{
 const patch={direction:d.direction,symbol:d.sym,quantity,entry_price:entry,stop_loss:stop,take_profit:target,notes:d.note||null,setup:d.setup||null}
 if(d.id){const updated=await editPlan(d.source,patch);set(start(updated));await reload()}
 else {const created=await api.createTrade({...patch,company:null,status:'PLANNED',exit_price:null,fees:0,opened_at:null,closed_at:null,investment_horizon:'SHORT_TERM'});drafts.delete('new'+d.sym);set(start(created));await reload()}
 tell('התכנון נשמר בחשבון');ask(false)
 }catch(e){ask(false);if(e instanceof Error&&e.message==='stale')await reload();tell(e instanceof Error&&e.message==='stale'?'התכנון השתנה. רעננו ובדקו את הגרסה האחרונה.':'השמירה נכשלה. הטיוטה נשמרה פתוחה.')}finally{wait(false)}
 }
 const input=(key:string,title:string)=><label>{title}<input type="text" dir="ltr" autoComplete="off" inputMode="decimal" placeholder="0.00" value={d[key]} onChange={e=>{const v=e.target.value.replace(',','.');if(/^\d{0,8}(\.\d{0,5})?$/.test(v))change({[key]:v,edited:true})}}/></label>

 return <div className="desk4">
 <div className="dhead4"><div><h2>עמדת מסחר יומי</h2><small>תוכנית {view?.day??'…'} · רישום בלבד · ללא ביצוע בברוקר</small></div><button onClick={()=>jump(31)}>ליומן ←</button></div>
 <button className="risk4" onClick={()=>jump(22)}><span>{u.weeklyLocked?'מגבלה שבועית פעילה':locked?'מגבלת סיכון פעילה':'בדיקת סיכון'}　<bdi>{usd(u.weeklyLoss)} / {usd(u.weeklyLimit)}</bdi></span><b>לבדיקה ←</b></button>
 <div className="deskgrid4">
 <section className="ticket4">
 <div className="dhead4"><b>{d.id?'עריכת תכנון · '+d.sym:'תכנון חדש'}</b><button onClick={()=>change(start(null))}>＋ חדש</button></div>
 <div className="sym4">
 <input aria-label="סימול" dir="ltr" placeholder="סימול" value={d.sym} maxLength={12} readOnly={!!d.id} onChange={e=>{const sym=e.target.value.trim().toUpperCase();if(sym!==d.sym)change({...start(null),sym,direction:d.sym||d.entry||d.stop||d.target?'':d.direction})}}/>
 {['LONG','SHORT'].map(x=><button key={x} aria-pressed={d.direction===x} onClick={()=>{if(x!==d.direction)change({direction:x,stop:'',target:''})}}>{x==='LONG'?'לונג':'שורט'}</button>)}</div>
 {recover&&<button className="resume6" onClick={()=>change(recover)}>המשך הטיוטה של <bdi>{d.sym}</bdi> ←</button>}
 <div className="prices4">{input('entry','כניסה $')}{input('stop','סטופ $')}{input('target','יעד $')}{input('risk','סיכון $')}</div>
 {bad?<p className="hint4">{bad}</p>:result.ok&&<>
  {d.id&&d.original!==calculated&&<div className="switch4"><button aria-pressed={!d.auto} onClick={()=>change({auto:false})}>שמור · {d.original}</button><button aria-pressed={d.auto} onClick={()=>change({auto:true})}>לפי המסגרת · {calculated}</button></div>}
 <div className="nums4"><div>כמות<bdi>{quantity}</bdi></div><div>סיכון מחושב<bdi>{usd(spend)}</bdi></div><div>סיכוי לסיכון<bdi>{ratio.toFixed(2)}R</bdi></div></div>
 <div className="axis4" dir="ltr"><div style={{width:(100/(1+ratio))+'%'}}/></div>
 <div className="dhead4"><small>שווי <bdi>{usd(quantity*entry)}</bdi></small><small>עד היעד <bdi>{usd(quantity*Math.abs(target-entry))}</bdi> לפני עלויות</small></div>
 </>}
 {warnings.map(x=><p key={x} className="warning4">{x}</p>)}
 <details><summary>נימוק ותנאי ביטול</summary><textarea aria-label="נימוק ותנאי ביטול" placeholder="מה צריך לקרות כדי שהתכנון יהיה תקף?" value={d.note} onChange={e=>change({note:e.target.value,edited:true})}/></details>
 {locked&&<p className="warning4">מגבלה פעילה · אפשר לשמור תכנון בלבד.</p>}
 {error&&<p role="alert">יש לרענן את החשבון לפני שמירה.</p>}
 {conflict&&!busy&&<div className="warning4" role="alert">
 <b>התכנון השתנה במכשיר אחר. הטיוטה שלך עדיין כאן.</b>
 {latest?.status==='PLANNED'?<><p>בחשבון · כניסה <bdi>{usd(latest.entry_price)}</bdi> · כמות {latest.quantity} · סטופ {latest.stop_loss??'—'} · יעד {latest.take_profit??'—'}</p>
 <button onClick={()=>change(start(latest))}>החלפת הטיוטה בגרסה מהחשבון</button></>:<p>התכנון כבר אינו ברשימת התכנונים הפעילים.</p>}
 <button onClick={()=>change({...d,id:'',source:null,original:0,auto:true})}>העתקה לתכנון חדש וחישוב כמות מחדש</button>
 </div>}
 {msg&&<p role="status">{msg}</p>}
 {confirm&&!conflict&&result.ok&&<p>לשמור {quantity} יחידות של {d.sym} בתכנון בחשבון? אין שליחת פקודה.</p>}
 <div className="dhead4">{confirm&&<button onClick={()=>ask(false)}>חזרה</button>}<button className="primary4" disabled={conflict||!!error||busy||!!bad||msg.startsWith('התכנון נשמר')} onClick={save}>{busy?'שומר…':msg.startsWith('התכנון נשמר')?'נשמר':(confirm?'אישור שמירה':d.id?'בדיקת השינויים בתכנון':'בדיקה לפני שמירת התכנון')} ←</button></div>
 </section>
 <section className="queue4">
 {validSymbol(d.sym)&&<div className="review6">
 <div className="dhead4"><bdi dir="ltr">{d.sym}</bdi><button className="reviewLink6" onClick={()=>nav('/journal',{state:{review6:d.sym}})}>ליומן המניה ←</button></div>
 <small>{related.length?related.length+' רישומים במסחר קצר':'אין רישומי מסחר קצר במניה'}</small>
 </div>}
 {!!recent.length&&<div><div className="dhead4"><b>טיוטות במפגש הזה</b><small>בזיכרון בלבד</small></div>
 <div className="candidates4">{recent.map(([k,x])=><button key={k} onClick={()=>change(x)}>{x.sym}</button>)}</div></div>}

 <div className="dhead4"><b>בתכנון שלי</b><button onClick={()=>jump(20)}>ניהול עסקאות ←</button></div>
 <div className="candidates4">{plans.length?plans.map(p=><button key={p.id} className={d.id===p.id?'on4':''} onClick={()=>change(drafts.get(p.id)?.source?.updated_at===p.updated_at?(drafts.get(p.id)||start(p)):start(p))}>{p.symbol} · {usd(p.entry_price)}</button>):<small>אין תכנון שמור</small>}</div>
 <div className="dhead4"><b>מעקב יומי · {symbols.length}</b><button onClick={()=>jump(28)}>לסורק ←</button></div>
 <p>{trigger?d.sym+' · '+PLAN_STRATEGIES[trigger.strategy].tag+' · '+PLAN_STRATEGIES[trigger.strategy].bars:'בחרו סימול כדי לפתוח טיוטה'}</p>
 <small>בחירת סימול תפתח טיוטה ריקה ללא מחירים משוערים.</small>
 <div className="candidates4">{symbols.slice(0,expand?undefined:9).map(x=><button key={x} className={!d.id&&d.sym===x?'on4':''} onClick={()=>select(x)}>{x}</button>)}{symbols.length>9&&<button onClick={()=>more(!expand)}>{expand?'פחות':'הכול ＋'}</button>}</div>
 <div className="pair4"><button onClick={()=>jump(21)}>גרפי התיק</button><button onClick={()=>jump(19)}>תרגול</button><button onClick={()=>document.getElementById('session4')?.scrollIntoView()}>כל התרחישים ↓</button></div>
 </section></div></div>
}
export default Ticket
