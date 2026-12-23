import {expect,it} from 'vitest'
import {draftMap,validSymbol,draftFilled} from './draft6'
it('isolates in-memory work by account',()=>{
 const account=()=>{},b=()=>{}
 draftMap(account).set('newA',{sym:'A'})
 expect(draftMap(account).get('newA').sym).toBe('A')
 expect(draftMap(b).has('newA')).toBe(false)
})
it('ignores unstarted forms, preserving older drafts',()=>{
 const blank={entry:'',stop:'',target:'',note:' '}
 expect(draftFilled(blank)).toBe(false)
 expect(draftFilled({...blank,entry:'123'})).toBe(true)
 expect(draftFilled({...blank,edited:true})).toBe(true)
})
it('allows only explicit ticker filters',()=>{
 expect(validSymbol('BRK.B')).toBe(true)
 for(const s of [undefined,'','A B','A&x=1',{},'a','A'.repeat(13)])expect(validSymbol(s)).toBe(false)
})
