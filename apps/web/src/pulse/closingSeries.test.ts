import {expect,it,vi} from 'vitest'
import {closingSeries} from './closingSeries'

const signal=new AbortController().signal
function rows(symbol:string,n=77){
  return Array.from({length:n},(_,i)=>({symbol,day:String(n-i),close:String(n-i)}))
}

it('uses one read for a full eight-symbol portfolio and preserves chronological prices',async()=>{
  const symbols='ABCDEFGH'.split('')
  const read=vi.fn(async (group:string[])=>group.flatMap(s=>rows(s)))
  const result=await closingSeries(symbols,read,signal)
  expect(read).toHaveBeenCalledTimes(1)
  expect(read).toHaveBeenCalledWith(symbols,616)
  expect(result.map(x=>x.symbol)).toEqual(symbols)
  expect(result[0].points[0]).toEqual(['1',1])
  expect(result[7].points[76]).toEqual(['77',77])
})
it('repairs a truncated calendar and never substitutes prices from another symbol',async()=>{
  const read=vi.fn(async (group:string[])=>group.length===1?rows(group[0]):[...rows('A',78),...rows('B',76)])
  const result=await closingSeries(['A','B'],read,signal)
  expect(read).toHaveBeenLastCalledWith(['B'],77)
  expect(result.map(r=>r.points.length)).toEqual([77,77])
  expect(result[0].points[0]).toEqual(['2',2])
})
it('falls back if combined reads fail and propagates a missing individual response',async()=>{
  const read=async (group:string[])=>{if(group.includes('B'))throw Error('offline');return rows('A')}
  await expect(closingSeries(['A','B'],read,signal)).rejects.toThrow('offline')
})
it('does not retry on cancellation',async()=>{
  const ctrl=new AbortController()
  const read=vi.fn(async()=>{ctrl.abort();throw Error('cancelled')})
  await expect(closingSeries(['A','B'],read,ctrl.signal)).rejects.toThrow('cancelled')
  expect(read).toHaveBeenCalledTimes(1)
})
it('handles multiple batches below the API cap',async()=>{
  const names=Array.from({length:26},(_,i)=>String(i))
  const read=vi.fn(async (group:string[],limit:number)=>{expect(limit).toBeLessThan(1000);return group.flatMap(s=>rows(s))})
  expect((await closingSeries(names,read,signal)).map(x=>x.symbol)).toEqual(names)
  expect(read).toHaveBeenCalledTimes(3)
})
