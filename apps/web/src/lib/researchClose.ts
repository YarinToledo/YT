import { etInstant, minToTime, sessionInfo } from './marketClock'
import { ibkrFreshFrom } from './ibkrPrices'
export function validClose(symbol:string,row:{symbol:string;day:string;close:number|string}|null,now:number){
 if(!row||!symbol||row.symbol!==symbol||!/^\d{4}-\d{2}-\d{2}$/.test(row.day)||row.day<ibkrFreshFrom(now))return null
 const close=Number(row.close), minutes=sessionInfo(row.day).closeMin
 if(!Number.isFinite(close)||close<=0||minutes==null)return null
 const time=etInstant(row.day,minToTime(minutes))
 if(!Number.isFinite(time)||time>now)return null
 const dt=new Date(time)
 return {symbol,close,day:row.day,time,local:new Date(time-dt.getTimezoneOffset()*60000).toISOString().slice(0,16)}
}
