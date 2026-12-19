import {expect,it} from 'vitest'
import {validClose} from './researchClose'
const now=Date.parse('2026-12-19T12:00:00Z')
const row={symbol:'MP',close:'39.54',day:'2026-12-18'}
it('accepts the last completed US session over a weekend',()=>{
 expect(validClose('MP',row,now)).toMatchObject({close:39.54,time:Date.parse('2026-12-18T21:00:00Z')})
})
it('rejects stale, intraday, mismatched and invalid quotes',()=>{
 for(const r of [{...row,symbol:'AA'},{...row,day:'2026-12-14'},{...row,day:'2026-12-19'},{...row,close:'0'},null])expect(validClose('MP',r,now)).toBeNull()
 expect(validClose('MP',row,Date.parse('2026-12-18T18:00Z'))).toBeNull()
})
