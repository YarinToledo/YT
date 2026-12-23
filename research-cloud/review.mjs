// Independent research overlay. Keep original adaptive verdict available for paired evaluation.
export function review(input,previous){
 const {g,latest,price,ni,rv,fcf,peer,valid,financial}=input
 const range=previous.range
 const missing=!valid||financial||![g,latest,price,ni,rv,fcf,peer,...range].every(Number.isFinite)||rv<=0||price<=0||range.length!==3
 if(missing)return {...previous,score:null,side:0,confidence:'נמוך',verdict:'אין די נתונים',factors:[],pro:[],con:['נדרשים דוח מתאים, רווח למניה חיובי, נתוני רבעון וחציון צמיחה ענפי.']}
 const checks=[['צמיחה מול הענף',g>=peer,'צמיחה לפחות כמו החציון','צמיחה מתחת לחציון'],['רבעון אחרון',latest>0,'צמיחה ברבעון מול אשתקד','המכירות לא צמחו ברבעון'],['רווח נקי',ni/rv>=.08,'שולי רווח נקי של לפחות 8%','שולי רווח נקי מתחת ל־8%'],['תזרים',fcf>0,'תזרים חופשי חיובי','אין תזרים חופשי חיובי'],['מחיר',price<=range[1],'מחיר עד שווי הבסיס','המחיר גבוה משווי הבסיס']]
 const factors=checks.map(([name,pass,y,n])=>({name,pass,weight:.2,reason:pass?y:n}))
 const count=factors.filter(f=>f.pass).length
 const side=count>=4&&price<=range[1]&&latest>0&&ni>0&&fcf>0?1:count<=2&&price>range[1]?-1:0
 const pro=factors.filter(f=>f.pass).map(f=>f.reason),con=factors.filter(f=>!f.pass).map(f=>f.reason)
 if(price>range[2])con.push('גם התרחיש האופטימי נמוך מהמחיר')
 if(!con.length)con.push('השווי תלוי בשימור הצמיחה והמכפיל')
 return {...previous,factors,score:count*20,side,pro,con,confidence:side?'בינוני':'נמוך',verdict:side===1?'תזה חיובית':side===-1?'תזה זהירה':'המשך מעקב'}
}
