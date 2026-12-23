export function estimate6({targets,stops,days}:{targets:number;stops:number;days:number}){
 const n=targets+stops
 if(![targets,stops,days].every(k=>Number.isSafeInteger(k)&&k>=0)||n<30||days<5||days>n)return null
 return Math.round(100*(targets+1)/(n+2))
}
