import {analyst16} from './v16.mjs'
import {observation18,update18} from './v18.mjs'
export function priority(a,h){
 return !!(a?.valid&&a.signals.all16&&h?.stronger)
}
// Only filings known before the evaluation date are eligible.
export function checkpoint(m,h=[]){
 const a=analyst16(m,{risk:'unknown'})
 if(!a.valid||m.filed>=m.day||h.some(o=>o.day>=m.day||o.end>=m.end))return null
 const o=observation18(m,a,{bear:'',warning:false},{gap:null})
 const review=update18(o,h)
 return {a,o,review,priority:priority(a,review),simple:m.revY>=.05&&m.fcf>0}
}
