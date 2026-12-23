import {patientCycle} from './patient.mjs'
// Keep the pre-registered model intact and allow a separate shadow comparison.
export function policyCycle(c,reports,previous,mode='watch'){
 if(!['watch','full'].includes(mode)||previous&&previous.mode!==mode)throw Error('policy mismatch')
 const inputs=mode==='full'?reports:reports.map(r=>({...r,development:{...r.development,early:false}}))
 const basket=patientCycle(c,inputs,previous)
 return {...basket,mode,watchlist:reports.filter(r=>r.development.early).map(r=>r.symbol)}
}

import {decision} from './patient.mjs'
// Keep the observation out of both the entry score and the two-filing exit counter.
export function watchDecision(row,development,previous){
 return decision(row,{...development,early:false},previous)
}
export function observation(row,d,previous){
 const active=d.early===true
 const known=active||(d.complete??!!(row.valid&&[...row.values.slice(0,3),d.delta,row.fcf].every(Number.isFinite)))
 const prior=previous?.active
 const status=!known?'unknown':active?prior?'continuing':'new':prior?'cleared':'inactive'
 return {status,day:row.day,end:row.end,active:known?active:prior??null,
  since:known&&!active?null:previous?.since??(active?row.day:null),
  label:({new:'איתות צמיחה חדש',continuing:'האיתות נמשך',cleared:'האיתות הסתיים',inactive:'אין איתות',unknown:'חסר מידע לאימות'})[status]}
}
