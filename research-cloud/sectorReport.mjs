import {research,respond} from './automatic.mjs'
import {rankSector,relative} from './relative.mjs'

// Comparable metrics only. Never fetch other issuers' documents during a single-company request.
export function sectorReport(x,e,inputs){
 const report=research(x,e,inputs),m=x.m
 if(!m.sector||!Array.isArray(x.sectorMetrics))return report
 const rows=[report.relative],names=new Set([x.symbol])
 for(const peer of x.sectorMetrics){
  if(!peer?.s||names.has(peer.s)||peer.sector!==m.sector||peer.day!==m.day||!peer.durability)continue
  names.add(peer.s)
  rows.push(relative(peer,{},{selected:false},{capped:false}))
 }
 if(rows.filter(r=>r.valid).length<4)return report
 const row=rankSector(rows).rows.find(r=>r.symbol===x.symbol)
 report.sectorReview={...row,count:rows.length}
 return report
}
export function sectorAnswer(report,q){
 if(!report.sectorReview||!/דירוג ענפי|מיקום בענף/.test(q))return respond(report,q)
 const r=report.sectorReview
 return r.text+'. '+(r.rank?'מקום '+r.rank+' בין העומדות בסף. ציון '+r.score.toFixed(1)+' מתוך 100. ':'')+'קבוצת ההשוואה כוללת '+r.count+' חברות. הדירוג מבוסס על נתוני הדוחות הזמינים באותו יום.'
}
