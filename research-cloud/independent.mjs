const clean=s=>s.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/\s+/g,' ')
export function secondSurvey(raw,symbol,day,url){
 const title=raw.match(/<title[^>]*>(.*?)<\/title>/is)?.[1]
 if(!title?.startsWith(symbol+' - '))return
 const text=clean(raw)
 const close=text.match(/Last Close ([\d.]+) (\w+ \d{1,2}) /)
 const poll=text.match(/Consensus (Strong Buy|Buy|Hold|Sell|Strong Sell) Avg\. Price Target.{1,90}?Analysts (\d+) incl\. previous ratings Rating Distribution (\d+) Buy · (\d+) Hold · (\d+) Sell/)
 if(!poll||!close||Date.parse(close[2]+', '+day.slice(0,4)+' UTC')!==Date.parse(day))return
 const [count,buy,hold,sell]=poll.slice(2).map(Number)
 if(count>0&&count===buy+hold+sell)return {count,rating:poll[1],buy,hold,sell,url,price:+close[1],day}
}
export async function transcript(index,symbol,day,filing,load){
 if(!filing)return
 const path=[...new Set(index.match(/\/earnings\/call-transcripts\/20\d\d\/\d\d\/\d\d\/[a-z0-9-]+\//g)||[])].filter(p=>p.includes('-'+symbol.toLowerCase()+'-')).sort().at(-1)
 if(!path)return
 const date=path.split('/').slice(3,6).join('-')
 if(!(date<=day&&Date.parse(day)-Date.parse(date)<105*86400000&&Math.abs(Date.parse(date)-Date.parse(filing.date))<=5*86400000))return
 const url='https://www.fool.com'+path
 const body=await load(url)
 if(!body.match(/<title[^>]*>(.*?)<\/title>/is)?.[1].includes('('+symbol+')'))return
 const t=clean(body)
 const cap=t.match(/full.year (20\d\d) CapEx guidance range of \$([\d.]+) billion to \$([\d.]+) billion/i)
 const growth=t.match(/we expect our (January|February|March|April|May|June|July|August|September|October|November|December) quarter total company revenue to grow between ([\d.]+)% and ([\d.]+)% year.over.year/i)
 const segment=t.match(/In ([A-Z][A-Za-z0-9 ]{1,28}), we expect revenue growth of ([\d.]+)% to ([\d.]+)% in constant currency/)
 const hit=cap||growth||segment
 if(!hit||!(+hit[2]>0&&+hit[3]>=+hit[2]))return
 const range=hit[2]+'–'+hit[3]
 const month=growth?new Intl.DateTimeFormat('he-IL',{month:'long',timeZone:'UTC'}).format(new Date(growth[1]+' 1, 2000 UTC')):''
 const text=cap?'תחזית הוצאות ההון לשנת '+cap[1]+' היא '+range+' מיליארד דולר.':growth?'לרבעון המסתיים ב־'+month+' ההנהלה צופה צמיחה שנתית של '+range+'% בהכנסות החברה.':'בתחזית לרבעון הבא ההנהלה צופה צמיחה של '+range+'% בהכנסות '+segment[1]+' במטבע קבוע. התחזית מתייחסת לפעילות זו בלבד.'
 return {text,date,url}
}
const patterns=[
 [/wait for a better entry point|not cheap enough|stay on the sidelines|pass on|overvalued/i,'risk','הכותב מעדיף להמתין בשל המחיר או אי־הוודאות'],
 [/hold category.{0,110}trails in development/i,'risk','פיגור בפיתוח עצמאי מחזק עמדה של החזקה זהירה'],
 [/will be stuck with expensive data centers/i,'risk','התמתנות הביקוש עלולה להשאיר תשתית יקרה ללא שימוש מספק'],
 [/big shoes to fill.{0,120}failed to impress/i,'risk','חילופי הנהלה וחשש מקצב החדשנות'],
 [/needs to rebuild investor confidence/i,'risk','ההנהלה נדרשת לשקם את אמון המשקיעים'],
 [/spending slowdown.{0,70}risk/i,'risk','האטה בהוצאות הלקוחות עלולה לפגוע בביקוש'],
 [/aggressive investor and can accept this risk, yes/i,'support','עמדה חיובית המותנית בנכונות לשאת סיכון גבוה'],
 [/compelling opportunity|bargain for investors|offering a bargain price/i,'support','הכותב רואה הזדמנות בתמחור'],
 [/wide moat|competitive advantage/i,'support','הכותב מזהה יתרון תחרותי'],
 [/great stock to buy|stock worth owning|comfortable owning|hard to beat|smarter to invest in/i,'support','הכותב מציג תזה חיובית להחזקה ארוכת טווח']
]
export function view(paragraphs,mentions,word){
 const attributed=(v,i)=>{
  if(/^What puts the stock in the hold category/.test(v))return i>0&&mentions(paragraphs[i-1])
  if(!mentions(v))return false
  if(/needs to rebuild investor confidence/i.test(v))return !!word&&v.toLowerCase().startsWith(word+' management')
  return true
 }
 for(const [rx,side,reason] of patterns){
  const i=paragraphs.findIndex((v,i)=>rx.test(v)&&!/(?:not |isn.t |no )(?:a )?(?:great stock|competitive advantage|compelling opportunity|wide moat|overvalued)/i.test(v)&&attributed(v,i))
  if(i>=0)return {side,reason}
 }
}
