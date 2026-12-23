import {statements} from './patient.mjs'
import {commercial} from './relative.mjs'
import {guidance} from './guidance.mjs'
import {drivers} from './horizon.mjs'
import {eventFlags} from './winners.mjs'
import {secondSurvey,transcript,view} from './independent.mjs'
const plain=s=>s.replace(/<(script|style|ix:header)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&nbsp;|&#160;|\s+/g,' ').replace(/ +/g,' ')
export async function collect(symbol,cik,day,get){
 if(!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)||!/^\d{1,10}$/.test(cik))throw Error('identity')
 const base='https://stockanalysis.com/stocks/'+symbol.toLowerCase()+'/forecast/'
 const sec='https://data.sec.gov/submissions/CIK'+String(cik).padStart(10,'0')+'.json'
 const mb='https://www.marketbeat.com/stocks/NASDAQ/'+symbol+'/forecast/'
 const fool='https://www.fool.com/quote/nasdaq/'+symbol.toLowerCase()+'/'
 const result={symbol,day,docs:[],reviews:[],sec,base,mb,missing:[]}
 async function load(url){
  try{return await get(url)}catch{result.missing.push(new URL(url).hostname);return ''}
 }
 const raw=await load(sec)
 const company=raw?JSON.parse(raw):null
 if(company){
  if(+company.cik!==+cik||!company.tickers.includes(symbol))throw Error('issuer mismatch')
  result.exchange=company.exchanges[company.tickers.indexOf(symbol)]
  const f=company.filings.recent
  for(const forms of [['10-Q','10-K','20-F','40-F'],['10-K'],['DEF 14A'],['8-K']]){
   const i=f.form.findIndex((v,i)=>forms.includes(v)&&f.filingDate[i]<=day&&(v!=='8-K'||f.items[i].includes('2.02')))
   if(i<0)continue
   const id=f.accessionNumber[i].replaceAll('-',''),doc=f.primaryDocument[i]
   if(!/^\d{18}$/.test(id)||!/^[-\w.]+\.html?$/.test(doc))continue
   const root='https://www.sec.gov/Archives/edgar/data/'+Number(cik)+'/'+id+'/'
   let url=root+doc
   if(f.form[i]==='8-K'){
    const idx=await load(root+f.accessionNumber[i]+'-index.html')
    const name=idx.match(/href="[^"]*\/([\w.-]+\.htm)"[^>]*>[^<]*<\/a><\/td>\s*<td[^>]*>EX-99/i)?.[1]
    if(name)url=root+name
   }
   const d={form:f.form[i],date:f.filingDate[i],url}
   if(result.docs.some(previous=>previous.url===url))continue
   result.docs.push(d)
   const content=plain(await load(url))
   result.statements=[...(result.statements||[]),...statements(content,d,day)]
   if(d.form==='8-K'){result.commercial=commercial(content,d,day);result.guidance=guidance(content,d,day);result.eventFlags=eventFlags(content,d,day);result.drivers=drivers(content,d,day)}
   if(d.form==='DEF 14A'){
    const tsr=content.match(/(?:PSU payout depends on|performance stock awards.{0,15}include|performance-based RSUs that vest depends|3.year relative TSR.{0,35}Base Compensation Plan).{0,110}(?:relative total shareholder return|relative TSR|at Stretch)/i)
    if(tsr&&Date.parse(day)-Date.parse(d.date)<400*86400000){
     const index=content.match(/(?:relative total shareholder return|relative TSR).{0,95}S&P (100|500)\b/i)
     result.incentive={benchmark:index?.[1]||null,threeYear:/3.year relative TSR/i.test(content),date:d.date}
    }
    result.pay=[[/relative (total shareholder return|TSR)/i,'תשואה יחסית לבעלי מניות'],[/performance (stock|share) units/i,'יחידות מניה תלויות ביצועים'],[/annual cash incentive/i,'מענק שנתי במזומן']].filter(([p])=>p.test(content)).map(x=>x[1])
   }else{
    const guide=content.match(/outlook for the (first|second|third|fourth) quarter of fiscal (20\d\d)[^.]{0,130}revenue is expected to be \$([\d.]+) billion, plus or minus ([\d.]+)%/i)
    if(guide&&d.form==='8-K'&&Date.parse(day)-Date.parse(d.date)<105*86400000&&+guide[3]>0&&+guide[4]<100){
      result.target={q:['first','second','third','fourth'].indexOf(guide[1].toLowerCase())+1,fy:+guide[2],revenue:+guide[3],delta:+guide[4],date:d.date,url}
    }
    const forward=content.match(/(?:we expect|we anticipate|is expected to be|our outlook)[^.]{0,140}(?:revenue|capital expenditures|gross margin|\$\s?\d+)[^.]{0,70}/i)
    if(forward)result.outlook={url,date:d.date,subject:/capital expenditures/i.test(forward[0])?'השקעות הון':/revenue/i.test(forward[0])?'הכנסות':'תחזית כספית'}
    if(d.form!=='8-K')result.risks=[[/export controls?/i,'מגבלות יצוא'],[/supply chain/i,'שרשרת האספקה'],[/cybersecurity/i,'אבטחת מידע'],[/foreign exchange/i,'מטבע חוץ']].filter(([p])=>p.test(content)).map(x=>x[1])
   }
  }
 }
 const s=plain(await load(base))
 Object.assign(result,forecast(s,symbol,day))
 const m=result.exchange==='Nasdaq'?plain(await load(mb)):''
 const r=m.match(/Based on (\d+) Wall Street analysts[^.]{0,200}consensus rating of "([A-Za-z ]+)/i)
 if(r&&m.includes('('+symbol+')')&&m.includes('12 months'))result.second={count:+r[1],rating:r[2]}
 const index=await load(result.exchange==='NYSE'?fool.replace('/nasdaq/','/nyse/'):fool)
 const fin='https://finviz.com/stock?t='+symbol
 result.finviz=secondSurvey(await load(fin),symbol,day,fin)
 if(!result.target)result.call=await transcript(index,symbol,day,result.docs.find(d=>d.form==='8-K'),load)
 const links=[...new Set(index.match(/\/investing\/20\d\d\/\d\d\/\d\d\/[a-z0-9-]+\//g)||[])]
 const companyWord=company?.name?.split(/[^a-zA-Z]/)[0]?.toLowerCase()
 const mentions=v=>v.includes(' '+symbol+' ')||v.includes('('+symbol)||(companyWord?.length>=4&&v.toLowerCase().split(/[^a-z]+/).includes(companyWord))
 const authors=new Set()
 for(const path of links.slice(0,7)){
  const date=path.slice(11,21).replaceAll('/','-')
  if(!(Date.parse(day)-Date.parse(date)>=0&&Date.parse(day)-Date.parse(date)<=30*86400000))continue
  const url='https://www.fool.com'+path,body=await load(url)
  const author=body.match(/name="author" content="([^"]{2,80})"/)?.[1]
  const paragraphs=[...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(v=>plain(v[1])).filter(t=>t.length>60&&t.length<900&&!/(?:has|have|holds) (?:no |a )?positions? in|disclosure|stock advisor/i.test(t))
  if(!author||authors.has(author)||!paragraphs.some(mentions))continue
  const hit=view(paragraphs,mentions,companyWord)
  if(!hit)continue
  authors.add(author);result.reviews.push({url,author,date,...hit})
 }
 return result
}

function forecast(s,symbol,day){
 const result={}
 const ref=s.match(/At close: ([A-Za-z]+ \d+, \d{4})/)
 if(s.includes('('+symbol+')')&&ref&&Date.parse(ref[1]+' UTC')===Date.parse(day)){
  const a=s.match(/EPS This Year ([.\d]+) from ([.\d]+)/),b=s.match(/EPS Next Year ([.\d]+) from ([.\d]+)/),n=s.match(/No. Analysts (?:- )+(\d+) Upgrade/),y=s.match(/FY (\d+)E/)
  if(a&&b&&n&&y&&b[2]===a[1]&&s.includes('non-GAAP')&&[a[1],a[2],b[1]].every(v=>Number.isFinite(+v)))result.est={year:+y[1],count:+n[1],eps:[+a[2],+a[1],+b[1]]}
  const r=s.match(/According to (\d+) analysts polled by S&P Global,[^"]{1,160}"([A-Za-z ]+)"/)
  if(r)result.rating={count:+r[1],rating:r[2]}
 }

 return result
}
// Later observations are separate from the cut-off report and never enter scoring.
export function currentSurvey(symbol,baseRaw,finRaw,today){
 const s=plain(baseRaw)
 const ref=s.match(/([0-9,.]+) [+-]?[0-9,.]+ \([+-]?[0-9,.]+%\) At close: ([A-Za-z]+ \d+, \d{4})/)
 if(!ref)return null
 const stamp=Date.parse(ref[2]+' UTC')
 if(!Number.isFinite(stamp)||stamp>Date.parse(today)||Date.parse(today)-stamp>7*86400000)return null
 const day=new Date(stamp).toISOString().slice(0,10),price=Number(ref[1].replaceAll(',',''))
 const {rating,est}=forecast(s,symbol,day)
 const fin=secondSurvey(finRaw,symbol,day,'https://finviz.com/stock?t='+symbol)
 if(!rating||!est||!fin||fin.price!==price||!(price>0)||!(rating.count>0&&est.count>0))return null
 return {day,price,rating,est,fin,base:'https://stockanalysis.com/stocks/'+symbol.toLowerCase()+'/forecast/'}
}
