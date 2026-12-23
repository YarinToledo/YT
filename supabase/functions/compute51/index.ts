import {compute51} from './rules.js'
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'private, no-store'}
const send=(data:unknown,status=200)=>Response.json(data,{status,headers:cors})
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:cors})
 if(req.method!=='POST'||!req.body)return send(null,405)
 const auth=req.headers.get('authorization'),url=Deno.env.get('SUPABASE_URL'),apikey=Deno.env.get('SUPABASE_ANON_KEY')
 if(!auth||!url||!apikey)return send(null,401)
 let stage='auth'
 try{
  const check=await fetch(url+'/auth/v1/user',{headers:{authorization:auth,apikey},signal:AbortSignal.timeout(2000)})
  await check.body?.cancel()
  if(!check.ok)return send(null,401)
  stage='read'
  const reader=req.body.getReader(),decoder=new TextDecoder()
  let n=0,body=''
  while(true){
   const {value,done}=await reader.read()
   if(done)break
   n+=value.byteLength
   if(n>2000000){await reader.cancel();return send(null,413)}
   body+=decoder.decode(value,{stream:true})
  }
  const payload=JSON.parse(body+decoder.decode())
  stage='calculate'
  return send({mode:payload.mode,result:compute51(payload)})
 }catch{return send({stage},stage==='auth'?503:400)}
})
