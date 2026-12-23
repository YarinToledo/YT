import {describe,it,expect} from 'vitest'
import {coveredDay} from '../_shared/coverage.ts'

describe('coverage uses the final US session only',()=>{
 for(const [when,expected] of [
 ['2026-12-21T11:39:00Z','2026-12-18'],
 ['2026-12-21T20:59:59Z','2026-12-18'],
 ['2026-12-21T21:00:00Z','2026-12-21'],
 ['2026-12-24T17:59:59Z','2026-12-23'],
 ['2026-12-24T18:00:00Z','2026-12-24'],
 ['2026-12-25T21:30:00Z','2026-12-24'],
 ['2026-12-27T21:30:00Z','2026-12-24'],
 ]){
  it(when,()=>expect(coveredDay(Date.parse(when))).toBe(expected))
 }
})
