import {it,expect} from 'vitest'
import {areas,rooms,extras,sectionFor} from './rooms6'
import pages from './pages.json'
it('organizes all original routes and the direct ticket exactly once',()=>{
 expect(rooms).toHaveLength(8)
 expect(areas).toHaveLength(5)
 expect([...rooms,...extras].flatMap(r=>r[1]).sort((a,b)=>a-b)).toEqual(Array.from({length:pages.length+1},(_,i)=>i+1))
 expect(areas.map((_,k)=>rooms.filter((_,i)=>sectionFor(i)===k).length)).toEqual([1,3,2,1,1])
})
