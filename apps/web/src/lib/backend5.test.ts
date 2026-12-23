import {it,expect,vi} from 'vitest'
const rpc=vi.hoisted(()=>vi.fn())
vi.mock('./data',()=>({supabase:{rpc}}))
import {readBackend5} from './backend5'

it('only skips a missing v6 RPC temporarily and preserves revisions on fallback', async()=>{
 vi.stubEnv('VITE_TTT5','1')
 const now=vi.spyOn(performance,'now').mockReturnValue(100)
 const ok={data:{revision:'abc',unchanged:true}}
 const reply=(result:unknown)=>({abortSignal:async()=>result})
 try{
  rpc.mockReturnValueOnce(reply({error:{code:'42501'}}))
  expect(await readBackend5('abc')).toBeNull()
  rpc.mockReturnValueOnce(reply({error:{code:'PGRST202'}})).mockReturnValue(reply(ok))
  expect(await readBackend5('abc')).toEqual({same:true})
  expect(await readBackend5('other')).toBeNull()
  now.mockReturnValue(60101)
  expect(await readBackend5('abc')).toEqual({same:true})
  expect(rpc.mock.calls.map(c=>c[0])).toEqual(['account_v6','account_v6','account_v51','account_v51','account_v6'])
  expect(rpc.mock.calls[3][1].known_version).toBe('other')
 }finally{now.mockRestore();vi.unstubAllEnvs()}
})

it('uses only the installed account endpoint when the release pins v51',async()=>{
 vi.stubEnv('VITE_TTT5','1')
 vi.stubEnv('VITE_TTT_ACCOUNT_API','account_v51')
 rpc.mockReset()
 rpc.mockReturnValue({abortSignal:async()=>({data:{revision:'active',unchanged:true}})})
 try {
  expect(await readBackend5('active')).toEqual({same:true})
  expect(rpc.mock.calls.map(c=>c[0])).toEqual(['account_v51'])
 } finally {vi.unstubAllEnvs()}
})
