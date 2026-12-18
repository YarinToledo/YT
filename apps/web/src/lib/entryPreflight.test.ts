import { test } from 'vitest'
import assert from 'node:assert/strict'
import { entryPreflight } from './entryPreflight'
const baseline = {
 closedSessions: Array.from({length:11},(_,i)=>({day:'2026-12-'+String(i+1).padStart(2,'0'),close:10})),
 expectedLastSession:'2026-12-11', bid:10, ask:10.05, quoteAtMs:100000, nowMs:110000,
 session:'regular', delayed:false, orderSession:'2026-12-14', currentSession:'2026-12-14', newsReviewed:true
}
test('healthy, fresh, reviewed candidate passes',()=>assert.deepEqual(entryPreflight(baseline),{allowed:true,reasons:[]}))
test('XHG public closes plus synthetic quote and warmup flag collapse, price and extended hours',()=>{
 // Dec 1–7 warmup values and bid/ask are synthetic; Dec 8–16 closes are historical.
 const days=['01','02','03','04','07','08','09','10','11','14','15','16']
 const closes=[3.21,3.21,3.21,3.21,3.21,3.21,7.92,2.90,2.56,2.11,1.74,1.52]
 const r=entryPreflight({...baseline,closedSessions:days.map((d,i)=>({day:'2026-12-'+d,close:closes[i]})),
 expectedLastSession:'2026-12-16', bid:2.29,ask:2.30, session:'extended',orderSession:'2026-12-17',currentSession:'2026-12-17'})
 assert.deepEqual(r.reasons,['recent-spike-collapse','below-price-floor','outside-regular-session'])
})
test('no lookahead: stale history fails',()=>assert.ok(entryPreflight({...baseline,expectedLastSession:'2026-12-14'}).reasons.includes('history-unavailable')))
test('unknown or invalid quote fails closed',()=>{for(const overrides of [{bid:NaN},{delayed:true},{quoteAtMs:0},{quoteAtMs:120000},{ask:9}]) assert.ok(entryPreflight({...baseline,...overrides}).reasons.includes('no-fresh-quote'))})
test('spread, expired review and unreviewed news are separate blockers',()=>assert.deepEqual(entryPreflight({...baseline,ask:10.5,orderSession:'2026-12-11',newsReviewed:false}).reasons,['wide-spread','stale-order','news-not-reviewed']))
test('reject duplicate history and invalid price',()=>{for(const closedSessions of [baseline.closedSessions.slice(1),baseline.closedSessions.map((b,i)=>i===5?{...b,close:0}:b),baseline.closedSessions.map((b,i)=>i===5?baseline.closedSessions[4]:b)]) assert.ok(entryPreflight({...baseline,closedSessions}).reasons.includes('history-unavailable'))})
