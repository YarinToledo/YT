import {expect,it} from 'vitest'
import {workspace,workspaces,taskFor} from './workspaces6'
import pages from './pages.json'
it('has one host per original action and no nested task hosts',()=>{
 expect(workspaces).toHaveLength(17)
 expect(workspaces.flatMap(([, ...ids])=>ids as number[]).sort((a,b)=>a-b)).toEqual(pages.map((_,i)=>i+1))
 const tasks=pages.map(p=>taskFor(p.path)).filter(Boolean)
 expect(tasks).toHaveLength(21)
 for(const task of tasks)expect(taskFor(task!.host)).toBeNull()
 expect(taskFor('/agents?tool=journal')?.host).toBe('/journal')
 expect(taskFor('/agents?tool=portfolio')?.host).toBe('/long-term')
 expect(taskFor('/agents?tool=risk')?.host).toBe('/risk')
 expect(taskFor('/agents?s=CRM')?.symbol).toBe('CRM')
 expect(workspace(28)).toEqual(workspace(29))
 expect(workspace(12)).toEqual(workspace(11))
 expect(taskFor('/dashboard?learn=previous')).toBeNull()
})
