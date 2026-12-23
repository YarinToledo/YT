// A separate research shortlist. Do not turn a high valuation into a buy verdict.
// Uses the same fundamentals in the historical replay and in scheduled research.
export function discover(x,outlook){
 const {g,latest,peer,fcf,ni,rv,margin,old,roic,pe}=x
 const original=outlook.side===1
 const none=reason=>({included:original,added:false,reason})
 if(original)return none('בחירת מודל הבסיס')
 if(outlook.capped||!x.valid||x.financial)return none('חסימה או בסיס לא מתאים')
 if(![g,latest,peer,fcf,ni,rv,pe].every(Number.isFinite)||Math.min(fcf,ni,rv,pe)<=0)return none('נתוני צמיחה או רווח חסרים, או תזרים שאינו חיובי')
 const cashYield=fcf/ni/pe
 const profitable=(Number.isFinite(roic)&&roic>=.12)||ni/rv>=.1||
   ([margin,old].every(Number.isFinite)&&margin>=.1&&margin>=old)
 const growth=.6*latest+.4*g
 const relative=g>peer||latest>peer+.03
 const improving=latest>=.08&&growth>=.06&&g>=0
 const compounder=highMargin(x)&&growth>=.025&&latest>0&&g>0&&fcf/ni>=1
 if(!profitable||!relative||!(improving||compounder))return none('חסר שילוב של צמיחה יחסית ורווחיות')
 if(fcf/ni<.75||cashYield<.015||pe>55)return none('תזרים חלש או תמחור קיצוני')
 return {included:true,added:true,reason:improving?'צמיחה ורווחיות לצד תזרים תומך':'שולי רווח גבוהים ותזרים מעל הרווח',cashYield,
   caution:'למחקר נוסף בלבד. בדיקת השווי המקורית נשמרה.'}
}
function highMargin({margin,ni,rv}){
 return (Number.isFinite(margin)&&margin>=.18)||ni/rv>=.15
}
