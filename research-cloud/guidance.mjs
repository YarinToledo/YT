// Require a dated issuer release, explicit period, metric, currency and units.
// Never infer a forecast from an analyst estimate or an unlabeled comparison column.
export function guidance(text,doc,asOf){
 const age=(Date.parse(asOf)-Date.parse(doc.date))/86400000
 if(doc.form!=='8-K'||!(age>=0&&age<105)||!/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\//.test(doc.url))return null
 const s=text.replace(/&#8226;|&middot;|&#8203;|&#58;/g,' ').replace(/\s+/g,' ')
 if(/(?:withdraws?|withdrawing|suspends?|suspending|no longer (?:expects|provides?)) (?:its |our |previous )?(?:financial |revenue |quarterly )?(?:outlook|guidance|forecast)/i.test(s))return null
 const results=[]
 function add(period,year,metric,lo,hi,unit){
  if(!(lo>0&&hi>lo&&hi/lo<2&&year>=+asOf.slice(0,4)&&year<=+asOf.slice(0,4)+1))return
  results.push({period,year,metric,lo,hi,unit:unit.toLowerCase(),date:doc.date,url:doc.url})
 }
 const quarter=q=>['first','second','third','fourth'].indexOf(q.toLowerCase())+1
 for(const m of s.matchAll(/(?:We expect |Financial Outlook )?(first|second|third|fourth) quarter (20\d\d) (?:guidance )?(?:total )?(?:GAAP )?(revenue|net sales) (?:is expected to be|are expected to be|to be) (?:in the range of|between) \$([\d.]+)(?: (million|billion))?\s*(?:to|and|[-–])\s*\$?([\d.]+) (million|billion)\b/gi)){
  if(m[5]&&m[5].toLowerCase()!==m[7].toLowerCase())continue
  add(quarter(m[1]),+m[2],m[3].toLowerCase(),+m[4],+m[6],m[7])
 }
 for(const m of s.matchAll(/(?:For fiscal year (20\d\d), the Company (?:now )?expects|updated outlook for fiscal (20\d\d):) (?:total )?revenue of (?:between )?\$([\d.]+) (million|billion) (?:to|and) \$([\d.]+) \4\b/gi))
   add(0,+(m[1]||m[2]),'revenue',+m[3],+m[5],m[4])
 for(const m of s.matchAll(/(first|second|third|fourth) quarter (20\d\d) guidance metrics \(in millions\) low high total revenue \$\s*([\d.]+) \$\s*([\d.]+)/gi))
   add(quarter(m[1]),+m[2],'revenue',+m[3],+m[4],'million')
 return results.length===1?results[0]:null
}
