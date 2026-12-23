import {test} from 'node:test'
import assert from 'node:assert/strict'
import {currentSurvey} from './sources.mjs'
const forecast='(XYZ) 12.50 +1.00 (+8.70%) At close: Feb 4, 2026 EPS This Year 1.2 from 1.0 EPS Next Year 1.4 from 1.2 No. Analysts - 6 Upgrade FY 2026E non-GAAP According to 9 analysts polled by S&P Global, consensus "Hold"'
const survey='<title>XYZ - synthetic</title> Last Close 12.50 Feb 4 Consensus Hold Avg. Price Target $13 Analysts 5 incl. previous ratings Rating Distribution 1 Buy · 3 Hold · 1 Sell'
test('only combine consistent, dated surveys',()=>{
 const read=(second=survey,day='2026-02-04')=>currentSurvey('XYZ',forecast,second,day)
 assert.equal(read()?.price,12.5)
 for(const [before,after] of [['XYZ','ABC'],['12.50','12.51'],['Feb 4','Feb 3'],['3 Hold','4 Hold']])assert.equal(read(survey.replace(before,after)),null)
 assert.equal(read(survey,'2026-02-03'),null)
 assert.equal(read(survey,'2026-02-14'),null)
 assert.equal(read(''),null)
})
