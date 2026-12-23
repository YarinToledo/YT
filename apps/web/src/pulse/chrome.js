import chrome from './chrome.html?raw'
import studio from './studio.html?raw'
import desk from './desk.html?raw'
export function install(navigate,original){
 const container=document.createElement('div')
 container.id='pulseMount'
 container.innerHTML=chrome
 document.getElementById('root').before(container)
 let current=''
 window.art3=['/ttt-gold.webp','/ttt-glass.webp']
 window.art3.forEach((v,i)=>document.documentElement.style.setProperty(i?'--day-img':'--night-img','url('+v+')'))
function isLight(){return localStorage.getItem('ttt-appearance')==='glass'}
function syncTheme(l){document.getElementById('theme5').textContent=l?'☾':'☼';localStorage.setItem('ttt2.color',l?'light':'dark')}
function setMode(l){localStorage.setItem('ttt-appearance',l?'glass':'gold');document.documentElement.dataset.appearance=l?'glass':'gold';syncTheme(l)}
function go(path){if(/^\/(?![\/\\])/.test(path))navigate(path==='/'?'/dashboard?learn=home':path)}
function menu(){if(window.open4)return window.open4("search");F('lookup').value='';menuFilter(F('lookup'));F('map').showModal();F('lookup').focus()}
document.querySelector('#map div').onclick=e=>{if(e.target.closest('a'))F('map').close()}
const F=id=>document.getElementById(id),L='/dashboard?learn='
const areas=[
["בית",{"מבט כללי":["home","/today","/mini"],"התראות":["/alerts","alerts3"],"כלים":["/more","tools"],"הגדרות":["/settings","prefs"]}],
["התיק שלי",{"תמונת מצב":["invest","/#portfolio-detail","/#holdings"],"טווח ארוך":["/long-term","policy","health"],"תנועות":["cash"],"ביצועים":["/analytics"]}],
["מסחר",{"תוכנית היום":["/plan","trading"],"עסקאות":["/#open-positions","/dashboard"],"סיכון":["/risk"],"בדיקה קדימה":["/forward-test"]}],
["מחקר",{"ניתוח":["/research","/analyze","lab"],"איתור":["/opportunities","/scanner"],"מעקב":["/watch"],"סוכנים":["/agents"]}],
["יומן",{"עסקאות":["/journal","decision","coach"],"לקחים":["mentor","memory","vault"],"התקדמות":["stats","monthly","growth"],"למידה":["learn","journey"]}]
]

const sections=areas.map(([label,tabs])=>[label,Object.values(tabs)[0][0],Object.values(tabs).flat()])
const href=k=>k.startsWith('/')?k:L+k
const labels={"/dashboard?learn=home":"בית","/dashboard?learn=invest":"התיק שלי","/dashboard?learn=policy":"מדיניות השקעה","/dashboard?learn=health":"בדיקת התיק","/dashboard?learn=cash":"תנועות","/dashboard?learn=lab":"השוואה ומחקר","/dashboard?learn=decision":"החלטה או המתנה","/dashboard?learn=mentor":"JARVIS","/dashboard?learn=vault":"מקורות וזיכרון","/dashboard?learn=growth":"מפת מיומנויות","/dashboard?learn=monthly":"סיכום חודשי","/dashboard?learn=trading":"Trading Pro","/dashboard?learn=prefs":"העדפות","/dashboard?learn=journey":"המסלול שלי","/dashboard?learn=learn":"מרכז למידה","/dashboard?learn=coach":"תיעוד מודרך","/dashboard?learn=memory":"זיכרון אישי","/dashboard?learn=stats":"ההתפתחות שלי","/dashboard?learn=tools":"כלים מודרכים","/dashboard?learn=alerts3":"תזכורות למידה","/dashboard":"גרפים ומסחר","/":"בית קלאסי","/#portfolio-detail":"סקירת החזקות","/#holdings":"לפי נייר","/#open-positions":"עסקאות פתוחות","/plan":"התוכנית להיום","/today":"סיכום יומי","/long-term":"טווח ארוך","/journal":"יומן מסחר","/risk":"ניהול סיכונים","/analytics":"ביצועים","/analyze":"ניתוח מניה","/research":"מחקר","/opportunities":"הזדמנויות","/scanner":"סורק","/watch":"מעקב","/forward-test":"בדיקה קדימה","/agents":"סוכנים","/alerts":"התראות","/settings":"הגדרות","/mini":"מיני","/more":"כלים","/hot":"מניות חמות","/positions":"פוזיציות"}
const navlink=(k,title,a)=>'<a href="#'+href(k)+'" '+(a?'aria-current="page"':'')+'>'+title+'</a>'
window.draft3={calm:false,policy:{},research:{},persona:1}
function paintNav(){
let hash=current.slice(1),k=hash.startsWith(L)?hash.slice(L.length):hash.startsWith('/opportunities?src=scan')?'/scanner':hash.split('?')[0],i=Math.max(0,sections.findIndex(x=>x[2].includes(k)))
let mobile=sections.slice(0,5).map(([label,key],n)=>navlink(key,label,n===i)).join('')
F('fiveNav').innerHTML=F('fiveBottom').innerHTML=mobile

F('fivePro').innerHTML=navlink('/plan','תוכנית היום',false)
const tabs=Object.entries(areas[i][1])

F('fiveSub').innerHTML=k==='home'?'':tabs.map(([name,keys])=>keys.length===1?navlink(keys[0],name,k===keys[0]):'<select aria-label="'+name+'" '+(keys.includes(k)?'aria-current="page"':'')+'><option value="" disabled '+(!keys.includes(k)?'selected':'')+'>'+name+' ▾</option>'+keys.map(key=>'<option value="'+href(key)+'" '+(key===k?'selected':'')+'>'+labels[href(key)]+(key===k?' ▾':'')+'</option>').join('')+'</select>').join('')
F('fiveSub').onchange=e=>go(e.target.value)
F('fiveSub').querySelector('[aria-current]')?.scrollIntoView({block:'nearest',inline:'center'})
F('calm').setAttribute('aria-pressed',String(draft3.calm))
F('calm').textContent=draft3.calm?'✓ שקט':'מצב שקט'
F('theme5').textContent=isLight()?'☾':'☼'
F('guide5').hidden=hash.startsWith('/dashboard')
document.body.dataset.kind=hash.startsWith('/dashboard')?'studio':'existing'
}
function calmToggle(){draft3.calm=!draft3.calm;go(L+'home');if(current==='#'+L+'home'&&window.pulseAccount)route()}
function themeFive(){
let d=F('dash').contentWindow
if(!window.pulseAccount||!d?.document?.body){setMode(!isLight())}else if(current.startsWith('#'+L)){d.toggle?.()}
else if(current==='#/dashboard')d.flip?.()
else{let old=document.querySelector('#root .tt-mode');if(old)old.click();else setMode(!isLight())}
paintNav()
}
function resetSession(){if(confirm('למחוק את התרגילים, ההעדפות הזמניות והטיוטות של המפגש?')){go(L+'home');setTimeout(()=>location.reload(),50)}}

function contextTool(){let routes=['/#portfolio-detail','/long-term','/plan','/#open-positions','/opportunities?src=scan','/analyze','/research','/risk','/journal','/analytics','/agents','/alerts','/watch','/opportunities','/forward-test'];let key=current.slice(1);window.draft3.tool=Math.max(0,routes.indexOf(routes.includes(key)?key:key.split('?')[0]))}
function route(skipHome=false){if(current==='#/dashboard?learn=calm'){draft3.calm=true;go(L+'home');return}paintNav();refreshUX();let guided=current.startsWith('#/dashboard?learn='),home=guided||current==='#/dashboard';document.body.classList.toggle('home',home);let d=document.querySelector('#dash');if(skipHome && current==='#'+L+'home'){d.removeAttribute('srcdoc')}else if(guided){d.srcdoc=studio}else if(home){d.srcdoc=desk.replaceAll("__CLOSE__",window.pulseAccount.date)}else d.removeAttribute('srcdoc')}
const routesUX={
'/':['בית קלאסי','קיצורי הדרך המוכרים של TTT, עם גישה ישירה לתוכנית ולהחזקות.','לתוכנית היום','@/plan','בית','layers','.tt-doors,.ttt-home-mainnav'],

invest:['התיק שלי','כמה מושקע בכל נייר, וכמה נשאר במזומן?','לכל ההחזקות','@/#holdings','הקצאה','pie','.grid .task:nth-of-type(n+4)'],
policy:['מדיניות ההשקעה שלי','התחילו במטרה אחת. אפשר להשאיר כללים שעדיין לא הגדרתם ריקים.','הגדרת המטרה','input[name=goal]','תכנון','target','.grid>.card:last-child .stripe:has(input),.form5 label:nth-child(4),.form5 label:nth-child(n+8)'],
health:['בדיקת התיק','השוו את המזומן ואת ההחזקה הגדולה לכללים האישיים שלכם.','לכללי ההשקעה','@policy','בקרה','shield','.stripe:has(input[type=range])'],
cash:['תנועות כספים','בדקו אילו סכומים נכנסו ויצאו לפני שבוחנים את התשואה.','לניתוח הביצועים','@/analytics','היסטוריה','wallet'],
lab:['השוואת ניירות','בחרו שני ניירות מהתיק והשוו את המשקל שלהם באותו תאריך.','בחירת נייר ראשון','.form5 select','מחקר','compare','.grid>.card:first-child>.inline'],
decision:['החלטה או המתנה','אפשר גם להמתין. כתבו מה הוביל לבחירה ומה עשוי לשנות אותה.','כתיבת הנימוק','textarea','יומן','pen','.grid>.card:last-child .answer'],
mentor:['JARVIS','בחרו הסבר, שאלת אימון או ביקורת על תיעוד. המשוב מקומי ומבוסס כללים.','בדיקת התיעוד האחרון','!.seg button:last-child','למידה','star','.grid>.card:last-child>button:not(:first-of-type)'],
vault:['מקורות וזיכרון','בדקו מה שמור במפגש ואילו רשומות זקוקות להשלמה.','לעיון בתיעודים','@memory','פרטיות','layers'],
growth:['ההתפתחות שלי','בחרו מיומנות לתרגול. סימן אישור מציין מענה נכון על שאלה אחת.','המשך התרגול','~lesson','למידה','chart','.grid>.card:last-child>.stripe'],
monthly:['סקירה חודשית','לפי הסגירה הזמינה. בחרו שינוי שאפשר לבדוק בחודש הבא.','כתיבת יעד','textarea','התפתחות','calendar'],
trading:['Trading Pro','תרגלו כניסה, סטופ ויעד. הסימולציה לא שולחת פקודות.','פתיחת סימולציה','~pro','סביבת תרגול','candles','.grid>.card:last-child>button:nth-of-type(n+3),.grid>.card:first-child>.task:first-of-type'],
prefs:['העדפות תצוגה','בחרו מה ייפתח בכניסה הבאה לקובץ. אפשר לשנות זאת בכל עת.','לבחירת מסך פתיחה','.grid>.card:first-child button','התאמה אישית','gear','.grid>.card:last-child>button:nth-of-type(n+3)'],
journey:['המסלול שלי','המשיכו מהשיעור הראשון שטרם השלמתם במסלול שבחרתם.','לשיעור הבא','~lesson','למידה','route','.grid>.card:last-child p:last-of-type'],
learn:['מרכז הלמידה','קראו את ההסבר ובחרו תשובה. אפשר לנסות שוב בלי הגבלה.','לשאלת התרגול','.grid .answer','תרגול','book','.grid>.card:last-child>.task'],
coach:['תיעוד החלטה','מספיק נימוק אחד כדי להתחיל. פרטים אישיים ותזכורות הם לבחירתכם.','כתיבת החלטה','textarea','יומן','pen','.grid>.card:last-child .stripe,.grid>.card:first-child>label:nth-of-type(4)'],
memory:['יומן אישי','תעדו מה החלטתם ולמה. התרגילים זמניים והיומן המקורי נשאר נפרד.','תיעוד חדש','@decision','זיכרון','book','.grid>.card:first-child>.row>.cta,.grid>.card:last-child>button:first-of-type'],
stats:['מדדי התהליך','בדקו אילו פרטים תיעדתם ובחרו דבר אחד לשיפור.','כתיבת סקירה','textarea','התפתחות','chart','.grid>.card:first-child>button:last-child'],
tools:['הדרכה לפי כלי','בחרו את הכלי שמעניין אתכם ותראו מה כדאי לבדוק בו.','להסבר הנבחר','#detail','הדרכה','tools'],
alerts3:['תזכורות למידה','הפעילו רק את התזכורות שתרצו לראות בבית הלמידה במפגש הזה.','לבחירת התזכורות','input[type=checkbox]','העדפות','bell'],
'/#portfolio-detail':['התיק שלי','עברו משווי התיק לרשימת הניירות כדי לבדוק את המשקל של כל החזקה.','לרשימת ההחזקות','#holdings','תיק','pie','.overview>.portfolio-performance,.overview>.cash-flows'],
'/#holdings':['החזקות','בחרו תקופת השקעה ופתחו שורה כדי לראות את הרכישות שלה.','לפתיחת ההחזקה הראשונה','~holding','תיק','layers','.ttt-home-portfolio-detail,.overview>.deep-analysis,.overview>.cash-flows'],
'/#open-positions':['עסקאות פתוחות','בדקו את העסקאות הפעילות ואת מגבלות הסיכון שלהן.','לפרטי הפוזיציות','#open-positions','מסחר','candles','.ttt-home-portfolio-detail,.portfolio-dashboard,.portfolio-performance,.overview>.cash-flows'],
'/plan':['תוכנית המסחר להיום','בדקו את מצב השוק ואת מגבלות הסיכון לפני מעבר לתרחישים.','לתרחיש הראשון','.plan-section','מסחר','calendar'],
'/today':['סיכום יומי','התחילו בסקירה קצרה. התוכנית המלאה זמינה כשצריך להעמיק.','לתוכנית היום','@/plan','מסחר','calendar','.today-page>.dash-pair:last-of-type'],
'/long-term':['השקעה לטווח ארוך','השוו את ההקצאה בפועל לתוכנית לפני בחינת מועמדות חדשות.','לפרטי התוכנית','.lt-page .card','תכנון','target','.lt-tabs>button:nth-child(n+4)'],
'/journal':['יומן המסחר','בחרו עסקה אחת, השוו לתוכנית ושמרו לקח לפעם הבאה.','חיפוש ביומן','.journal-workspace input[type=search]','תיעוד','book','.journal-grid'],
'/risk':['ניהול סיכונים','בדקו כמה ממסגרת הסיכון נוצל לפני בחינה של מגבלות חדשות.','לגבולות הסיכון','.two-col>article:first-child input','מסחר','shield','.two-col>article:first-child'],
'/analytics':['ביצועי המסחר','הגרף מציג עסקאות מסחר. השקעות לטווח ארוך אינן כלולות.','לגרף הביצועים','#workspace>.stack>article.card','תיק','chart','.pnl-cal-card,.stack>.table-card,.stack>.card:has(.table-wrap),#workspace>.stack>.metrics>article:nth-child(n+5)'],
'/analyze':['ניתוח מניה','חפשו לפי שם חברה או סימול. אפשר גם לבחור נייר מרשימת המעקב.','לחיפוש מניה','#az-company-search','מחקר','search','.analysis-empty'],
'/research':['מחקר חברה','בחרו חברה, נסחו טענה ובדקו איזה מידע עשוי להפריך אותה.','בחירת חברה','#company-search','מחקר','search','.research-top button:nth-child(n+3):not(.btn)'],
'/opportunities':['הזדמנויות ומעקב','בחרו טווח זמן ובדקו אילו ניירות עברו את תנאי הסינון.','לתוצאות לפי טווח','.opp-filter','מחקר','compare','.opp-section[aria-labelledby=opp-watch-title]'],
'/scanner':['סורק אסטרטגיות','בדקו מהו הכלל שמאחורי כל תוצאה.','לתוצאות הסינון','#opp-results-title','מחקר','search','.opp-section[aria-labelledby=opp-watch-title]'],
'/watch':['רשימת מעקב','בחרו נייר קיים לניתוח או הוסיפו סימול חדש.','להוספת סימול','~watch','מחקר','eye','.wl-add'],
'/forward-test':['בדיקה קדימה','השוו את כללי התוכנית לתוצאות שהתקבלו אחריה.','לתוצאות הבדיקה','.ft-card','מסחר','chart',''],
'/agents':['צוות המחקר','בחרו תחום ובדקו מה דרוש לניתוח.','לבחירת תחום','.desk-specialist','מחקר','star','.desk-intro>p'],
'/alerts':['מרכז ההתראות','כאן מופיעות התראות שנשלחו. במפגש הזה אפשר להגדיר תזכורות מקומיות.','לתזכורות הלמידה','@alerts3','מערכת','bell'],
'/settings':['הגדרות החשבון','הגדרות חשבון ונתונים במקום אחד.','לאזור הנתונים','#data','מערכת','gear','.two-col>article:last-child'],
'/mini':['תצוגה מקוצרת','עברו על התוכנית או פתחו את המסך המלא להסברים.','לתוכנית המלאה','@/plan','מסחר','calendar'],
'/more':['כל הכלים','חפשו עמוד לפי שם או בחרו כלי מהרשימה.','חיפוש כלי','~menu','מערכת','tools','.more-group:nth-child(n+4)']
}
const signs={
pie:'M12 2V12H22A10 10 0 1 1 12 2ZM15 2.5V9H21.5A9 9 0 0 0 15 2.5Z',
chart:'M2 3V21H22M5 15L10 10L14 13L22 4M16 4H22V10',target:'M21 12A9 9 0 1 1 12 3M17 12A5 5 0 1 1 12 7M12 12L21 3M17 7V3L20 1V4H23L21 7Z',
shield:'M12 2L21 6V11Q20 19 12 22Q4 19 3 11V6ZM8 12L11 15L16 9',wallet:'M3 7V20H21V7ZM3 7L17 2V7M21 11H15V16H21',
compare:'M3 6H21L17 2M21 18H3L7 22M7 10V14M12 9V15M17 11V13',
pen:'M4 20L5 14L18 1L23 6L10 19ZM15 4L20 9M13 22H22',
star:'M10 3Q11 11 19 12Q11 13 10 21Q9 13 1 12Q9 11 10 3ZM20 2V8M17 5H23',
layers:'M2 8L12 3L22 8L12 13ZM2 13L12 18L22 13M2 18L12 23L22 18',
calendar:'M3 5H21V21H3ZM8 2V8M16 2V8M3 10H21M8 15L11 18L16 13',
candles:'M5 2V8M3 8H7V16H3ZM5 16V21M12 4V6M10 6H14V12H10ZM12 12V20M19 1V4M17 4H21V10H17ZM19 10V15',
gear:'M12 2L21 7V17L12 22L3 17V7ZM16 12A4 4 0 1 1 8 12A4 4 0 1 1 16 12',route:'M4 5H17A4 4 0 0 1 17 13H7A3 3 0 1 0 7 19H21M17 15L21 19L17 23',
book:'M2 4Q8 3 12 7Q16 3 22 4V20Q16 19 12 22Q8 19 2 20ZM12 7V22',
tools:'M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z',
bell:'M3 19L6 15V9A6 6 0 1 1 18 9V15L21 19ZM10 22H14M12 1V3',
search:'M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10M15 15L22 22',
eye:'M1 12Q12 -3 23 12Q12 27 1 12ZM16 12A4 4 0 1 1 8 12A4 4 0 1 1 16 12'
}
function emblem(key){
let spokes=Array.from({length:72},(_,i)=>'<path transform="rotate('+i*5+' 110 110)" d="M110 13v'+(i%6?4:10)+'"/>').join('')
return '<svg class="uxorb" viewBox="0 0 220 220" fill="none" aria-hidden="true"><defs><linearGradient id="material" x2="0.84" y2="1"><stop stop-color="var(--rim)"/><stop offset=".37" stop-color="var(--gem)"/><stop offset=".7" stop-color="var(--ink6)"/><stop offset="1" stop-color="var(--gem)"/></linearGradient><linearGradient id="shine" x2="1" y2=".5"><stop stop-color="var(--spark)"/><stop offset="1" stop-color="var(--rim)"/></linearGradient></defs><g stroke="var(--rim)" opacity=".65">'+spokes+'</g><circle cx="110" cy="110" r="84" stroke="var(--rim)" opacity=".55"/><circle cx="110" cy="110" r="85" stroke="url(#shine)" stroke-width="3" stroke-dasharray="69 108" class="lux"/><g transform="rotate(-14 110 110)"><ellipse cx="110" cy="110" rx="135" ry="46" stroke="var(--spark)" opacity=".68"/><circle cx="238" cy="95" r="4" fill="var(--spark)"/><circle cx="-20" cy="123" r="3" fill="var(--rim)"/></g><rect x="55" y="58" width="110" height="110" rx="28" transform="rotate(45 110 110)" fill="url(#material)" stroke="url(#shine)" stroke-width="2"/><rect x="56" y="48" width="108" height="108" rx="28" transform="rotate(45 110 110)" fill="url(#material)" stroke="url(#shine)" stroke-width="2"/><rect x="60" y="52" width="100" height="100" rx="25" transform="rotate(45 110 110)" fill="var(--ink6)" opacity=".64"/><path transform="translate(78 66) scale(3)" d="'+signs[key]+'" stroke="url(#shine)" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" class="mark6"/></svg>'
}
function getKeyUX(){
let k=current.slice(1)
if(k.startsWith(L))return k.slice(L.length)
if(k.startsWith('/opportunities?tab=watch'))return '/watch'
if(k.startsWith('/opportunities?src=scan'))return '/scanner'
return k.split('?')[0]
}
function contentUX(k){return k.startsWith('/')?document:F('dash').contentDocument}
const expandedUX=new Set()
function guideUX(k){
const d=contentUX(k),config=Object.hasOwn(routesUX,k)?routesUX[k]:null
if(!d?.body)return
let old=d.getElementById('uxGuide')
if(!config){if(F("uxFilter"))F("uxFilter").textContent="";old?.remove();d.body.removeAttribute('data-ux');return}
if(old?.dataset.page===k)return
let [name,help,verb,task,topic,icon,less]=config
if(k==='/plan'&&window.lock4){verb='סקירת החריגה';task='@/risk';help='מגבלת סיכון פעילה. אפשר לעבור על התרחישים כהכנה בלבד.'}
let guide=old||d.createElement('section')
guide.id='uxGuide';guide.dataset.page=k;guide.dataset.topic=topic
d.body.dataset.ux=k
guide.innerHTML='<div class="uxback" aria-hidden="true"></div>'+emblem(icon)+'<div class="uxcopy"><div class="uxlabel"><i></i>'+topic+'　·　TTT</div><h1>'+name+'</h1><p>'+help+'</p><div class="uxactions"><button id="uxDo">'+verb+'　←</button>'+(less?'<button id="uxExpand" aria-expanded="false">עוד פרטים ＋</button>':'')+'</div></div>'
if(!old)d.body.insertBefore(guide,d.getElementById(k.startsWith('/')?'root':'shell'))
let toggle=guide.querySelector('#uxExpand'),st=d.getElementById('uxFilter')||d.createElement('style')
st.id='uxFilter';if(!st.parentNode)d.head.append(st)
function setOpen(open){
if(!toggle){st.textContent='';return}
if(open)expandedUX.add(k);else expandedUX.delete(k)
toggle.setAttribute('aria-expanded',open)
toggle.textContent=open?'פחות פרטים −':({invest:'כל כלי התיק',policy:'כל השדות',mentor:'כלי מחקר',journey:'הסברים',learn:'רשימת שיעורים',coach:'עוד שדות',growth:'שלבי הלמידה','/risk':'כל ההגדרות','/journal':'ניתוח נוסף','/watch':'טופס הוספה','/scanner':'רשימת מעקב','/opportunities':'רשימת מעקב','/analytics':'כל המדדים','/long-term':'כל הלשוניות','/research':'כל הלשוניות','/plan':'כל התרחישים','/settings':'פרטי החיבור'}[k]||'עוד פרטים')+' ＋'
st.textContent=open?'':less.split(',').map(m=>'body[data-ux] '+(k.startsWith('/')?'#root ':'#shell main ')+m).join(',')+'{display:none!important}'
}
setOpen(window.level4===2||expandedUX.has(k))
if(toggle)toggle.onclick=()=>setOpen(!expandedUX.has(k))
guide.querySelector('#uxDo').onclick=()=>{
let frame=d.defaultView
if(task.startsWith('@'))return go(href(task.slice(1)))
if(task==='~menu')return menu()
if(task==='~lesson')return frame.pick(frame.evalNextUX())
if(task==='~pro'){window.startPro=true;return go('/dashboard')}
if(task.startsWith('!'))return d.querySelector('#shell main '+task.slice(1))?.click()
let q=task==='~watch'?'#wl-symbol':task==='~holding'?'.hl-toggle':task
let node=d.querySelector((k.startsWith('/')?'#root ':'#shell main ')+q)
if(!node?.getClientRects().length)setOpen(true)
if(task==='~holding'&&node?.getAttribute('aria-expanded')==='false')node.click()
if(q==='#open-positions'&&node)node.open=true
if(!node?.getClientRects().length)node=d.querySelector(k.startsWith('/')?'#root main':'#shell main')
if(!node)return
if(!node.matches('input,button,textarea,a,select'))node.tabIndex=-1
node.focus({preventScroll:true})
node.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
node.classList.add('selectedUX')
setTimeout(()=>node.classList.remove('selectedUX'),2200)
}
}
function refreshUX(){
const key=getKeyUX()
F('uxLang').hidden=!key.startsWith('/')||['/mini','/dashboard'].includes(key)
if(key.startsWith('/')){guideUX(key);window.scrollTo(0,0)
if(['/#open-positions','/#holdings','/scanner'].includes(key))setTimeout(()=>{if(getKeyUX()===key)window.scrollTo({top:0,behavior:'instant'})},100)}
else {F('uxGuide')?.remove();document.body.removeAttribute('data-ux');if(F('uxFilter'))F('uxFilter').textContent=''}
}

function menuFilter(input){
 const q=input.value.trim().toLowerCase()
 let total=0
 F('map').querySelector('div').innerHTML=areas.map(([label,tabs],idx)=>{
  const links=Object.entries(tabs).map(([group,keys])=>{
   const matches=keys.filter(key=>(label+' '+group+' '+labels[href(key)]+' '+href(key)).toLowerCase().includes(q))
   total+=matches.length
   return matches.length?'<section><strong>'+group+'</strong>'+matches.map(key=>navlink(key,labels[href(key)],current==='#'+href(key))).join('')+'</section>':''
  }).join('')
  return links?'<details '+(q||sections[idx][2].map(href).includes(current.slice(1))?'open':'')+'><summary>'+label+'<small>'+sections[idx][2].length+' כלים</small></summary><article>'+links+'</article></details>':''
 }).join('')
 F('noneUX').hidden=total>0
}
 const draft3=window.draft3
 // Keep the native portfolio reachable if an embedded workspace cannot start.
 F('dash').addEventListener('load',()=>{
   const frame=F('dash')
   if(!frame?.hasAttribute('srcdoc'))return
   const style=frame.contentDocument.createElement("style")
   style.textContent=window.frameStyles||""
   frame.contentDocument.head.append(style)
   frame.contentDocument.body.classList.toggle("expert4",window.level4>0)
   if(!frame.contentDocument?.querySelector('#shell main,#ticker button')){
     go('/#portfolio-detail')
   }
 })
 const exposed={guideUX,go,menu,isLight,setMode,resetSession,calmToggle,syncTheme}
 Object.assign(window,exposed)
 F('original').onclick=F('restoreNav').onclick=original
 F('theme5').onclick=themeFive
 F('open5').onclick=menu
 F('calm').onclick=calmToggle
 F('guide5').onclick=contextTool
 F('lookup').oninput=e=>menuFilter(e.target)
 F('map').querySelector('button').onclick=()=>F('map').close()
 F('uxLang').onclick=()=>{
 const el=document.querySelector('#root .lang-toggle')
 el?.click()
 setTimeout(()=>{if(F('uxLang')&&el)F('uxLang').textContent=el.textContent},100)
 }
 container.addEventListener('click',e=>{
 const a=e.target.closest('a[href^="#/"]')
 if(a){e.preventDefault();go(a.hash.slice(1))}
 })
 return {
 show(path,account,skipHome){
 if(path.startsWith('/dashboard?')&&!path.startsWith(L))path=L+'home'
 if(path.startsWith(L)&&!Object.hasOwn(labels,path)&&path!==L+'calm')path=L+'home'
 const sameView=current==='#'+path
 current='#'+path
 window.pulseHash=current
 window.pulseAccount=account
 // A background price or journal response must not replace the user's active lesson.
 if(sameView && ['learn','journey','alerts3','prefs','trading','tools','coach','decision'].some(k=>path===L+k)
    && F('dash')?.hasAttribute('srcdoc')){
   F('dash').contentWindow?.updateScenario?.()
   return
 }
 if(account?.rows.length){
   if(!account.rows[draft3.symbol1])draft3.symbol1=0
   for(const i of [0,1])if(!account.rows[draft3.research[i]])delete draft3.research[i]
 }
 if(path.startsWith('/dashboard')&&!account){
 paintNav();refreshUX();document.body.classList.remove('home')
 F('dash').removeAttribute('srcdoc');return
 }
 route(skipHome)
 },
 destroy(){
 container.remove()
 F('uxGuide')?.remove();F('uxFilter')?.remove()
 delete document.body.dataset.ux;delete document.body.dataset.kind
 document.body.classList.remove('home')
 for(const k of [...Object.keys(exposed),'pulseAccount','pulseHash','draft3','startPro','art3'])delete window[k]
 }
 }
}
