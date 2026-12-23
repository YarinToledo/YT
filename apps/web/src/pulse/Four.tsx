import {workspace} from './workspaces6'
import Snapshot6 from './Snapshot6'
import Learning6 from './Learning6'
import Workspace51 from './Workspace51'
import {useLayoutEffect,useEffect,useState,useRef} from 'react'
import {useNavigate} from 'react-router-dom'
import {useStore} from '../lib/store'

import originalPages from './pages.json'
const pages=[...originalPages,{path:'/plan?focus=ticket',group:'מסחר',label:'תכנון עסקה'}]
import frameStyles from './frame4.css?raw'
import gold from './team-gold.svg?raw'
import glass from './team-glass.svg?raw'
const W=window as any
W.frameStyles=frameStyles
import {rooms,extras,areas,sectionFor} from './rooms6'
const groups=[...rooms,...extras]
const icons=['M3 10L12 3L21 10V21H15V14H9V21H3Z','M3 7H21V21H3ZM8 7V3H16V7M3 12Q12 17 21 12M12 13V16','M5 3V8M5 15V21M3 8H7V15H3ZM12 2V5M10 5H14V11H10ZM12 11V16M19 6V12M17 12H21V18H17ZM19 18V22','M16 16L22 22M18 10A8 8 0 1 1 2 10A8 8 0 1 1 18 10','M5 3H21V21H5ZM2 8H7M2 16H7M11 9H17M11 14H15','M12 2V4M12 20V22M2 12H4M20 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5M17 12A5 5 0 1 1 7 12A5 5 0 1 1 17 12','M21 14A9 9 0 0 1 10 3A9 9 0 1 0 21 14Z','M4 17H20L18 14V10A6 6 0 0 0 6 10V14ZM12 2V4M10 21H14','M12 2L21 6V11Q21 18 12 22Q3 18 3 11V6ZM12 8V12M12 16V16.2','M19 12H5M11 6L5 12L11 18','M6 6L18 18M6 18L18 6','M3 6H21M3 12H21M3 18H21','M3 12L9 18L21 5','M3 4H21V20H3ZM3 9H21M8 2V6M16 2V6M7 14H10M14 14H17','M4 20V14H7V20ZM11 20V9H14V20ZM18 20V4H21V20Z']
function I({n}:{n:number}){return <svg className="ic4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[n]}/></svg>}
const usd=(x:number)=>'$'+x.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}),pct=(x:number)=>(x>0?'+':'')+x.toFixed(2)+'%'
const levels=['מתחיל','מתקדם','מקצועי']
const color=['#a783ff','#efb960','#55c4cf','#eb8aab','#5f8fff','#d497f3','#77ccb1','#d88c55']
function Spark({r,days=22}:any){
 const a=r.history.slice(-days).map((x:any)=>x[1]),lo=Math.min(...a),span=Math.max(.001,Math.max(...a)-lo)
 if(a.length<2)return null
 const line=a.map((v:number,i:number)=>[i*120/(a.length-1),35-(v-lo)*31/span].join(',')).join(' ')
 return <svg viewBox="0 0 120 40" preserveAspectRatio="none" className={a.at(-1)>=a[0]?'positive4':'negative4'}><polygon points={'0,40 '+line+' 120,40'} fill="currentColor" opacity=".09"/><polyline vectorEffect="non-scaling-stroke" points={line} stroke="currentColor" strokeWidth="1.8" fill="none"/></svg>
}
export default function Four({view,account:a,old,legacy,openTask}:any){
 const nav=useNavigate(),{usage:u,live5,deferred6,risk5,cached5,trades,hasData,loadedAt,error,reload}=useStore()
 const [panel,set]=useState(''),[q,query]=useState(''),[level,lv]=useState(0),[stock,pick]=useState('QQQ'),[days,range]=useState(22),[compact,quiet]=useState(false),[filter,fil]=useState(0),[light,lit]=useState(document.documentElement.dataset.appearance==='glass'),[memo,save]=useState<any>({}),[goal,setGoal]=useState(''),[deposit,amount]=useState(''),[done,mark]=useState<number[]>([])
 const dialog=useRef<HTMLDialogElement>(null)
 const id=view.startsWith('/opportunities?tab=watch')?29:view.startsWith("/plan?desk=")?42:view.startsWith('/opportunities?src=scan')?28:pages.findIndex(p=>p.path===view)+1||pages.findIndex(p=>p.path===view.split('?')[0])+1
 const gi=groups.findIndex(g=>g[1].includes(id)),area=sectionFor(gi),home=id===1&&!old&&a!==null
 const locked=hasData&&(u.weeklyLocked||u.dailyLocked||u.noCapital||u.positionsFull)
 const go=(i:number)=>{set('');if(openTask(pages[i-1].path))return;legacy(false);nav(pages[i-1].path);window.scrollTo(0,0)}
 const open=(key:string)=>{query('');set(key)}
 useEffect(()=>{if(a?.rows.length&&!a.rows.some((v:any)=>v.sym===stock))pick(a.rows[0].sym)},[a,stock])
 const info=(r:any)=>{pick(r.sym);open('stock')}
 useLayoutEffect(()=>{
 W.level4=level;W.open4=open;W.returnHome4=()=>legacy(false)
 const root=document.documentElement;root.classList.add('v4');root.dataset.page4=String(id);root.dataset.level4=String(level);root.classList.toggle('home4',home);root.classList.toggle('quiet4',compact)
 W.lock4=locked;document.querySelector<HTMLIFrameElement>('#dash')?.contentDocument?.body?.classList.toggle('expert4',level>0)
 return ()=>{delete W.open4;delete W.returnHome4;root.classList.remove('v4','home4','quiet4')}
 },[view,level,old,locked,compact,home])
 useEffect(()=>{const ob=new MutationObserver(()=>lit(document.documentElement.dataset.appearance==='glass'));ob.observe(document.documentElement,{attributes:true,attributeFilter:['data-appearance']});return ()=>ob.disconnect()},[])
 useEffect(()=>{if(panel){dialog.current?.showModal();dialog.current?.scrollTo(0,0)}else dialog.current?.close()},[panel])
 useEffect(()=>{if(id!==1)legacy(false);set('');window.scrollTo(0,0);document.querySelectorAll('.tabs4 .on4').forEach(el=>el.scrollIntoView({block:'nearest',inline:'center'}))},[view])
 const toggle=()=>{localStorage.setItem('ttt2.color',light?'dark':'light');if(W.setMode)W.setMode(!light);else document.documentElement.dataset.appearance=light?'gold':'glass'
 localStorage.setItem('ttt-appearance',light?'gold':'glass')
 const fr=document.querySelector<HTMLIFrameElement>('#dash');if(fr?.srcdoc)fr.srcdoc=fr.srcdoc}
 const rows=a?.rows||[],r=rows.find((v:any)=>v.sym===stock)||rows[0],invest=a?.invested??rows.reduce((s:number,v:any)=>s+v.value,0),total=a?.total??invest+(a?.cash||0)
 const closed=trades.filter(t=>t.status==='CLOSED'),notes=closed.filter(t=>t.notes?.trim()).length
 const daily=a?.daily??rows.reduce((s:number,v:any)=>s+v.qty*(v.price-v.history.at(-2)[1]),0)
 const jobs:[number,string,string][]=[[locked?22:18,locked?'בדיקת מגבלת הסיכון':'סקירת תוכנית היום',locked?'מסחר קצר':'הכנה למסחר'],[31,'סקירת העסקה האחרונה',closed.length+' עסקאות סגורות'],[15,'בדיקת פיזור ההחזקות',rows.length+' ניירות בתיק']]
 const btn=(i:number,title?:string)=><button key={i} className={i===id?'on4':''} onClick={()=>go(i)}>{title||pages[i-1].label}</button>
 const navs=areas.map((x,i)=><button key={x} onClick={()=>go([1,28,11,24,31][i])} className={area===i?'on4':''}><I n={[0,2,1,3,4][i]}/>{x}</button>)
 const m=memo[stock]||{},put=(k:string,v:string)=>save({...memo,[stock]:{...m,[k]:v}})
 const field=(k:string,t:string)=><label>{t}<input value={m[k]||''} onChange={e=>put(k,e.target.value)}/></label>
 const flow=[28,25,18,20,31,34]
 const power='בדיקת מגבלות הסיכון'
 const showAccount=(i:number)=>{fil(i);open('accounts')}
 const context6=groups[gi]

 const more6=['תצוגות יומיות','מסלול וסיכון','גרף וסיכון','ניהול עסקה','תנועות ופירוט','מדיניות','השוואה ומקורות','למידה וסקירה']
 const extra6=['settings','flow','accounts','stock','coach'][area]||'settings'
 const utility=<><button onClick={()=>open('rooms')} aria-label="כל המסכים" className="grid6"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">{[2,11].flatMap(x=>[2,11].map(y=><rect key={x+':'+y} x={x} y={y} width="6.5" height="6.5" rx="1.6"/>))}</svg></button><button onClick={()=>open('search')} aria-label="חיפוש"><I n={3}/></button><button id="theme4" onClick={toggle} aria-label="החלפת ערכת צבעים"><I n={light?6:5}/></button><button className="avatar4" onClick={()=>open('settings')} aria-label="אפשרויות">☰</button></>
 return <div className="vfour" data-room={gi+1} dir="rtl">
 <div className="top4"><div className="inside4"><button className="brand4" onClick={()=>go(1)}><span dangerouslySetInnerHTML={{__html:light?glass:gold}}/>TTT <sup>{'6.0'}</sup></button><div className="nav4">{navs}</div><div className="ctrl4">{utility}</div></div></div>
 {deferred6&&<div role="status" className="wait6">עדכון ממתין לסיום העריכה או לסגירת החלון</div>}
 {error&&<button className="blocked4" onClick={()=>reload()}>הרענון נכשל · נסו שוב</button>}
 <div className="bottom4">{navs}</div>
 <Learning6 id={id}/>
 {!home&&id!==1&&<Workspace51 id={id} go={go}/>}
 {home&&!a?<div className="front4" data-startup="">
 <div className="intro4"><div><h1>תמונת מצב</h1><small role="status">{hasData?'מעדכנים שערי סגירה…':'טוענים את נתוני התיק…'}</small></div></div>
 <div className="heroGrid4">
 <section className="hero4" style={{'--art4':'url('+(light?'/ttt-glass.webp':'/ttt-gold.webp')+')'} as any}>
 <h2>שווי התיק המשולב</h2>{cached5&&!hasData?<div className="cached5"><bdi dir="ltr">{usd(cached5.total)}</bdi><small>שווי שמור · {cached5.date} · ממתין לאימות</small></div>:<div className="pendingValue4" aria-hidden="true"/>}<button className="total4" onClick={()=>go(11)}>פתיחת ההחזקות ←</button>
 </section>
 <section className="alert4"><h2>תוכנית היום</h2>
 <button className="primary4" onClick={()=>go(hasData&&locked?22:18)}>{hasData&&locked?'בדיקת מגבלת הסיכון':'לפתיחת התוכנית'}<I n={9}/></button>
 <div className="pair4">{btn(28,'סורק')}{btn(31,'יומן מסחר')}</div></section>
 </div></div>:home&&a?<div className="front4">
 <div className="intro4"><div><h1>תמונת מצב</h1><small>שערי סגירה {a.date}</small>{import.meta.env.VITE_TTT5==='1'&&<button type="button" className="sync5" data-live={live5} onClick={()=>reload()} title="רענון נתונים"><span aria-hidden="true">↻ </span>{deferred6?'עדכון ממתין לסיום עריכה':a.total==null?'חישוב מקומי':live5?'מחובר':'רענון תקופתי'} · {new Date(loadedAt??0).toLocaleTimeString('he-IL',{hour12:false})}</button>}</div><div className="actions4"><button onClick={()=>go(4)} aria-label="התראות"><I n={7}/></button><button onClick={()=>open('context')}><I n={13}/> תצוגות</button></div></div>
 <div className="heroGrid4">
 <section className="hero4" style={{'--art4':'url('+(light?'/ttt-glass.webp':'/ttt-gold.webp')+')'} as any}>
 <button className="total4" onClick={()=>showAccount(0)}>שווי התיק המשולב　⌄</button>
 <strong dir="ltr">{usd(total)}</strong>
 <div className="move4"><bdi className={daily>=0?'positive4':'negative4'}>{daily>=0?'+':'−'}{usd(Math.abs(daily))}</bdi> שינוי בין סגירות בכמות הנוכחית</div>
 <div className="fig4"><div>מושקע<bdi>{usd(invest)}</bdi></div><div>מזומן פנוי<bdi>{usd(a.cash)}</bdi></div></div>
 </section>
 <section className="alert4 riskSummary6">
 <div className="meter4"><h2>מגבלות הפסד</h2><div className="cap4"><I n={8}/>{error?'רענון נכשל':risk5==='mismatch'?'פער בחישוב':locked?'מגבלה פעילה':risk5==='server'?'אומת בשרת':'חישוב מקומי'}</div></div>
 {u.noCapital?<p>אין הון זמין למסחר</p>:([['יומי',u.dailyLoss,u.dailyLimit],['שבועי',u.weeklyLoss,u.weeklyLimit]] as const).map(([period,loss,limit])=><div key={period}>
 <div className="meter4"><span>הפסד {period}</span><bdi dir="ltr">{usd(loss)} / {usd(limit)}</bdi></div>
 <div className="track4"><div style={{width:Math.min(100,loss/Math.max(.01,limit)*100)+'%'}}/></div></div>)}
 <p>{u.weeklyLocked?'מגבלת ההפסד השבועית נחצתה':u.dailyLocked?'מגבלת ההפסד היומית נחצתה':u.positionsFull?'כל מקומות המסחר תפוסים':u.noCapital||error||risk5==='mismatch'?'יש לבדוק את נתוני החשבון':<>יתרה עד מגבלת ההפסד היומית <bdi dir="ltr">{usd(Math.max(0,u.dailyLimit-u.dailyLoss))}</bdi></>}</p>
 <button className="primary4" onClick={()=>go(22)}>{power}<I n={9}/></button></section></div>
 <Snapshot6 go={go}/>
 <div className="launch6 route6">{([[28,'איתור הזדמנות','סורק ומעקב',3],[18,'תכנון וניהול עסקה','תוכנית היום וסיכון',2],[31,'סקירת ביצועים','יומן ולקחים',4]] as const).map(([n,t,sub,i])=><button key={n} onClick={()=>go(n)}><I n={i}/><div>{t}<small>{sub}</small></div><span>←</span></button>)}</div>
 {!compact&&rows.length>0&&<div className="tick4 movers6" aria-label="שינוי בהחזקות בין שערי סגירה">{[...rows].filter(x=>Number.isFinite(x.day)).sort((a,b)=>Math.abs(b.day)-Math.abs(a.day)).slice(0,5).map(x=><button key={x.sym} onClick={()=>info(x)}><div><b>{x.sym}</b><bdi className={x.day>=0?'positive4':'negative4'}>{pct(x.day)}</bdi><span>{usd(x.price)}</span></div><Spark r={x}/></button>)}</div>}
 <details className="market6"><summary>פירוט התיק, משימות ותובנות</summary>
 <div className="under4">
 <section><div className="sect4"><h2>התיק שלי</h2><button onClick={()=>go(11)}>לכל ההחזקות ←</button></div>
 <div className="portfolio4"><button className="ring4" onClick={()=>showAccount(0)} style={{background:'conic-gradient('+rows.map((_:any,i:number)=>color[i%8]+' 0 '+rows.slice(0,i+1).reduce((v:number,b:any)=>v+b.value,0)/total*100+'%').join(',')+',var(--line4) 0)'}}><span><b>{(invest/total*100).toFixed(1)}%</b>מושקע</span></button>
 <div className="list4">{rows.slice(0,level===2?8:4).map((x:any,i:number)=><button key={x.sym} onClick={()=>info(x)}><i style={{background:color[i]}}/>{x.sym}<span>{usd(x.value)}</span><bdi>{(x.value/total*100).toFixed(1)}%</bdi></button>)}</div></div>
 <div className="pair4"><button onClick={()=>showAccount(1)}>השקעות · Blink</button><button onClick={()=>showAccount(2)}>מסחר · IBKR</button></div></section>
 <section><div className="sect4"><h2>על הפרק</h2><small>{done.length} מתוך 3</small></div>
 {jobs.map(([n,title,sub])=><div className="job4" key={n}><button className="check4" aria-label={'סימון '+title} aria-pressed={done.includes(n)} onClick={()=>mark(done.includes(n)?done.filter(x=>x!==n):[...done,n])}>{done.includes(n)&&<I n={12}/>}</button><button onClick={()=>go(n)}>{title}<small>{sub}</small></button><I n={9}/></div>)}</section>
 </div>
 <Workspace51 id={1} go={go}/>
 <button className="coach4" onClick={()=>open('coach')}><I n={14}/><div><b>המאמן האישי שלך</b><small>{notes} מתוך {closed.length} עסקאות סגורות כוללות הערה. מה למדת מהעסקה האחרונה?</small></div><I n={9}/></button>
 <div className="pair4"><button onClick={()=>open('widget')}>תצוגת וידג׳ט</button><button onClick={()=>go(21)}>מפת החזקות וגרפים</button><button onClick={()=>legacy(true)}>תרגול חלוקת התיק</button></div>
 </details>
 </div>:<div className="sub4">
 <div className="tabs4">{groups.map(([name,ids],i)=>((sectionFor(i)===area&&i!==0)&&<button key={i} className={gi===i?'on4':''} onClick={()=>go(ids[0])}>{name}</button>))}<button className="extra4" onClick={()=>open(context6?.[1].length===1&&area!==1?extra6:'context')}>{more6[gi]||'אפשרויות'} ⌄</button></div>

 {[10,11,12,15,16].includes(id)&&<div className="tabs4 minor4">{btn(10,'חלוקת התיק')}{btn(12,'לפי נייר')}{btn(16,'תנועות')}</div>}
 {[22,31,13].includes(id)&&<div className="tabs4 minor4">
 <button onClick={()=>openTask('/agents?tool='+({22:'risk',31:'journal',13:'portfolio'} as Record<number,string>)[id])}>
 {id===22?'תרחיש ירידה של 20%':id===31?'סקירת 20 העסקאות האחרונות':'בניית תיק לטווח ארוך'}</button></div>}
 {locked&&[19,20,21,23,27,28,42].includes(id)&&<button className="blocked4" onClick={()=>go(22)}><I n={8}/> {u.weeklyLocked?'מגבלת ההפסד השבועית נחצתה':'יש מגבלת סיכון פעילה'} · לבדיקת הסיכון ←</button>}
 </div>}
 <dialog ref={dialog} onCancel={()=>set('')} onClick={e=>{if(e.target===dialog.current)set('')}} className="modal4">
 <div><button className="close4" onClick={()=>set('')} aria-label="סגירה"><I n={10}/></button>
 {panel==='context'&&context6&&<><h2>{context6[0]}</h2>
 <div className="tools6">{context6[1].filter(i=>i!==id&&!(gi===4&&[10,12,16].includes(i))&&!(gi===1&&[27,28,29].includes(i))&&!(gi===7&&![31,17,23,33].includes(i))).map(i=>btn(i))}
 {gi===7&&<><details><summary>סיכומים והתקדמות</summary>{[35,37,38,39].map(i=>btn(i))}</details>
 <details><summary>למידה ותרגול</summary>{[34,40,41].map(i=>btn(i))}</details></>}
 <button onClick={()=>open(extra6)}>{['אפשרויות','מסלול עסקה','לפי חשבון','כרטיס מחקר','סיכום אישי'][area]||'אפשרויות'}</button>
 {area===1&&id!==22&&!context6[1].includes(22)&&btn(22)}
 </div></>}
 {panel==='rooms'&&<><h2>מסכי עבודה</h2><div className="rooms6">{areas.map((title,k)=><div key={title}><small>{title}</small>{rooms.map(([name,ids],i)=>sectionFor(i)===k&&btn(ids[0],name))}</div>)}</div><div className="pair4">{btn(4)}{btn(8)}<button onClick={()=>open('search')}>חיפוש בכלים</button></div></>}
 {panel==='settings'&&<><h2>התצוגה שלי</h2><p>בחר כמה מידע להציג בכניסה לכל כלי.</p><div className="pair4">{levels.map((v,i)=><button key={v} className={i===level?'on4':''} onClick={()=>{lv(i);for(const d of [document,document.querySelector<HTMLIFrameElement>('#dash')?.contentDocument]){const b=d?.querySelector<HTMLButtonElement>('#uxExpand');if(b&&(b.getAttribute('aria-expanded')==='true')!==(i===2))b.click()}}}>{v}</button>)}</div><p>{['הסבר ופעולה אחת בכל עמוד','תצוגה תמציתית ללא הסברי הפתיחה','פתיחת הפרטים המורחבים ויותר החזקות בבית'][level]}</p>
 <button onClick={()=>quiet(!compact)}>{compact?'החזרת נתוני השוק':'מצב שקט · הסתרת שערי השוק'}</button>{btn(8)}{btn(9)}{btn(7,'עזרה והדרכה')}{btn(6,'קיצורים נוספים')}<button onClick={()=>{document.getElementById('uxLang')?.click();set('')}}>EN / עברית · שפת כלי המקור</button><button onClick={()=>{document.getElementById('original')?.click();set('')}}>ניווט מקורי</button><p>הערות התרגול זמניות. שמירה בתכנון וביומן מעדכנת את החשבון המחובר. אין שליחת הוראות לברוקר.</p></>}
 {panel==='search'&&<><h2>לאן להמשיך?</h2><input autoFocus aria-label="חיפוש" placeholder="שם כלי, פעולה או סימול" value={q} onChange={e=>query(e.target.value)}/>{q.trim()?<>{rows.filter((x:any)=>x.sym.includes(q.trim().toUpperCase())).map((x:any)=><button key={x.sym} onClick={()=>info(x)}>{x.sym}</button>)}{pages.map((p,i)=>[p.group,p.label,p.path,groups.find(g=>g[1].includes(i+1))?.[0]].join(' ').toLowerCase().includes(q.trim().toLowerCase())&&btn(i+1,(workspace(i+1)?.[0]===p.label?p.label:(workspace(i+1)?.[0]||p.group)+' · '+p.label)))}<small>אפשר לחפש גם לפי השמות מהגרסה הקודמת.</small></>:<>{btn(18)}{btn(28)}{btn(22)}{btn(13)}{btn(31)}{btn(7)}</>}</>}
 {panel==='accounts'&&!a&&<><h2>אין נתוני סגירה זמינים</h2>{btn(11)}{btn(13)}</>}{panel==='accounts'&&a&&<><h2>החשבונות שלי</h2><div className="pair4">{['הכול','Blink','IBKR'].map((s,i)=><button className={filter===i?'on4':''} key={i} onClick={()=>fil(i)}>{s}</button>)}</div>
 <p>שיוך לפי אופק ההשקעה שהגדרת. יתרות המזומן נרשמו במשותף, ואין כאן חיבור ישיר לברוקרים.</p>
 {!filter&&a&&<h2><bdi>{usd(total)}</bdi> כולל מזומן</h2>}
 {filter!==2&&a&&<><h3>השקעות לטווח ארוך</h3>{rows.filter((x:any)=>trades.some(t=>t.symbol===x.sym&&t.status==='OPEN'&&t.investment_horizon==='LONG_TERM')).map((x:any)=><button key={x.sym} onClick={()=>info(x)}>{x.sym} · {usd(x.price*trades.filter(t=>t.status==='OPEN'&&t.symbol===x.sym&&t.investment_horizon==='LONG_TERM').reduce((s,t)=>s+t.quantity,0))}</button>)}
 <label>תכנון הפקדה חודשית בדולרים<input type="number" min="0" value={deposit} onChange={e=>amount(e.target.value)}/></label>{+deposit>0&&<p>מזומן משותף לאחר הפקדה בהדמיה בלבד　<bdi>{usd((a?.cash??0)+Number(deposit))}</bdi></p>}{btn(15)}{btn(14)}{btn(13)}</>}
 {filter!==1&&<><h3>מסחר קצר</h3><p>{u.openCount} עסקאות פתוחות · סיכון פתוח <bdi>{usd(u.openRisk)}</bdi></p>{btn(20)}{btn(17)}</>}</>}
 {panel==='stock'&&!r&&<><h2>אין שערי סגירה להשוואה</h2>{btn(25)}{btn(24)}</>}{panel==='stock'&&r&&<><h2>מחקר · {r.sym}</h2><button onClick={()=>{set('');nav('/research-agent?s='+encodeURIComponent(r.sym))}}>מחקר אוטומטי · TTT Research</button><select aria-label="נייר" value={stock} onChange={e=>pick(e.target.value)}>{rows.map((x:any)=><option key={x.sym}>{x.sym}</option>)}</select>
 <h3><bdi>{usd(r.price)}　{pct(r.day)}</bdi> · יומי</h3><Spark r={r} days={days}/><div className="pair4">{[5,22,66].map(d=><button key={d} onClick={()=>range(d)} className={days===d?'on4':''}>{d} ימי מסחר</button>)}</div>
 <p>משקל בתיק {(r.value/total*100).toFixed(1)}% · שערי סגירה עד {a.date}</p>
 {field('why','מה תומך בהשקעה?')}{field('against','מה הטיעון החזק נגדה?')}{field('stop','מה יגרום לי לשנות את דעתי?')}
 <div className="pair4">{['מעקב','מחקר נוסף','תכנון','ויתור'].map(x=><button className={m.state===x?'on4':''} key={x} onClick={()=>put('state',x)}>{x}</button>)}</div>
 {m.state&&<p>ההחלטה נשמרה במפגש הזה · {m.state}</p>}<button onClick={()=>open('flow')}>למסלול העסקה ←</button><button onClick={()=>{nav("/plan?desk="+r.sym);set("")}}>לתכנון יומי {r.sym} ←</button>{btn(24)}{btn(26)}</>}
 {panel==='flow'&&<><h2>מסלול עסקה</h2><select aria-label="סימול" value={stock} onChange={e=>pick(e.target.value)}>{rows.map((x:any)=><option key={x.sym}>{x.sym}</option>)}</select><p>{locked?'מגבלת סיכון פעילה. המסלול פתוח לתכנון ולתרגול בלבד.':'הערות זמניות למפגש זה'}</p>
 {field('trigger','תנאי כניסה')}{field('stop','תנאי ביטול')}{field('lesson','לקח לסקירה הבאה')}{flow.map((i,j)=>i===18?<button key={i} onClick={()=>{nav("/plan?desk="+stock);set("")}}>3 · תכנון יומי {stock}</button>:i===25?<button key={i} onClick={()=>{nav("/analyze?s="+stock);set("")}}>2 · מחקר {stock}</button>:btn(i,(j+1)+' · '+['איתור','מחקר','תכנון','ניהול וסגירה','תיעוד','הפקת לקחים'][j]))}</>}
 {panel==='coach'&&<><h2>הסיכום האישי שלי</h2><p>{notes} עסקאות עם הערות מתוך {closed.length} עסקאות סגורות. {a?.metrics?.planned||0} עסקאות עם תכנון מקושר לפני הפתיחה. אין ציון אוטומטי כשחסר תיעוד.</p>
 <h3>סקירת תהליך אישית · למפגש זה</h3>{['ניהול סיכונים','עמידה בתוכנית','איכות התכנון','משמעת ותיעוד','הפקת לקחים'].map((x,i)=><label key={x}><input type="checkbox" checked={!!memo['skill'+i]} onChange={e=>save({...memo,['skill'+i]:e.target.checked})}/>{x} · {[30,25,20,15,10][i]}%</label>)}
 <p>מדד עצמי להמחשה · {[30,25,20,15,10].reduce((s,v,i)=>s+(memo['skill'+i]?v:0),0)} מתוך 100</p>
 <label>משימה אחת לשבוע הקרוב<input value={goal} placeholder="מה ארצה לתרגל?" onChange={e=>setGoal(e.target.value)}/></label>{btn(34)}{btn(38)}{btn(41)}
 {Object.keys(memo).filter(k=>memo[k]?.state).map(k=><button key={k} onClick={()=>{pick(k);open('stock')}}>{k} · {memo[k].state}</button>)}</>}
 {panel==='widget'&&<><h2>וידג׳ט · הדמיה</h2><section className="alert4"><small>TTT · {a?.date}</small><h2><bdi>{usd(total)}</bdi></h2><p>{locked?'מגבלת סיכון פעילה':'התוכנית שלך זמינה לסקירה'}</p>{btn(locked?22:18)}</section></>}
 </div></dialog>
 </div>
}
