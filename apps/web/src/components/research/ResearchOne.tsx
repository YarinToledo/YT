import { useState } from 'react'
import './researchOne.css'

type Period={end:string;filed:string;day:string;rev:number;om:number;fcf:number}
type Ref=[string,string]
type Answer={id:string;title:string;text:string;refs:Ref[];notes:string[];partial:boolean}
type Poll={count:number;rating:string}
type Survey={day:string;price:number;rating:Poll;fin:Poll&{url:string};base:string;est:{year:number;eps:number[];count:number}}
function SurveyCard({v}:{v:Survey}){
 return <details className="survey"><summary>סקרי אנליסטים · <bdi>{v.day}</bdi></summary>
 <p>הסקרים פורסמו אחרי מועד הנתונים של התזה ומוצגים בנפרד. ייתכן שיש חפיפה בין המשתתפים.</p>
 <div className="r1pair">{([['S&P Global',v.rating],['Finviz',v.fin]] as const).map(([site,p])=><div key={site}><strong dir="ltr">{site} · {p.rating}</strong><br/>{p.count} אנליסטים{site==='Finviz'?' כולל דירוגים קודמים':''}</div>)}</div>
 <p>תחזית רווח מתואם למניה לפי {v.est.count} אנליסטים<br/>{v.est.year} · <bdi>${f(v.est.eps[1],2)}</bdi> ׀ {v.est.year+1} · <bdi>${f(v.est.eps[2],2)}</bdi></p>
 <Links items={[[ 'Stock Analysis',v.base],['Finviz',v.fin.url]]}/></details>
}
export type ResearchReport={survey?:Survey;symbol:string;name:string;day:string;valid:boolean;status:string;state:string;current:Period|null;periods:Period[];refs:Ref[];prices:[string,number][];price:number|null;question:string;bear:string|null;note:string|null;original:string|null;outcome:string|null;anchor:string|null;rows:Answer[]}
const f=(v:number,k:number=1)=>v.toLocaleString('en-US',{minimumFractionDigits:k,maximumFractionDigits:k})
const metrics=[['rev','צמיחה שנתית'],['om','מרווח תפעולי'],['fcf','תזרים חופשי']] as const
type Field=typeof metrics[number][0]
const fmt=(p:Period,k:Field)=>k==='fcf'?'$'+f(p[k]/1e9,2)+'B':f(100*p[k])+'%'
function Links({items}:{items:Ref[]}){return <div className="r1refs">{items.map(([t,url],i)=>/^https:\/\//.test(url)&&<a target="_blank" rel="noopener noreferrer" key={i} href={url}>{t} ↗</a>)}</div>}
function Track({rows,k}:{rows:Period[];k:Field}){
 const [idx,select]=useState(-1)
 const values=rows.map(r=>r[k]),lo=Math.min(...values),hi=Math.max(...values)
 const x=(i:number)=>22+676*i/Math.max(1,rows.length-1),y=(v:number)=>128-103*(v-lo)/(hi-lo||1)
 const active=idx<0?rows.length-1:idx,p=rows[active]
 const line=values.map((v,i)=>x(i)+','+y(v)).join(' ')
 return <div dir="ltr" className="r1plot">
 <div><b>{fmt(p,k)}</b> · {p.end}</div>
 <svg viewBox="0 0 720 152" role="img" aria-label="שינוי לאורך תקופות הדיווח">
 {[25,76,128].map(v=><path key={v} d={'M15 '+v+'H705'} stroke="currentColor" opacity=".15"/>)}
 <polyline points={line} fill="none" stroke="var(--r1a)" strokeWidth="3.5" strokeLinejoin="round"/>
 {values.map((v,i)=><g key={i} onClick={()=>select(i)} onMouseEnter={()=>select(i)}><circle cx={x(i)} cy={y(v)} r={active===i?7:4} fill="var(--r1a)"/><circle cx={x(i)} cy={y(v)} r={20} fill="transparent"/></g>)}
 </svg>
 <div className="r1between"><small>{rows[0].end}</small><select aria-label="תקופת דוח" value={active} onChange={e=>select(+e.target.value)}>{rows.map((r,i)=><option key={r.end} value={i}>{r.end}</option>)}</select><small>{rows[rows.length-1]?.end}</small></div>
 <small dir="rtl">הדוח פורסם ב־{p.filed} · {k==='fcf'?'מיליארדי דולר':'אחוזים'} · נתוני 12 חודשים</small></div>
}
const synonyms=[/גודל|שווי שוק|נסחרת/,/סיכון|הצדקה|מתחר|תזה|להחזיק/,/שווי|תמחור|הוגן|יקרה|זולה/,/אנליסט|צפי לרווח|EPS/i,/תזרים|הכנסות|חוב|צמיחה|רווחיות/,/ענף|השוואה/,/מכפיל/,/דירוג/,/כתבות|סקירות|בעד|נגד/,/גרף|טכני|מגמה/,/הנחיות|תחזית|יעדים/,/הנהלה|תגמול|שכר/]
export default function ResearchOne({report:r,replay=false}:{report:ResearchReport;replay?:boolean}){
 const [field,set]=useState<Field>('rev'),[q,search]=useState(''),[active,open]=useState('thesis')
 const rows=r.current?[...r.periods,r.current]:[]
 const prior=r.periods[r.periods.length-1]
 const results=r.rows.map((a,i)=>({a,i})).filter(({a,i})=>!q.trim()||a.title.includes(q.trim())||synonyms[i]?.test(q)||a.text.includes(q.trim()))
 return <section dir="rtl" className="r1" aria-label="TTT Research 1.0">
 <div className="r1between"><div><small dir="ltr">TTT RESEARCH 1.0 · {r.day}</small><h2 dir="ltr">{r.symbol} <span>{r.name}</span></h2></div><b className="r1tag">{r.status}</b></div>
 <p>{replay?'שחזור מדוחות היסטוריים · ':''}מועד הנתונים <bdi style={{whiteSpace:"nowrap"}}>{r.day}</bdi>{r.price!==null?' · שער סגירה $'+f(r.price,2):''} · למחקר בלבד</p>
 {r.survey&&r.survey.day>r.day&&<SurveyCard key={r.symbol} v={r.survey}/>}
 <h3>{r.state==='ללא שינוי מובהק'?'אין איתות משולב לשינוי בתזה':r.state}</h3>
 {prior&&r.current&&<p>לעומת התקופה שהסתיימה ב־<bdi>{prior.end}</bdi> המרווח התפעולי {r.current.om>=prior.om?'עלה':'ירד'} ב־{f(100*Math.abs(r.current.om-prior.om))} נקודות אחוז והתזרים החופשי {r.current.fcf>=prior.fcf?'גדל':'קטן'} ב־<bdi>${f(Math.abs(r.current.fcf-prior.fcf)/1e9,2)}B</bdi>.</p>}
 {r.current?<><div className="r1metrics">{metrics.map(([k,t])=><button key={k} aria-pressed={field===k} onClick={()=>set(k)} type="button">{t}<b dir="ltr">{fmt(r.current!,k)}</b></button>)}</div>
 <Track key={field} k={field} rows={rows}/></>:<p>חסר דוח עדכני בר השוואה. אין איתות.</p>}
 <div className="r1pair"><div><strong>מה לבדוק בדוח הבא?</strong><p>{r.question}</p>{r.note&&<p>{r.note}</p>}</div><div><strong>מה עלול להחליש את התזה?</strong><p>{r.bear||'נדרש דוח נוסף'}</p></div></div>
 <details><summary>התזה הראשונה בשחזור ובדיקה שנתית</summary><small>ההיסטוריה עד 22.12.2026 שוחזרה מדיווחי החברות.</small><p>{r.anchor} {r.original||'טרם נשמרה תזה קודמת'}</p><p>{r.outcome||'טרם חלפה שנה בת השוואה'}</p><small>היעד העסקי דורש צמיחה של 10% לפחות, שמירה על המרווח התפעולי ותזרים חופשי חיובי.</small></details>
 <Links items={r.refs}/>
 <div className="r1between"><h3>12 שאלות המחקר</h3><small>{r.rows.filter(a=>!a.partial).length} תשובות מלאות · {r.rows.filter(a=>a.partial).length} חלקיות</small></div>
 <input type="search" aria-label="חיפוש במחקר" placeholder="חיפוש בשאלות ובתשובות, למשל מה מצב התזרים?" value={q} onChange={e=>{search(e.target.value);open('')}}/>
 {!results.length&&<p>אין התאמה בשאלות השמורות. נסו מילת מפתח אחרת.</p>}
 {results.map(({a,i})=><div className="r1answer" key={a.id}><button type="button" aria-expanded={active===a.id} onClick={()=>open(active===a.id?'':a.id)}><span>{String(i+1).padStart(2,'0')}</span><b>{a.title}{a.partial?' · חלקי':''}</b><span>{active===a.id?'−':'+'}</span></button>
 {active===a.id&&<div><p>{a.text}</p>{a.notes.map(n=><p key={n}><small>{n}</small></p>)}<Links items={a.refs}/>
 {a.id==='chart'&&<details><summary>סגירות ששימשו לחישוב</summary>{r.prices.map(([d,v])=><div key={d} dir="ltr">{d} · ${v}</div>)}</details>}</div>}</div>)}
 <details><summary>שיטת המחקר ומגבלות</summary><p>עדיפות למחקר דורשת גם איתות בסיס וגם התחזקות לעומת הדוח הקודם. המדד בוחן את התפתחות העסק. אין צפי לתשואת המניה. המרווח והתזרים מחושבים על פני 12 חודשים. התזרים החופשי מחושב כתזרים מפעילות בניכוי השקעות הוניות. ההערכות והדירוגים משקפים צילום מצב, ומקורות חיצוניים עשויים להשתנות.</p></details>
 </section>
}
