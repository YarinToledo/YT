const n=Number.isFinite
export const modes15=['split15','range15','sector15','size15','all15']
export function bands(v){
 const sector=v.extension?.gap
 const usable=[sector,v.gap].filter(n)
 if(!usable.length||v.extension?.model?.startsWith('הפסד'))return null
 const center=usable.reduce((s,x)=>s+x,0)/usable.length
 return {low:.8*(1+Math.min(...usable))-1,base:center,high:1.2*(1+Math.max(...usable))-1}
}
export function discovery(row,v){
 return !!(v.extension?.discover&&row.valid&&row.score>=35&&row.parts.filter(n).length>=4)
}
export function extraSlot(a,cohort,active){
 return active&&a.quality15&&cohort.length===2&&cohort.every(x=>x.quality15)
}
export function size15(basket,chosen){
 const weights={...basket.weights}
 for(const a of chosen){
  const risk=a.caution15?.6:1
  const info=a.coverage15
  weights[a.symbol]*=risk*(.65+.35*info)
 }
 const sum=xs=>xs.reduce((s,t)=>s+weights[t],0)
 return {weights,cash:1-sum(Object.keys(weights)),sectors:basket.sectors.map(s=>({...s,weight:sum(chosen.filter(a=>a.sector===s.sector).map(a=>a.symbol))}))}
}
// A suspended holding cannot finance other positions. A cash merger releases
// consideration only at settlement; cancellation needs explicit zero recovery.
export function settle15(lot,day,event){
 if(!event||event.symbol!==lot.symbol||!event.source||!/^\d{4}-\d{2}-\d{2}$/.test(event.date)||!n(event.amount)||event.amount<0||!n(lot.units)||lot.units<0)throw Error('invalid corporate action')
 if(lot.closed||day<event.date)return {lot,cash:0}
 return {lot:{...lot,closed:true,units:0},cash:lot.units*event.amount}
}
