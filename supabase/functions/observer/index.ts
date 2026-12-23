import {brief} from './brief.ts'
import {replay,type Input} from './engine.ts'
import {addSessions} from '../_shared/scan/marketClock.ts'

async function db(path:string,body?:unknown){
 const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
 const res=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/'+path,{
  headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
  method:body?'POST':'GET',body:body?JSON.stringify(body):undefined
 })
 if(!res.ok)throw Error('Observer data request failed '+res.status)
 return await res.json()
}
Deno.serve(async(req)=>{
 const ticket=req.headers.get('x-observer-ticket')
 if(req.method!=='POST'||!ticket||!/^[a-f0-9-]{36}$/.test(ticket)||!await db('rpc/claim_observer_tick',{ticket}))return new Response(null,{status:403})
 const jobs=await db('observer_jobs?select=scope,day,revision&order=changed,day&limit=6')
 let done=0,failed=0
 for(const job of jobs){
  try{
   const {scope,day,revision}=job
   const inputs:Input[]=[]
   let cursor=0
   for(;;){
    const rows=await db('observer_events?select=id,day,symbol,kind,at,stamp,bars&scope=eq.'+encodeURIComponent(scope)+'&day=gte.'+day+'&day=lte.'+addSessions(day,5)+'&id=gt.'+cursor+'&order=id&limit=250')
    if(!rows.length)break
    inputs.push(...rows);cursor=rows[rows.length-1].id
   }
   const report=replay(inputs,scope==='IBKR'?'IBKR':'FMP',Date.now(),day)
   if(await db('rpc/finish_observation',{p_scope:scope,p_day:day,p_revision:revision,p_report:{...report,brief:brief(day,inputs,report.records,report.invalid)}}))done++
  }catch(e){console.error('Observer job failed',e instanceof Error?e.name:'error');failed++}
 }
 return Response.json({done,failed},{status:failed?503:200})
})
