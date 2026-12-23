import {decision13} from './v13.mjs'
import {allocate} from './transition.mjs'

// The price series ends at the decision close. Orders in a simulation use the following close.
export function marketState(series,day,previous){
 const xs=series.slice(-150)
 if(xs.some((x,i)=>!Number.isFinite(x.close)||x.close<=0||x.day>day||(i&&x.day<=xs[i-1].day)))throw Error('invalid market history')
 if(xs.length<150||xs.at(-1).day!==day)return {day,ready:false,scale:previous?.scale??1}
 const ma=xs.reduce((s,x)=>s+x.close,0)/150
 const r=xs.slice(-20).map((x,i)=>x.close/xs[129+i].close-1)
 const mean=r.reduce((s,x)=>s+x,0)/20
 const volatility=Math.sqrt(252*r.reduce((s,x)=>s+(x-mean)**2,0)/19)
 const below=xs.at(-1).close<ma
 const protect=below&&volatility>=(previous?.scale===.7?.20:.25)
 return {day,ready:true,ma,volatility,below,scale:protect?.7:1}
}
export function decision131(row,r,prev){
 const x=decision13(row,r,prev)
 const fresh=!prev||row.end>prev.end
 const healthy=row.valid&&r.v13.risk==='clear'&&row.fcf>0&&Number.isFinite(row.values[0])&&row.values[0]>=0
 const history=prev?.qualityAge??99
 x.qualityAge=r.v13.high?0:history+Number(fresh)
 // Defer a marginal rank-based exit only while fundamentals still support the thesis.
 if(prev?.held&&!x.keep&&healthy&&x.weak<=3&&x.qualityAge<=3&&x.score>=25){
  x.keep=x.held=true;x.reason='המשך החזקה בזכות איכות ותזרים'
 }
 return x
}
export function cycle131(c,reports,last){
 const actions=reports.map(r=>decision131(c.rows[r.symbol],r,last?.actions[r.symbol]))
 const chosen=actions.filter(a=>a.keep)
 for(const a of actions.filter(x=>x.enter).sort((a,b)=>b.priority-a.priority||a.symbol.localeCompare(b.symbol))){
  if(Object.values(c.rows).filter(r=>r.valid&&r.sector===a.sector).length<4||chosen.filter(x=>x.sector===a.sector).length>=2){a.reason='מגבלת ענף';continue}
  a.held=true;a.weak=0;a.reason='כניסה';chosen.push(a)
 }
 return {...allocate(chosen),actions:Object.fromEntries(actions.map(a=>[a.symbol,a]))}
}
export function exposure(basket,state){
 const scale=state?.scale??1
 if(![1,.7].includes(scale))throw Error('bad exposure')
 const weights=Object.fromEntries(Object.entries(basket.weights).map(([t,w])=>[t,w*scale]))
 return {weights,cash:1-Object.values(weights).reduce((s,v)=>s+v,0)}
}
