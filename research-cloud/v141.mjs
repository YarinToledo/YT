const n=Number.isFinite
const pct=x=>n(x)?(100*x).toFixed(1)+'%':'חסר'
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null
const cap=x=>Math.max(-1,Math.min(1,x))
const growth=(x,y)=>n(x)&&y>0?x/y-1:null
export function enrich141(m,e,row,v){
 const years=(m.history141||[]).filter(y=>y.end<=m.day).slice(0,4)
 const [a,b]=years
 const age=(Date.parse(m.day)-Date.parse(a?.end))/86400000
 const usable=row.valid&&age>=0&&age<=460&&m.cur==='USD'
 const pair=usable&&b&&Math.abs((Date.parse(a.end)-Date.parse(b.end))/86400000-365)<20
 const cash=y=>n(y.ocf)&&n(y.capex)&&y.capex>=0?y.ocf-y.capex:null
 const unit=y=>y.sharesDil>0&&n(cash(y))?cash(y)/y.sharesDil:null
 const per=pair?growth(unit(a),unit(b)):null
 const reinvest=usable&&a.ocf>0&&n(a.capex)?a.capex/a.ocf:null
 const dilution=pair?growth(a.sharesDil,b.sharesDil):null
 const cashScore=n(per)&&n(reinvest)?cap(per*3-Math.max(0,dilution)*2-Math.max(0,reinvest-.75)):null
 const discover=!!(usable&&m.revY>=.12&&m.om>0&&m.ni>0&&m.fcf>0&&n(m.longResearch?.previousMargin)&&m.om-m.longResearch.previousMargin>=.02)
 const sector=m.sector||''
 const cyclic=/תעשייה|רכב|כרייה|כימיה|בנייה|industr|material|auto/i.test(sector)
 const reit=/נדלן|נדל״ן|real estate|reit/i.test(sector)
 const free=years.map(cash).filter(n)
 let model='בסיס',gap=v.gap,estimate=null
 if(reit){
  model='נדל״ן · חסר AFFO מאומת';gap=null
  const f=e.affo
  if(usable&&m.price>0&&f?.perShare>0&&f.filed<m.day&&f.end===m.end&&f.currency==='USD'&&f.url?.startsWith('https://www.sec.gov/Archives/')){
   estimate=15*f.perShare/m.price-1;model='נדל״ן · פי 15 לתזרים מותאם למניה'
  }
 }else if(usable&&m.cap>0&&!m.fin){
  if(n(m.ni)&&m.ni<=0){
   gap=null;model='הפסד · מרווח תזרים נדרש בתשואה של 6% '+pct(m.rev>0?.06*m.cap/m.rev:null)
  }else if(cyclic&&free.length>=3&&n(m.ni)&&m.ni>0){
   model='מחזורי · ממוצע תזרים שנתי במכפיל 15';estimate=15*Math.max(0,mean(free))/m.cap-1
  }else if(m.revY>.1&&m.fcf>0&&m.ni>0&&m.longResearch?.annualGrowth>0){
   const g=Math.min(.15,m.revY,m.longResearch.annualGrowth)
   model='צמיחה · היוון 10% ומכפיל סיום 18 בצמיחה שנתית '+pct(g)
   const k=(1+g)/1.1
   estimate=m.fcf*([1,2,3,4,5].reduce((s,t)=>s+k**t,0)+18*k**5)/m.cap-1
  }
 }
 if(n(estimate))gap=estimate
 const calls=[...new Map((e.calls||[]).filter(x=>x.date<x.verifiedOn&&x.verifiedOn<=m.day&&x.url?.startsWith('https://www.sec.gov/Archives/')&&[x.actual,x.high,x.low].every(n)&&x.high>=x.low&&x.low>0&&x.year>0&&x.period===0).map(x=>[x.year,x])).values()]
 const misses=calls.filter(x=>x.actual<x.low).length
 const acquisitions=years.filter(y=>n(y.acquisitions)&&n(cash(y)))
 const issuance=years.filter(y=>n(y.issuance)&&y.rev>0)
 const funded=years.filter(y=>n(y.buyback)&&n(cash(y)))
 const signals=[calls.length>=2?1-2*misses/calls.length:null,
 acquisitions.length>=2?-mean(acquisitions.map(y=>+(y.acquisitions>Math.max(0,cash(y))))):null,
 issuance.length>=2?-mean(issuance.map(y=>+(y.issuance>.05*y.rev))):null,
 funded.length>=2?-mean(funded.map(y=>+(y.buyback>Math.max(0,cash(y))))):null].filter(n)
 const managementScore=usable?mean(signals):null
 const management=v.management+' · יעדים שנתיים מאומתים '+calls.length+' · מתוכם מתחת לטווח '+misses+' · שנות דיווח על רכישות חברות '+acquisitions.length+' ועל הנפקות '+issuance.length
 const cashText='שינוי שנתי בתזרים חופשי למניה מדוללת '+pct(per)+' · השקעות הוניות מהתזרים התפעולי '+pct(reinvest)
 const price=model==='בסיס'?v.price:model+(n(gap)?' · פער שווי משוער '+pct(gap):'')
 const focus=v.risk!=='clear'?'בדיקת מימון':!n(gap)?'השלמת נתוני שווי':gap<0?'מחיר מעל אומדן השווי':'מועמדת להעמקת מחקר'
 return {...v,price,management,focus,extension:{gap,model,managementScore,cashScore,cashText,discover,per,reinvest,targets:calls.length},summary:[focus,price,cashText,management,v.moat,v.finance].join('\n')}
}
