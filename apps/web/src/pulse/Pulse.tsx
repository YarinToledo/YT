import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import { supabase } from '../lib/data'
import { portfolioSnapshot } from '../lib/portfolio'
import { install } from './chrome'

type Series = {symbol:string, points:[string,number][]}
async function loadSeries(symbols:string[]):Promise<Series[]> {
  const db=supabase
  if(!db)return []
  return Promise.all(symbols.map(async symbol=>{
    const {data,error}=await db.from('lt_prices').select('day,close').eq('symbol',symbol).order('day',{ascending:false}).limit(77)
    if(error)throw error
    return {symbol,points:(data||[]).reverse().map(({day,close}):[string,number]=>[day,Number(close)])}
  }))
}

function useClosingAccount(enabled:boolean) {
  const {trades,capital,cashFlows,flowsAvailable,hasData,loadedAt,error}=useStore()
  const key=enabled&&hasData&&flowsAvailable?JSON.stringify([loadedAt,...new Set(trades.filter(t=>t.status==='OPEN').map(t=>t.symbol))]):''
  const [result,set]=useState<{key:string,series:Series[]}>()
  useEffect(()=>{
    if(!key||result?.key===key)return
    let active=true
    loadSeries(JSON.parse(key).slice(1)).catch(()=>[]).then(series=>{if(active)set({key,series})})
    return ()=>{active=false}
  },[key,result])
  return useMemo(()=>{
    if(error||hasData&&!flowsAvailable)return null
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
  },[key,result,trades,capital,cashFlows,error,hasData,flowsAvailable])
}

export default function Pulse(){
  const {pathname,search,hash}=useLocation()
  const navigate=useNavigate()
  const nav=useRef(navigate)
  nav.current=navigate
  const [original,setOriginal]=useState(false)
  const shell=useRef<ReturnType<typeof install>|null>(null)
  const mini=pathname==='/mini'
  const active=!original&&!mini
  const path=pathname+search+hash
  const view=path==='/'?'/dashboard?learn='+(localStorage.getItem('ttt5-start')==='trading'?'trading':'home'):path==='/?classic=1'?'/':path
  const dashboard=view==='/dashboard'||view.startsWith('/dashboard?')
  const account=useClosingAccount(active&&dashboard)
  useLayoutEffect(()=>{
    if(!active)return
    const ui=install(p=>nav.current(p),()=>{setOriginal(true);nav.current('/?classic=1')})
    shell.current=ui
    return ()=>{ui.destroy();shell.current=null}
  },[active])
  useLayoutEffect(()=>{shell.current?.show(view,account)},[view,account,active])
  if(mini)return null
  if(original)return <button onClick={()=>{setOriginal(false);navigate('/dashboard?learn=home')}}>חזרה ל־TTT</button>
  if(dashboard&&!account)return <div role="status" dir="rtl" style={{textAlign:'center',padding:16}}>
    {account===null?'אין מספיק נתונים להשוואת שתי החזקות לפי שערי סגירה.':'בודק נתוני סגירה…'}
    {' '}<button onClick={()=>navigate('/#portfolio-detail')}>פתיחת התיק שלי</button></div>
  return null
}
