// Fixed research rule. Does not consume future prices, outcomes or user positions.
export function winners({g,latest,peer,ni,rv,fcf,pe,peerPE,price,margin,old,roic,events=[],pay=[],calls=[],valid,financial},baseline){
 const num=Number.isFinite
 const ready=valid&&!financial&&[g,latest,peer,ni,rv,fcf,pe,price].every(num)&&rv>0&&price>0&&pe>0&&ni>0&&baseline.range.length===3
 const verified=calls.filter(c=>num(c.actual)&&num(c.low)&&num(c.high))
 const misses=verified.filter(c=>c.actual<c.low).length
 const capped=events.some(e=>e.block)||misses>=2
 const improving=latest>0&&latest>=g+.03
 const quality=(num(roic)&&roic>=.12)||(num(margin)&&num(old)&&margin>=old&&margin>=.1)||ni/rv>=.12
 const fair=price<=baseline.range[1]||(num(peerPE)&&pe<=peerPE*1.15&&price<=baseline.range[2])
 const factors=[
 ['יתרון בצמיחה',g>peer&&g>0,'המכירות צמחו מהר מהחציון','אין יתרון צמיחה שנתי'],
 ['שינוי בעסק',improving||latest>=.1,'האצה של 3 נקודות אחוז לפחות או צמיחה רבעונית שנתית של 10% ומעלה','אין האצה מספקת'],
 ['איכות הרווח',fcf>=.8*ni,'התזרים החופשי מכסה לפחות 80% מהרווח','המרת הרווח למזומן חלשה'],
 ['רווחיות',quality,'רווחיות גבוהה או שולי רווח תפעולי יציבים ברמה מספקת','לא אומת יתרון ברווחיות'],
 ['תמחור',fair,'המחיר נתמך בתרחיש הבסיס או במכפיל הענפי ובתרחיש האופטימי','תמחור גבוה ביחס לתרחישים ולענף']
 ].map(([name,pass,yes,no])=>({name,pass,reason:pass?yes:no,weight:.2}))
 const count=factors.filter(f=>f.pass).length
 const positive=ready&&!capped&&count>=3&&latest>0&&fcf>0&&price<=baseline.range[2]&&(fair||count>=4)
 const side=positive?1:baseline.side<0?-1:0
 const pro=ready?factors.filter(f=>f.pass).map(f=>f.reason):[]
 const con=ready?factors.filter(f=>!f.pass).map(f=>f.reason):['חסר מדד השוואתי, רווח חיובי או מידע מתאים']
 if(capped)con.push('אירוע מהותי או שתי החמצות תחזית מחייבים בירור')
 if(price>baseline.range[2])con.push('המחיר חורג גם מהתרחיש האופטימי')
 if(latest<=0)con.push('אין צמיחה ברבעון האחרון')
 if(!con.length)con.push('ירידה בקצב הצמיחה עלולה לפגוע בתזה')
 return {...baseline,side,events,pay,misses,verified:verified.length,capped,pro,con,score:ready?20*count:null,factors:ready?factors:[],confidence:side&&verified.length>=2&&!capped?'בינוני':'נמוך',verdict:side>0?'מועמדת לעקוף את המדד':side<0?'תזה זהירה':ready?'המשך מעקב':'אין די נתונים'}
}
export function eventFlags(content,d,day){
 const age=(Date.parse(day)-Date.parse(d.date))/86400000
 if(d.form!=='8-K'||!(age>0&&age<=180))return []
 return [
 [/withdraw(?:s|n|ing)? (?:its |our |previously issued |prior )*(?:guidance|outlook)|suspend(?:s|ed|ing)? (?:its |our )?(?:guidance|outlook)/i,'השעיית תחזית',true],
 [/temporar(?:ily closed|y closures?)|closed (?:all|substantially all) (?:our|of our|its)|COVID-19 impact on operating income/i,'שיבוש בפעילות',true],
 [/completed (?:the |its )?acquisition|acquisition of .{1,45} (?:contributed|added)|impact of (?:the )?acquisition/i,'השפעת רכישה על ההשוואה',false],
 [/restructuring (?:costs|charges|program|plan)/i,'אזכור ארגון מחדש',false],
 [/impairment (?:charge|loss) of \$[1-9]/i,'אזכור ירידת ערך',false]
 ].filter(([r])=>r.test(content)).map(([,name,block])=>({name,block,date:d.date,url:d.url}))
}
