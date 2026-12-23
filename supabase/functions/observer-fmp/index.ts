import {rememberCoverage} from '../_shared/coverage.ts'
import {fmpSymbol,errorText} from '../market-data/quotes.ts'
import {calendarKnown,isSessionDay} from '../_shared/scan/marketClock.ts'
import {recentMovers} from '../_shared/scan/strategyScan.ts'
const FMP='https://financialmodelingprep.com/stable'
async function runScan(key: string, extra: string[], userId: string) {
  const SYM = /^[A-Z]{1,5}$/ // common stocks only (skips warrants, units, foreign suffixes)
  const lists: Record<string, string> = { gainers: 'biggest-gainers', actives: 'most-actives' }
  const errors: Record<string, string> = {}
  const pool = new Map<string, { symbol: string; name: string | null; source: string[] }>()
  await Promise.all(Object.entries(lists).map(async ([name, path]) => {
    try {
      const r = await fetch(`${FMP}/${path}?apikey=${key}`)
      const d = await r.json().catch(() => null)
      if (!r.ok || !Array.isArray(d)) { errors[name] = `${r.status}: ${String((d as Record<string, unknown> | null)?.['Error Message'] ?? '').slice(0, 120)}`; return }
      // deno-lint-ignore no-explicit-any
      for (const q of d as any[]) {
        const sym = String(q.symbol ?? '').toUpperCase()
        const price = Number(q.price)
        if (!SYM.test(sym) || !(price >= 3)) continue
        const ex = String(q.exchange ?? '').toUpperCase()
        if (ex && !/NASDAQ|NYSE|AMEX/.test(ex)) continue
        const cur = pool.get(sym) ?? { symbol: sym, name: q.name ?? null, source: [] as string[] }
        cur.source.push(name)
        pool.set(sym, cur)
      }
    } catch (e) { errors[name] = errorText(e, [key]) }
  }))
  for (const s of extra) {
    const sym = String(s).toUpperCase()
    if (!/^[A-Z0-9.\-]{1,12}$/.test(sym)) continue
    const cur = pool.get(sym) ?? { symbol: sym, name: null, source: [] as string[] }
    cur.source.push('watchlist')
    pool.set(sym, cur)
  }
  // Cap history requests to protect the free plan's daily quota.
  // Symbols the app asked for (watchlist, TWS scanner, index ETFs, recent movers; at most 20) always make the cut.
  const asked = (c: { source: string[] }) => Number(c.source.includes('watchlist'))
  const picked = [...pool.values()].sort((a, b) => asked(b) - asked(a) || b.source.length - a.source.length).slice(0, 30)
  const from = new Date(Date.now() - 420 * 86_400_000).toISOString().slice(0, 10)
  const results = await Promise.all(picked.map(async c => {
    try {
      const r = await fetch(`${FMP}/historical-price-eod/full?symbol=${encodeURIComponent(fmpSymbol(c.symbol))}&from=${from}&apikey=${key}`)
      const d = await r.json().catch(() => null)
      // deno-lint-ignore no-explicit-any
      const rows: any[] = Array.isArray(d) ? d : (d?.historical ?? [])
      if (!r.ok || rows.length === 0) return { ...c, error: `${r.status}` }
      const bars = rows.map(x => [String(x.date), +x.open, +x.high, +x.low, +x.close, +x.volume]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
      return { ...c, bars }
    } catch (e) { return { ...c, error: errorText(e, [key]) } }
  }))
  const fetchedAt = new Date().toISOString()
  const events = results.flatMap(c => {
    if (!('bars' in c) || !c.bars?.length) return []
    const day = c.bars[c.bars.length - 1][0]
    return [{ owner_id: userId, kind: 'daily_scan', day, at: fetchedAt, symbol: c.symbol, bars: c.bars.slice(-57) }]
  })
  let archived = false
  if (events.length) {
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    try {
      const r = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/observer_events', {
        method: 'POST', headers: { apikey: service, Authorization: 'Bearer ' + service, 'Content-Type': 'application/json' },
        body: JSON.stringify(events), signal: AbortSignal.timeout(5000),
      })
      archived = r.ok
    } catch { /* do not block access to market data when archiving fails */ }
    if (!archived) console.error('FMP observer archive unavailable')
  }
  const coverageSaved=await rememberCoverage(userId,fetchedAt,'scheduled',results)
  return {requested:picked.length,available:events.length, archived, coverageSaved, listFailures:Object.keys(errors).length,
   days:[...new Set(events.map(e=>e.day))],denied:results.filter(r=>'error' in r && r.error==='402').length}
}
async function db(path:string, body?:unknown, method=body?'POST':'GET'){
 const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
 const res=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/'+path,{
  headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
  method,body:body?JSON.stringify(body):undefined
 })
 if(!res.ok)throw Error('Database request failed '+res.status)
 return method==='PATCH'?null:await res.json()
}
Deno.serve(async req=>{
 const ticket=req.headers.get('x-observer-ticket')
 if(req.method!=='POST'||!ticket||!/^[a-f0-9-]{36}$/.test(ticket))return new Response(null,{status:403})
 const [run]=await db('rpc/claim_fmp_run',{ticket})
 if(!run)return new Response(null,{status:403})
 const finish=async(result:object,status=200)=>{
   await db('observer_fmp_runs?id=eq.'+ticket,{result},'PATCH')
   return Response.json(result,{status})
 }
 const {day,owner_id}=run
 if(!calendarKnown(day)||!isSessionDay(day))return finish({skipped:true})
 const key=Deno.env.get('FMP_API_KEY')
 if(!key)return finish({error:'provider not configured'},503)
 try{
  const since=new Date(Date.now()-5*86400000).toISOString().slice(0,10)
  const watch=await db('watchlist?select=symbol&user_id=eq.'+owner_id+'&order=created_at&limit=20')
  const rows=await db('market_signals?select=kind,symbol,payload&kind=in.(hot_snapshot,orb,heartbeat)&trading_day=gte.'+since+'&order=created_at.desc&limit=200')
  const picks=new Set<string>()
  for(const r of rows){
   const items=r.kind==='orb'?[r]:r.kind==='hot_snapshot'?r.payload?.items:[]
   if(Array.isArray(items))for(const x of items)if(/^[A-Z]{1,5}$/.test(x?.symbol))picks.add(x.symbol)
  }
  const past=await db('observer_events?select=symbol,bars&scope=eq.'+owner_id+'&day=gte.'+since+'&order=id.desc&limit=300')
  const movers=recentMovers(past.map((x:{symbol:string,bars:[string,number,number,number,number,number][]})=>({symbol:x.symbol,bars:x.bars.map(([date,open,high,low,close,volume])=>({date,open,high,low,close,volume}))})))
  const extra=[...new Set([...Array.from(picks).slice(0,12),'QQQ','SPY',...movers,...watch.map((w:{symbol:string})=>w.symbol)])].slice(0,20)
  const result=await runScan(key,extra,owner_id)
  return finish(result,result.archived?200:503)
 }catch{return finish({error:'scan unavailable'},503)}
})
