import {product} from './product.mjs'
import {sectorReport} from './sectorReport.mjs'
import {collect,currentSurvey} from './sources.mjs'
import {remember18} from './v18.mjs'
async function rpc(name,body){
 const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
 const r=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/rpc/ttt_r1_'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(8000)})
 if(!r.ok)throw Error(name+r.status)
 return r.json()
}
Deno.serve(async req=>{
 const token=req.headers.get('x-private')||''
 if(req.method!=='POST'||token.length!==64||Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),v=>v.toString(16).padStart(2,'0')).join('')!==Deno.env.get('TTT_R1_CRON_SHA256'))return new Response(null,{status:403})
 let stage='input'
 try{
 const {sym,job}=await req.json()
 const {x,e:prior,h,revision}=await rpc('input',{symbol_in:sym})
 let memory=h,e=prior,kind='snapshot'
 if(x.symbol!==sym||x.m.day<prior.day||x.m.day>new Date().toISOString().slice(0,10))throw Error()
 const now=new Date().toISOString().slice(0,10)
 const responses={},errors={},deadline=Date.now()+80000
 let pending=prior.pending||null
 let secChecked=prior.secChecked||null
 const read=async u=>{
 const host=new URL(u).hostname
 try{
 if(new URL(u).hostname==='www.marketbeat.com')throw Error('undated')
 if(Date.now()>deadline)throw Error('timeout')
 const raw=await download(u,{SEC_CONTACT:Deno.env.get('SEC_CONTACT')})
 if(host==='data.sec.gov'&&u.includes('/submissions/')){
 responses[host]=true
 const issuer=JSON.parse(raw)
 if(+issuer.cik!==+x.cik||!issuer.tickers.includes(sym))throw Error('identity')
 const f=issuer.filings.recent
 pending=f.filingDate.filter((d,i)=>d>x.m.day&&d<=now&&['10-Q','10-K','8-K','20-F','6-K'].includes(f.form[i])).sort().at(-1)||null
 secChecked=new Date().toISOString()
 }
 if(['stockanalysis.com','finviz.com'].includes(host))responses[host]=raw
 return raw
 }catch(err){errors[host]=String(err.message).slice(0,12);throw err}
 }
 if(x.m.day!==prior.day||prior.checkedDay!==now||prior.missing?.includes('retry')||!prior.survey){
 stage='sources'
 const saved=prior.reviews.filter(v=>v.date<=x.m.day&&Date.parse(x.m.day)-Date.parse(v.date)<=30*86400000&&/^https:\/\/www\.fool\.com\/investing\//.test(v.url))
 const checked=new Set()
 const fresh=await collect(sym,String(x.cik),x.m.day,async u=>{
 let raw=await read(u)
 if(u.includes('fool.com/quote/')){
 const links=saved.map(v=>new URL(v.url).pathname).join(' ')
 raw=x.m.day===prior.day?links+' '+raw:raw+' '+links
 }
 if(saved.some(v=>v.url===u))checked.add(u)
 return raw
 })
 kind='refresh:docs='+fresh.docs.length+',articles='+fresh.reviews.length+',rechecked='+checked.size+',est='+Number(!!fresh.est)+',fin='+Number(!!fresh.finviz)+',pay='+Number(!!fresh.incentive)+',guide='+Number(!!(fresh.target||fresh.call))+',missing='+[...new Set(fresh.missing)].join('/')
 if(x.m.day===prior.day){
 for(const k of ['est','rating','second','exchange','outlook','pay','finviz','target','guidance','call','incentive','risks'])if(!fresh[k]&&prior[k])fresh[k]=prior[k]
 if(prior.docs.length>fresh.docs.length)fresh.docs=prior.docs
 if(prior.reviews.length>fresh.reviews.length)fresh.reviews=prior.reviews
 }
 e=fresh
 e.checkedDay=now
 if(!e.est||!e.finviz||!e.docs.length||!e.incentive||e.reviews.length<4||!(e.target||e.call))e.missing.push('retry')
 }
 if(!responses['data.sec.gov']&&!errors['data.sec.gov'])await read('https://data.sec.gov/submissions/CIK'+String(x.cik).padStart(10,'0')+'.json').catch(()=>{})
 if(e.day!==prior.day&&(!e.docs?.length||e.missing?.some(x=>x==='www.sec.gov'||x==='data.sec.gov')))throw Error('incomplete SEC')
 e.pending=pending;e.secChecked=secChecked;delete e.second
 if(!responses['stockanalysis.com']&&!errors['stockanalysis.com'])await read('https://stockanalysis.com/stocks/'+sym.toLowerCase()+'/forecast/').catch(()=>{})
 if(!responses['finviz.com']&&!errors['finviz.com'])await read('https://finviz.com/stock?t='+sym).catch(()=>{})
 const survey=currentSurvey(sym,responses['stockanalysis.com']||'',responses['finviz.com']||'',now)
 kind+=',pair='+(survey?.day||'unavailable')+',finStatus='+(errors['finviz.com']||'ok')
 const recent=survey||prior.survey
 if(recent&&recent.day>=x.m.day&&recent.day<=now){
 e.survey=recent
 if(recent.day===x.m.day&&recent.price===x.m.price){
 e.est=recent.est;e.rating=recent.rating;e.finviz=recent.fin
 }
 }
 stage='report'
 const db={get:async()=>memory,put:async(k,v)=>{memory=JSON.parse(v)}}
 const report=sectorReport(x,e)
 report.history18=await remember18(db,x.cik,report,true)
 const result=await product(x,e,report,db)
 for(const row of result.rows)if(!row.partial&&['ratingSites','estimates'].includes(row.id))row.notes.push('עותק שמור ליום '+e.day+' · הקישור החיצוני עשוי להציג נתונים חדשים יותר')
 if(e.survey?.day>x.m.day&&Date.parse(now)-Date.parse(e.survey.day)<=7*86400000)result.survey=e.survey
 result.pending=pending;result.secChecked=secChecked
 kind+=',secChecked='+Boolean(secChecked)
 stage='save'
 const ok=await rpc('finish',{sym,rev:revision,job,source:e,memory,result,kind})
 return new Response(null,{status:ok?204:409})
 }catch{return new Response(stage,{status:503})}
})
async function download(url,env){
 const host=new URL(url).hostname
 if(!['www.sec.gov','data.sec.gov','stockanalysis.com','www.fool.com','www.marketbeat.com','finviz.com'].includes(host)||!url.startsWith('https://'))throw Error('provider')
 const headers={}
 if(host.endsWith('.sec.gov')){
  if(!env.SEC_CONTACT)throw Error('contact')
  headers['User-Agent']='TTT Research '+env.SEC_CONTACT
  await new Promise(r=>setTimeout(r,250))
 }
 const r=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(9000)})
 if(!r.ok||Number(r.headers.get('content-length'))>12000000)throw Error('http'+r.status)
 const reader=r.body.getReader(),decoder=new TextDecoder()
 let total=0,s=''
 while(true){
  const {value,done}=await reader.read()
  if(done)break
  total+=value.length
  if(total>12000000){await reader.cancel();throw Error('size')}
  s+=decoder.decode(value,{stream:true})
 }
 return s+decoder.decode()
}
