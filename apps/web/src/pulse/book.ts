import {useEffect,useState} from 'react'
import {supabase} from '../lib/data'
import type {Entry,Fund} from './insights'

// The private build substitutes a device-only adapter. Never use shared browser storage for authenticated accounts.
export async function fetchEntries():Promise<Entry[]> {
 if(!supabase)throw new Error()
 const entries:Entry[]=[]
 for(let start=0;;start+=500){
  const {data,error}=await supabase.from('decision_records').select('created_at,payload').order('created_at',{ascending:false}).order('id').range(start,start+499)
  if(error)throw error
  for(const row of data||[]){
   const p=row.payload
   if(typeof p?.text==='string'&&typeof p.trade==='string'&&['plan','during','review','practice','research'].includes(p.kind)&&['lesson','grade','snapshot','outcome'].every(k=>p[k]==null||typeof p[k]==='string'))entries.push({...p,date:row.created_at})
  }
  if(!data||data.length<500)return entries
 }
}
async function write(entry:Entry):Promise<Entry>{
 if(!supabase)throw new Error()
 const {data,error}=await supabase.from('decision_records').insert({payload:entry}).select('created_at').single()
 if(error||!data)throw error
 return {...entry,date:data.created_at}
}
async function coverage():Promise<Fund|undefined>{
 if(!supabase)return
 const {data}=await supabase.from('lt_reference').select('as_of,data').eq('key','qqq_nport').maybeSingle()
 if(data&&Array.isArray(data.data?.holdings))return {as_of:data.as_of,holdings:data.data.holdings.map((h:{s:string,pctVal:number})=>({symbol:h.s,pct:Number(h.pctVal)}))}
}
export function useBook(){
 const [entries,set]=useState<Entry[]>([])
 const [fund,setFund]=useState<Fund>()
 const [status,mark]=useState('loading')
 useEffect(()=>{
  let alive=true
  fetchEntries().then(a=>{if(alive){set(a);mark('ready')}}).catch(()=>{if(alive)mark('offline')})
  coverage().then(f=>{if(alive)setFund(f)}).catch(()=>{})
  return ()=>{alive=false}
 },[])
 async function save(item:Entry){
  if(status!=='ready')throw new Error()
  const stored=await write(item)
  set(a=>[stored,...a])
 }
 return {entries,fund,status,save}
}
export type Book=ReturnType<typeof useBook>
