import {it,expect,vi} from 'vitest'
const rpc=vi.hoisted(()=>vi.fn())
vi.mock('./data',()=>({supabase:{rpc}}))
import {readBackend5} from './backend5'

// The release keeps account_v6 off (retryV6At is Infinity): only account_v51 is read, however much time passes.
it('reads only account_v51 while v6 is off, and preserves revisions', async()=>{
 vi.stubEnv('VITE_TTT5','1')
 const now=vi.spyOn(performance,'now').mockReturnValue(100)
 const ok={data:{revision:'abc',unchanged:true}}
 const reply=(result:unknown)=>({abortSignal:async()=>result})
 try{
  rpc.mockReturnValueOnce(reply({error:{code:'42501'}}))
  expect(await readBackend5('abc')).toBeNull()
  rpc.mockReturnValueOnce(reply({error:{code:'PGRST202'}})).mockReturnValue(reply(ok))
  expect(await readBackend5('abc')).toBeNull()
  expect(await readBackend5('abc')).toEqual({same:true})
  expect(await readBackend5('other')).toBeNull()
  now.mockReturnValue(Number.MAX_SAFE_INTEGER)
  expect(await readBackend5('abc')).toEqual({same:true})
  expect(rpc.mock.calls.map(c=>c[0])).toEqual(Array(5).fill('account_v51'))
  expect(rpc.mock.calls.map(c=>c[1].known_version)).toEqual(['abc','abc','abc','other','abc'])
 }finally{now.mockRestore();vi.unstubAllEnvs()}
})
