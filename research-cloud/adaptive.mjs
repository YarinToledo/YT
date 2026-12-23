// Fixed before evaluating the 12-company holdout. No future prices accepted as features.
export function synthesis({g,margin,fcf,ni,pe,price,eps,latest,financial=false,valid=true}){
 const n=Number.isFinite
 const growth=n(g)&&g>=.15
 const value=n(pe)&&pe>0&&pe<=18&&fcf>0
 const recovery=n(g)&&g<0&&n(latest)&&latest>0
 const tags=[growth&&'צמיחה',value&&'ערך',recovery&&'התאוששות אפשרית'].filter(Boolean)
 const weights=[25,25,25,25]
 if(growth){weights[0]+=20;weights[3]-=10}
 if(value){weights[2]+=10;weights[3]+=15}
 if(recovery){weights[0]+=10;weights[2]+=20}
 const names=['מכירות','רווחיות','תזרים','תמחור']
 const levels=growth?[5,13,20]:recovery?[-5,4,10]:[0,6,10]
 const range=eps>0&&n(eps)&&!financial&&valid?levels.map((r,i)=>eps*[16,20,24][i]*((100+r)/110)**5):[]
 const checks=[n(g)?(recovery||g>0):null,[ni,margin].every(n)?ni>0&&margin>=.08:null,n(fcf)?fcf>0:null,range.length&&price>0&&n(price)?range[1]>=price:null]
 const reasons=[recovery?'המכירות חזרו לצמוח ברבעון האחרון אחרי ירידה שנתית':g>0?'המכירות צמחו':'המכירות לא צמחו',checks[1]?'רווח נקי חיובי ושיעור רווח תפעולי של לפחות 8%':'הרווח הנקי או שיעור הרווח התפעולי מתחת לסף',fcf>0?'התזרים החופשי חיובי':'אין תזרים חופשי חיובי',checks[3]?'מחיר הפתיחה אינו גבוה משווי הבסיס':'מחיר הפתיחה גבוה משווי הבסיס']
 const factors=names.map((name,i)=>({name,weight:weights[i]/weights.reduce((a,b)=>a+b),pass:checks[i],reason:checks[i]==null?'חסר מידע על '+name:reasons[i]}))
 const ready=valid&&!financial&&checks.every(v=>v!==null)
 const score=ready?Math.round(100*factors.reduce((a,b)=>a+b.weight*Number(b.pass),0)):null
 const side=!ready?0:score>=80?1:score<=45?-1:0
 const pro=factors.filter(f=>f.pass).map(f=>f.reason),con=factors.filter(f=>!f.pass).map(f=>f.reason)
 if(growth)con.push('השווי רגיש להאטה בצמיחה')
 if(recovery)con.push('רבעון אחד אינו מוכיח התאוששות')
 if(!con.length)con.push('ירידה במכפיל עלולה למחוק את פער השווי')
 if(!valid||financial)return {tags:[],factors:[],range:[],levels:[],side:0,score:null,pro:[],con:['נדרש מודל ענפי או עדכון נתונים'],confidence:'נמוך',verdict:'אין הכרעה'}
 return {tags,factors,range,levels,side,score,pro,con,confidence:!ready||recovery?'נמוך':'בינוני',verdict:!ready?'אין די נתונים':side===1?'תזה חיובית':side===-1?'תזה זהירה':'המשך מעקב'}
}
