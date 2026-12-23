import {expect,it} from 'vitest'
import {estimate6} from './estimate6'
it('withholds thin or corrupt observations',()=>{
 for(const [targets,stops,days] of [[29,0,5],[40,3,4],[33,-1,7],[40,3,44]])expect(estimate6({targets,stops,days})).toBeNull()
})
it('updates a smoothed conditional rate without a 100% claim',()=>{
 expect(estimate6({targets:30,stops:0,days:5})).toBe(97)
 expect(estimate6({targets:30,stops:30,days:10})).toBe(50)
})
