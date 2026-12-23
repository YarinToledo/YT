import {calendarKnown,etDay,etInstant,prevSessionDay,sessionInfo} from './scan/marketClock.ts'

export function coveredDay(now:number) {
  const day=etDay(now)
  if(!calendarKnown(day))return null
  const close=sessionInfo(day).closeEt
  const completed=close && now>=etInstant(day,close) ? day : prevSessionDay(day)
  return calendarKnown(completed)?completed:null
}

export async function rememberCoverage(owner_id:string,requested_at:string,origin:'manual'|'scheduled',
  results:{symbol:string;error?:string}[]){
  try {
    const session_day=coveredDay(Date.parse(requested_at))
    if(!session_day || !results.length)return false
    const closed_at=new Date(etInstant(session_day,sessionInfo(session_day).closeEt!)).toISOString()
    const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const symbols=results.map(r=>r.symbol)
    const denied=results.filter(r=>r.error==='402').map(r=>r.symbol)
    const res=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/scan_coverage',{
      method:'POST',headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},
      body:JSON.stringify({owner_id,requested_at,origin,session_day,closed_at,symbols,denied}),signal:AbortSignal.timeout(3000)
    })
    return res.ok
  }catch{return false}
}
