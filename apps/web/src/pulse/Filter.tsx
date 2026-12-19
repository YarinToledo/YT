import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {useStore} from '../lib/store'
import {supabase} from '../lib/data'

async function series(symbol:string){
 if(!supabase)return []
 const {data,error}=await supabase.from('lt_prices').select('day,close').eq('symbol',symbol).order('day',{ascending:false}).limit(22)
 if(error)return []
 return (data||[]).map(x=>({day:String(x.day),price:Number(x.close)}))
}
type Match={symbol:string,change:number|null,date?:string}
export default function Filter(){
 const {trades,watchlist}=useStore()
 const symbols=JSON.stringify([...new Set([...watchlist.map(w=>w.symbol),...trades.filter(t=>t.status==='OPEN').map(t=>t.symbol)])])
 const [data,set]=useState<Match[]>()
 const [mode,select]=useState('all')
 useEffect(()=>{
  let live=true
  async function scan(){
   const names:string[]=JSON.parse(symbols),out:Match[]=[]
   for(let i=0;i<names.length&&live;i+=5){
    await Promise.all(names.slice(i,i+5).map(async symbol=>{
     const points=await series(symbol).catch(()=>[])
     const ok=points.length===22&&points.every(p=>p.price>0&&Number.isFinite(p.price))
     out.push({symbol,date:points[0]?.day,change:ok?100*(points[0].price/points[21].price-1):null})
    }))
   }
   if(live)set(out.sort((a,b)=>a.symbol.localeCompare(b.symbol)))
  }
  set(undefined);scan()
  return ()=>{live=false}
 },[symbols])
 const shown=data?.filter(r=>mode==='all'||(r.change==null?mode==='missing':mode==='up'?r.change>0:mode==='down'&&r.change<0))
 return <><div className="fxTitle"><h2>סריקה אישית · מעקב והחזקות</h2><select aria-label="כיוון השינוי" value={mode} onChange={e=>select(e.target.value)}><option value="all">כל הניירות</option><option value="up">עלייה</option><option value="down">ירידה</option><option value="missing">חסר מידע</option></select></div>
 <small>שינוי בין הסגירה הראשונה לאחרונה מתוך 22 סגירות שמורות לכל נייר · בחירה פותחת ניתוח</small>
 <div className="fxTickers">{!shown?'בודק נתונים…':shown.length?shown.map(r=><Link key={r.symbol} to={'/analyze?s='+encodeURIComponent(r.symbol)}><strong>{r.symbol}</strong> <bdi>{r.change==null?'אין רצף מלא':(r.change>0?'+':'')+r.change.toFixed(2)+'%'}</bdi><small>{r.date||'אין תאריך'}</small></Link>):'אין התאמות'}</div></>
}
