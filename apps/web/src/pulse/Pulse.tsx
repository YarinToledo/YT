import Task6 from './Task6'
import {taskFor} from './workspaces6'
import { isPortfolioView, PORTFOLIO } from '../lib/navSection'
import {closingSeries} from './closingSeries'
import Four from './Four'
import {createPortal} from 'react-dom'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import {accountRead} from '../lib/accountRead'
import { supabase } from '../lib/data'
import { portfolioSnapshot } from '../lib/portfolio'
import {useBook} from './book'
import {insights,overlap} from './insights'
import Focus from './Focus'
import { install } from './chrome'

type Series = {symbol:string, points:[string,number][]}
async function loadSeries(symbols:string[],signal:AbortSignal):Promise<Series[]> {
  const db=supabase
  if(!db||symbols.length<2)return []
  return closingSeries(symbols,async (group,limit)=>{
    const query=db.from('lt_prices').select('symbol,day,close')
    const filtered=group.length===1?query.eq('symbol',group[0]):query.in('symbol',group)
    const {data,error}=await filtered.order('day',{ascending:false}).limit(limit).abortSignal(signal)
    if(error)throw error
    return data??[]
  },signal)
}

function useClosingAccount(enabled:boolean) {
  const {backendClosing,trades,capital,cashFlows,flowsAvailable,hasData,loadedAt,error}=useStore()
  const key=backendClosing===undefined&&enabled&&hasData&&flowsAvailable?JSON.stringify([...new Set(trades.filter(t=>t.status==='OPEN').map(t=>t.symbol))].sort()):''
  const [result,set]=useState<{key:string,series:Series[],at:number}>()
  useEffect(()=>{
    if(!key || (result?.key===key && result.series.length>0 && Date.now()-result.at<60000))return
    let active=true
    accountRead(signal=>loadSeries(JSON.parse(key),signal)).catch(()=>[]).then(series=>{if(active)set({key,series,at:Date.now()})})
    return ()=>{active=false}
  },[key,loadedAt])
  return useMemo(()=>{
    if(error||hasData&&!flowsAvailable)return null
    if(enabled&&hasData&&backendClosing!==undefined)
      return backendClosing&&{...backendClosing,flows:cashFlows.map(({flow_date,amount})=>({flow_date,amount}))}
    if(!key||result?.key!==key)return undefined
    const {series}=result
    const {cash,realized,missingExit}=portfolioSnapshot(trades,capital,{})
    if(cash==null||missingExit.length||series.length<2)return null
    const day=series[0].points.slice(-1)[0]?.[0]
    if(!day||series.some(({symbol,points})=>!/^[-A-Z0-9.^]+$/.test(symbol)||points.length<22||
      points[points.length-1][0]!==day||points.some(([d,p])=>!/^\d{4}-\d\d-\d\d$/.test(d)||!Number.isFinite(p)||p<=0)))return null
    const rows=series.map(({symbol:sym,points:history})=>{
      const lots=trades.filter(t=>t.status==='OPEN'&&t.symbol===sym)
      const qty=lots.reduce((v,t)=>v+t.quantity,0)
      const cost=lots.reduce((v,t)=>v+t.entry_price*t.quantity+t.fees,0)
      const price=history[history.length-1][1],value=price*qty
      const name=lots[0]?.company?.replace(/[<>&"']/g,'')||sym
      return {sym,name,qty,cost,price,value,gain:value-cost,history,day:100*(price/history[history.length-2][1]-1)}
    }).sort((a,b)=>b.value-a.value)
    if(rows.reduce((v,r)=>v+r.value,cash)<=0)return null
    return {cash,capital,real:realized,rows,closed:trades.filter(t=>t.status==='CLOSED').length,
      date:day.split('-').reverse().join('.'),flows:cashFlows.map(({flow_date,amount})=>({flow_date,amount}))}
  },[enabled,backendClosing,key,result,trades,capital,cashFlows,error,hasData,flowsAvailable])
}

const independent = new Set(['alerts3','tools','prefs','policy','trading','decision','coach','mentor','memory','vault','stats','growth','learn','journey'])
const closeTitles:Record<string,string>={home:'מתחילים כאן',invest:'התיק שלי',health:'בדיקת התיק',lab:'השוואת החזקות',monthly:'סיכום חודשי',cash:'תנועות כספים',charts:'גרפים ומסחר'}

const guidedViews = new Set(['home', 'alerts3', 'tools', 'prefs', 'invest', 'policy', 'health', 'cash', 'trading', 'lab', 'decision', 'coach', 'mentor', 'memory', 'vault', 'stats', 'monthly', 'growth', 'learn', 'journey', 'calm'])
function pulseView(pathname:string, search:string, hash:string) {
  const home = '/dashboard?learn=home'
  if (pathname === '/') {
    if (isPortfolioView(hash, search)) return isPortfolioView(hash, '') ? '/'+hash : PORTFOLIO
    return !search && !hash && localStorage.getItem('ttt5-start') === 'trading' ? '/dashboard?learn=trading' : home
  }
  if (pathname !== '/dashboard') return pathname + search + hash
  const tool = new URLSearchParams(search).get('learn')
  if (tool === null) return '/dashboard'
  if (tool === 'alerts') return '/dashboard?learn=alerts3'
  return guidedViews.has(tool) ? '/dashboard?learn='+tool : home
}

export default function Pulse({original,setOriginal}:{original:boolean,setOriginal:(value:boolean)=>void}){
  const {pathname,search,hash,state}=useLocation()
  const navigate=useNavigate()
  const nav=useRef<(path:string)=>void>(navigate)

  const [old,legacy]=useState(false)
  const shell=useRef<ReturnType<typeof install>|null>(null)
  const mini=pathname==='/mini'
  const active=!original&&!mini
  const requested=pulseView(pathname,search,hash)
  const moved=pathname==='/agents'?new URLSearchParams(search).get('tool'):null
  const redirect=moved==='scout'?'/opportunities?h=short&src=hot':
    moved==='technical'||moved==='news'?'/analyze?'+new URLSearchParams({lens:moved,s:new URLSearchParams(search).get('s')||''}):null
  const direct=active?taskFor(requested):null
  const view=direct?.host??requested
  const current=pathname+search+hash
  const task=active&&!direct&&typeof state?.task6==='string'?taskFor(state.task6):null
  const openTask=(path:string)=>{
    if(!active||!taskFor(path))return false
    navigate(current,{replace:!!task,state:{...state,task6:path,back6:task?state.back6:true},preventScrollReset:true})
    return true
  }
  const closeTask=()=>state.back6?navigate(-1):navigate(current,{replace:true,state:{...state,task6:null},preventScrollReset:true})
  nav.current=path=>{if(!openTask(path))navigate(path)}
  useLayoutEffect(()=>{
    if(active&&redirect)navigate(redirect,{replace:true})
    else if(direct)navigate(direct.host,{replace:true,state:{task6:requested,back6:false}})
  },[requested,active])

  const dashboard=view==='/dashboard'||view.startsWith('/dashboard?')
  const book=useBook()
  const {trades,usage,capital,cashFlows,flowsAvailable,hasData,error}=useStore()
  const tool=task?.tool??(view==='/dashboard'?'charts':view.split('/dashboard?learn=')[1]||'home')
  const flowsReady=hasData&&flowsAvailable&&!error
  const standalone=independent.has(tool)||(tool==='cash'&&flowsReady)
  const closing=useClosingAccount(active)
  const taskAccount=useMemo(()=>{
    if(!closing&&!standalone)return closing
    const snapshot=closing??{rows:[],date:null,cash:null,capital,flows:cashFlows.map(({flow_date,amount})=>({flow_date,amount}))}
    const a=insights(trades,book.entries)
    const reviewed=new Set(book.entries.filter(e=>e.kind==='review').map(e=>e.trade))
    const sample=a.closed.filter(t=>reviewed.has(t.id))
    const deviations=sample.filter(t=>book.entries.find(e=>e.trade===t.id&&e.kind==='review')?.grade==='חרגתי מהתוכנית').length
    const planned=a.closed.filter(t=>book.entries.some(e=>e.kind==='plan'&&e.trade===t.id&&t.opened_at&&Date.parse(e.date)<=Date.parse(t.opened_at))).length
    return {...snapshot,metrics:{pending:a.pending,missing:a.missing,loss:a.avgLoss,gain:a.avgWin,worst:a.worst,net:a.net,closed:a.closed.length,planned,deviations,reason:usage.noCapital?"capital":usage.weeklyLocked?"weekly":usage.dailyLocked?"daily":"positions",weekLoss:usage.weeklyLoss,weekLimit:usage.weeklyLimit,locked:usage.noCapital||usage.dailyLocked||usage.weeklyLocked||usage.positionsFull,remaining:Math.max(0,usage.dailyLimit-usage.dailyLoss),ready:hasData&&!error&&book.status==='ready'},
     covered:closing?overlap(closing.rows,book.fund):[],asOf:book.fund?.as_of,
     archive:book.entries.filter(e=>e.kind==='practice').map(e=>({text:e.text,lesson:e.lesson})),
     savePractice:(text:string,lesson:string)=>book.save({kind:'practice',text,lesson,trade:'',date:new Date().toISOString()})}
  },[closing,standalone,hasData,error,capital,cashFlows,trades,book.entries,book.fund,book.status,usage])
  const account=closing?taskAccount:closing
  useLayoutEffect(()=>{
    if(!active)return
    const ui=install(p=>nav.current(p),()=>{setOriginal(true);nav.current('/?classic=1')})
    shell.current=ui
    return ()=>{ui.destroy();shell.current=null}
  },[active,setOriginal])
  useLayoutEffect(()=>{shell.current?.show(view,account,!old)},[view,account,active,old])
  const bar=<>{task&&createPortal(<Task6 key={task.tool} task={task} account={taskAccount} close={closeTask}/>,document.body)}
    {createPortal(<Four openTask={openTask} old={old} legacy={legacy} view={view} account={closing?account:closing}/>,document.getElementById('four')!)}</>
  if(mini)return bar
  if(original)return <button onClick={()=>{setOriginal(false);navigate('/dashboard?learn=home')}}>חזרה ל־TTT</button>
  if(dashboard&&!account)return <>{bar}<div role="status" dir="rtl" style={{textAlign:'center',padding:16}}>
    {account===null?<section data-close-state="" style={{maxWidth:520,margin:'2rem auto'}}>
      <h2>{closeTitles[tool]??closeTitles.home}</h2>
      <p>{!flowsReady?'נתוני החשבון אינם זמינים כרגע.':new Set(trades.filter(t=>t.status==='OPEN').map(t=>t.symbol)).size<2?'להשוואה לפי שערי סגירה דרושות שתי החזקות שונות. אפשר להמשיך לתכנון וללמידה גם בלי להשוות.':'חסרים נתונים לחישוב שווי התיק לפי שערי סגירה תואמים.'}</p>
      <div style={{display:'flex',flexWrap:'wrap',justifyContent:'center',gap:12}}>
        <button onClick={()=>navigate('/#portfolio-detail')}>פתיחת התיק שלי</button>
        <button onClick={()=>navigate('/plan')}>תכנון עסקה</button>
        <button onClick={()=>navigate('/dashboard?learn=learn')}>למידה</button>
        <button onClick={()=>navigate('/dashboard?learn=tools')}>כל הכלים</button>
      </div>
    </section>:'בודק נתוני סגירה…'}
  </div></>
  if(pathname==='/plan')return <>{bar}
    <details className="limits4" dir="rtl" open={usage.dailyLocked||usage.weeklyLocked||usage.noCapital||usage.positionsFull}>
      <summary>מגבלות היום וסיכון פתוח · {usage.weeklyLocked||usage.dailyLocked||usage.noCapital||usage.positionsFull?'מגבלה פעילה':'הצגת פירוט'}</summary>
      <Focus path={pathname} book={book}/>
    </details>
  </>
  return <>{bar}{!dashboard&&<Focus key={pathname} path={pathname} book={book}/>}</>
}
