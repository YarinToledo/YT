import {useStore} from '../lib/store'
import {startOfDay,realizedPnl,tradingTrades,missingExitSince} from '../lib/calc'
import {etDay} from '../lib/marketClock'
import {signedMoney,money} from '../lib/format'

export default function Snapshot6({go}:{go:(id:number)=>void}){
 const {trades,usage,briefs5,hasData,error}=useStore()
 if(!hasData||error)return <p role="status">נתוני המסחר ממתינים לעדכון</p>
 const day=startOfDay()
 const trading=tradingTrades(trades)
 const count=trading.filter(t=>t.status==='CLOSED'&&t.closed_at&&new Date(t.closed_at)>=day).length
 const net=realizedPnl(trading,day)
 const missing=missingExitSince(trading,day).length
 const current=briefs5.filter(b=>b.summary.target===etDay(Date.now()))
 const candidates=new Set(current.flatMap(b=>b.summary.candidates.map(c=>c.symbol)))
 return <div className="snapshot6" role="group" aria-label="מצב המסחר הקצר">
 <button onClick={()=>go(17)}><span>מומש היום</span><bdi className={missing||!net?'':net>0?'positive4':'negative4'} dir="ltr">{missing?'—':signedMoney(net)}</bdi><small>{missing?'חסר מחיר יציאה':count?count+' נסגרו · נטו':'אין סגירות'}</small></button>
 <button onClick={()=>go(20)}><span>עסקאות פתוחות</span><bdi>{usage.openCount}</bdi><small>סיכון <bdi dir="ltr">{money(usage.openRisk)}</bdi></small></button>
 <button onClick={()=>go(18)}><span>מניות לבדיקה</span><bdi>{current.length?candidates.size:'—'}</bdi><small>{!current.length?'אין דוח להיום':current.some(b=>b.summary.invalid)?'דוח חלקי':'בתוכנית היום'}</small></button>
 </div>
}
