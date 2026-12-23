type Price = {symbol:string,day:string,close:number|string}
type Series = {symbol:string, points:[string,number][]}
type Read = (symbols:string[],limit:number)=>Promise<Price[]>
const depth=77

// Keep the same latest 77 rows per symbol as individual reads. A halt or
// different trading calendar can push one symbol past the shared row limit.
export async function closingSeries(symbols:string[],read:Read,signal:AbortSignal):Promise<Series[]> {
  if(symbols.length<2)return []
  async function batch(group:string[]):Promise<Series[]> {
    signal.throwIfAborted()
    const single=group.length===1
    const limit=depth*group.length
    let rows:Price[]
    try {
      rows=await read(group,limit)
    } catch(error) {
      if(single||signal.aborted)throw error
      return (await Promise.all(group.map(symbol=>batch([symbol])))).flat()
    }
    return Promise.all(group.map(async symbol=>{
      const history=rows.filter(r=>r.symbol===symbol).slice(0,depth)
      if(!single && history.length<depth)return (await batch([symbol]))[0]
      const points=history.reverse().map(({day,close}):[string,number]=>[day,Number(close)])
      return {symbol,points}
    }))
  }
  // Keep each request below the API's 1000-row cap.
  const groups=[]
  for(let i=0;i<symbols.length;i+=12)groups.push(batch(symbols.slice(i,i+12)))
  return (await Promise.all(groups)).flat()
}
