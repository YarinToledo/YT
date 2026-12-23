const account=(window.frameElement?.taskAccount??parent.pulseAccount);
const $=id=>document.getElementById(id), esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const icons={home:'M3 10L12 3L21 10V21H15V14H9V21H3Z',chart:'M3 3V21H22M7 16L12 10L15 13L22 5M16 5H22V11',book:'M12 6Q6 2 2 5V20Q6 17 12 21Q18 17 22 20V5Q18 2 12 6V21',route:'M6 7a2.5 2.5 0 1 1 .01 0H16a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6H16M21 19a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0',pen:'M4 21L5 15L17 3L21 7L9 19ZM14 6L18 10',bag:'M3 8H21V21H3ZM8 8V4H16V8M3 13Q12 16 21 13M12 13V16',sun:'M12 2V4M12 20V22M2 12H4M20 12H22M5 5L6 6M18 18L19 19M19 5L18 6M6 18L5 19M17 12a5 5 0 1 1-10 0a5 5 0 1 1 10 0',moon:'M21 13A9 9 0 0 1 11 3a8 8 0 0 0 10 10Z',star:'M10 3Q10 11 2 12Q10 13 10 21Q11 13 19 12Q11 11 10 3ZM19 2V8M16 5H22',menu:'M3 5H21M3 12H21M3 19H21',yes:'M4 12L10 18L21 6',bell:'M4 18H20L18 15V9a6 6 0 0 0-12 0V15Z M10 21H14 M12 1V3',tools:'M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z'}
const I=k=>'<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true"><path d="'+icons[k]+'"/></svg>'
const page=window.frameElement?.dataset.task||parent.pulseHash.split('learn=')[1]||'home',s=parent.draft3
if(!s.init)Object.assign(s,{init:true,level:0,track:0,done:[[],[]],entries:[],notes:[],flags:[true,true],example:true,lesson:0,form:{},answers:{},review:[],start:true})
const levels=['מתחיל','רגיל','מקצועי'],stages=['יסודות','תכנון','תרגול','עצמאות','שיפור'],tracks=['השקעה לטווח ארוך','מסחר'],done=s.done[s.track],t=s.track,idx=stages.findIndex((_,i)=>!done.includes(i)),next=idx<0?4:idx
const money=n=>(n<0?'−':'')+'$'+Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}),invest=account.rows.reduce((v,r)=>v+r.value,0),total=invest+account.cash
const navs=[['home','בית','home'],['journey','המסלול שלי','route'],['learn','למידה','book'],['memory','יומן וזיכרון','pen'],['stats','ההתפתחות שלי','chart'],['tools','כלים','tools']]
function go(k){if(k==='alerts')k='alerts3';if(k===page){draw();scrollTo(0,0);return}parent.go(k.startsWith('/')?k:'/dashboard?learn='+k)}
function btn(label,k,c=''){return '<button class="'+c+'" data-click="go(\''+k+'\')">'+label+'</button>'}
function act(label,code,c=''){return '<button class="'+c+'" data-click="'+code+'">'+label+'</button>'}
function reload(){location.reload()}
function refresh(){parent.document.querySelector('#dash').srcdoc=parent.document.querySelector('#dash').srcdoc}
function pick(i){s.lesson=i;s.feedback='';go('learn')}
function toggle(){parent.setMode(!parent.isLight());document.body.classList.toggle('day',parent.isLight());document.body.style.setProperty('--art','url('+parent.art3[+parent.isLight()]+')')}
function stamp(ic,ok){return '<span class="stamp '+(ok?'ok':'')+'">'+I(ok?'yes':ic)+'</span>'}
function title(a,b){return '<div class="section"><h1>'+a+'</h1><p>'+b+'</p></div>'}
function task(ic,a,b,c,ok=false){return '<div class="task">'+stamp(ic,ok)+'<div><b>'+a+'</b><small>'+b+'</small></div>'+c+'</div>'}
function wrap(a,b){return '<div class="grid"><div class="card stack">'+a+'</div><div class="card stack">'+b+'</div></div>'}
const lessons=t?[
['הגדרת כללי מסחר','כלל שנכתב לפני העסקה מאפשר לבחון את הביצוע אחריה.','מה ניתן לבדוק ביומן?','האם פעלתי לפי הכלל שהגדרתי','האם ידעתי מראש את המחיר הבא',0],
['תוכנית לפני פעולה','תוכנית כוללת סיבה, תנאי ביטול ומגבלת סיכון.','איזו תוכנית אפשר לבדוק בדיעבד?','אצא כשארגיש שזה הזמן','אבחן מחדש אם התנאי שתיעדתי יפסיק להתקיים',1],
['תרגול ללא כסף','תרגיל מדמה החלטה בתנאים נבחרים. התוצאה תלויה בהנחות.','מה אפשר להסיק מסימולציה אחת?','איך התרחיש שהגדרתי מתנהג','מה תהיה התוצאה בפועל',0],
['בדיקת הנחות','חפשו גם ראיות שסותרות את הרעיון המקורי.','מה יחזק את הבדיקה?','לבחון רק תרחיש חיובי','להגדיר איזה מידע ישנה את דעתי',1],
['סקירת ביצוע','משווים בין תנאי התוכנית לבין הפעולה בפועל.','איזו שאלה בוחנת משמעת?','האם עמדתי בתנאי שכתבתי?','האם סיימתי ברווח?',0]
]:[
['הגדרת מטרה','מטרה מתארת למה נועד הכסף ומתי תזדקקו לו. לשתי מטרות יכול להיות אופק זמן שונה.','מה חסר במשפט ״אני חוסך ללימודים״?','שם המניה הבאה','מועד השימוש המשוער בכסף',1],
['בדיקת פיזור','שתי קרנות עשויות להחזיק באותן חברות. כדי להבין את החשיפה, בודקים גם את הנכסים שבתוך הקרנות.','מה כדאי להשוות כדי לזהות חפיפה?','את שמות הקרנות בלבד','את הרכב ההחזקות ואת המשקלים',1],
['בדיקת תרחיש','בתרגיל נבדוק שינוי בערך ההחזקות בלבד. המזומן נשאר קבוע.','אם ההחזקות ירדו ב־10%, מה יקרה למזומן במודל הזה?','יישאר ללא שינוי','יירד גם הוא ב־10%',0],
['בחינת מחקר','לכל טענה במחקר כדאי לצרף מקור ותאריך ולבדוק גם טענה מנוגדת.','איך מבדילים בין עובדה לתחזית?','בודקים מה נמדד ומה עדיין בגדר הנחה','סומכים על הניסוח המשכנע יותר',0],
['למידה מהחלטה','השוו את מה שהיה ידוע בזמן ההחלטה לכללים שלכם. את התוצאה הכספית בודקים בנפרד.','מה אפשר ללמוד גם כשהתוצאה עדיין לא ידועה?','מה יהיה הרווח','אם בדקתי את ההנחות שתיעדתי',1]]
const tools=[
['התיק שלי','/#portfolio-detail','מה השתנה בשווי?','השוו בין סכום ההפקדות, המזומן ושווי הניירות. בדקו אילו שינויים נובעים מתנועות בחשבון.'],
['תוכנית לטווח ארוך','/long-term','מה מטרת התוכנית?','נסחו מטרה, מועד ושאלה לבחינה תקופתית.'],
['התוכנית להיום','/plan','מה מצריך תשומת לב?','אפשר לסיים את הבדיקה גם בלי לבצע עסקה. נתוני השירותים החיצוניים כאן להדגמה.'],
['עסקאות פתוחות','/#open-positions','מה היו תנאי ההחלטה?','פתחו את הבדיקה המודרכת ותעדו מתי תשנו את דעתכם.'],
['סורק מניות','/scanner','למה הנייר הופיע?','בדקו את כלל הסינון ואת שעת הבדיקה. לדוגמה, בסינון לפי שינוי יומי חיובי מתוך נתוני הסגירה השמורים התקבלו '+account.rows.filter(r=>r.day>0).map(r=>r.sym).join(', ')+'. זו דוגמת סינון מקומית.'],
['ניתוח מניה','/analyze','מה תומך ברעיון ומה סותר אותו?','השוו טענה למקור מתוארך וכתבו מה עשוי להפריך אותה.'],
['מחקר','/research','עד כמה המקור עדכני?','הבחינו בין מדידה היסטורית, אומדן ותחזית.'],
['ניהול סיכונים','/risk','מה קורה בתרחיש אחר?','הזיזו את המחוון ובחנו את השינוי בשווי התיק במודל הפשוט.'],
['יומן מסחר','/journal','מה עשיתם ולמה?','תעדו סיבה ולקח סמוך למועד ההחלטה.'],
['ביצועים','/analytics','מה למדתי מהתהליך?','עברו גם למדדי ההתפתחות לצד התוצאה הכספית.'],
['בדיקת אסטרטגיה','/agents','איך הכללים עבדו בעבר?','בדקו תשואה, סיכון ועמלות לאורך זמן.'],
['התראות','/alerts','איזו תזכורת תעזור לי?','בחרו אילו תזכורות מקומיות להציג בבית.'],
['מעקב','/watch','למה הוספתי את הנייר?','רשמו מה השתנה מאז שהוספתם אותו למעקב.'],
['הזדמנויות','/opportunities','מהם תנאי הסינון?','בדקו את זמן הנתונים ואת מקור התוצאה.'],
['בדיקה קדימה','/forward-test','האם הכלל הוגדר מראש?','השוו את התוצאות לתנאים המקוריים.']]
function portfolio(){return '<section class="card"><div class="row"><h2>התיק שלי</h2><small>שערי סגירה · ' + (window.frameElement?.taskAccount??parent.pulseAccount).date + '</small>'+btn('לכל ההחזקות ←','/#portfolio-detail','link')+'</div><div class="metrics">'+[['שווי התיק',total],['מזומן פנוי',account.cash],['שווי ההחזקות',invest],['רווח והפסד פתוח',account.rows.reduce((a,b)=>a+b.gain,0)]].map(([k,v])=>'<div><small>'+k+'</small><bdi class="'+(v<0?'bad':'')+'">'+money(v)+'</bdi></div>').join('')+'</div>'+(s.level===0?'<p style="margin-top:14px">שווי התיק כולל מזומן ואת שווי הניירות לפי מחיר הסגירה.</p>':'')+(s.level?account.rows.slice(0,s.level===1?3:account.rows.length).map(r=>task('chart',r.sym,'משקל מהתיק '+(100*r.value/total).toFixed(1)+'% · '+money(r.value),btn('ניתוח','/analyze?s='+r.sym))).join(''):'')+'</section>'}
function coachHead(){return '<div class="row"><div class="inline"><span class="orb">'+I('star')+'</span><b dir="ltr">JARVIS</b></div><span class="pill">הדרכה מקומית</span></div>'}
function home(){
let n=done.length,l=lessons[next],recent=s.notes.find(x=>x.track===t),checks=[n>0,s.entries.some(e=>e.track===t),s.review.includes(t)]
return '<section class="hero"><div class="intro"><div class="eyebrow">שלום　·　'+tracks[t]+'</div><h1>'+(n===5?'סיימת את חמשת השיעורים':t?'בונים תוכנית מסחר':'הדרך שלך כמשקיע')+'</h1><p>'+(n===5?'אפשר לחזור לתרגול ולבחון החלטות קודמות.':'השיעור הבא שלך הוא '+l[0]+'. יש לך שתי דקות?')+'</p><div class="row"><b>המסלול שלי</b><small>'+n+' מתוך 5 שיעורים הושלמו</small></div><div class="path">'+stages.map((x,i)=>act(x,'pick('+i+')',done.includes(i)?'done':i===next?'now':'')).join('')+'</div><div class="inline">'+act(n?'להמשך הלמידה　←':'להתחלת השיעור　←','pick('+next+')','cta')+btn('למסלול המלא','journey','link')+'</div></div></section><div class="grid"><section class="card"><div class="row"><h2>התוכנית שלי להיום</h2><span class="pill">'+checks.filter(Boolean).length+' מתוך 3</span></div>'+task('book',n?'שיעור ראשון הושלם':l[0],'למידה · 2 דקות',act(n?'להמשך':'להתחלה','pick('+next+')'),checks[0])+task('pen','תיעוד החלטה','גם המתנה היא החלטה · 3 דקות',btn('לתיעוד','coach'),checks[1])+task('chart','סקירה עצמית','מה אעשה אחרת בפעם הבאה?',btn('לסקירה','stats'),checks[2])+'</section><section class="card coach">'+coachHead()+'<div><h3>'+(recent?'לקח ששמרת לעצמך':t?'מה יגרום לך לעצור?':'מתי תזדקק לכסף?')+'</h3><p style="overflow-wrap:anywhere">'+(recent?esc(recent.text):t?'לפני התרגול, נסח כלל אחד שאפשר לבדוק בסיום.':'לפני שבוחרים במה להשקיע, כדאי לנסח מטרה ולציין מתי הכסף ישמש אותך. אפשר לתרגל כאן גם בלי עסקה.')+'</p></div><div class="inline">'+btn('בדיקת החלטה ←','coach','cta')+btn('הזיכרון שלי','memory','link')+'</div></section></div>'+portfolio()+'<div class="grid"><section class="card"><h2>סביבת העבודה</h2>'+[...(t?[2,3,4,7]:[1,0,6,7]),...(s.level?[12,13]:[]),...(s.level===2?[10,14,5]:[])].map(i=>task('tools',tools[i][0],s.level===2?'':tools[i][2],btn('פתיחה',tools[i][1]))).join('')+'</section><section class="card stack"><h2>התזכורות שלי</h2>'+reminders()+btn('הגדרת תזכורות','alerts','link')+btn('לכלים ולמפת ההדרכה','tools')+'</section></div>'}
function journey(){return title('המסלול שלי','כל שיעור מסתיים בשאלת הבנה. אפשר לחזור לכל שלב או לדלג אליו.')+wrap('<h2>'+tracks[t]+'</h2>'+lessons.map((l,i)=>task('route',stages[i]+' · '+l[0],done.includes(i)?'הושלם':'תרגיל קצר',act('פתיחה','pick('+i+')'),done.includes(i))).join(''),'<h2>התאמה אישית</h2><p>מה תרצה לתרגל? לכל מסלול יש התקדמות משלו.</p>'+[0,1].map(i=>act(tracks[i], 's.track='+i+';s.edit=null;s.form={};s.lesson=0;s.feedback=null;refresh()',t===i?'cta':'')).join('')+'<p>תצוגת מתחיל מציגה הסברים וכלים מרכזיים. ברמה רגילה יוצגו גם ההחזקות הגדולות. ברמה מקצועית יוצגו כל ההחזקות וכלי מחקר מתקדמים.</p>'+btn('פתיחת הבית','home'))}
function scenarioTotal(pct){
 const current=(window.frameElement?.taskAccount??parent.pulseAccount)
 return current.cash+current.rows.reduce((sum,row)=>sum+row.value,0)*(1+pct/100)
}
function updateScenario(){
 const box=document.querySelector('[data-no-scenario], [data-scenario]')
 if(!box)return
 const slider=box.querySelector('input')
 if(slider && (window.frameElement?.taskAccount??parent.pulseAccount).rows.length){
   $('out').textContent=slider.value+'% → '+money(scenarioTotal(+slider.value))
 }else if(!!slider !== !!(window.frameElement?.taskAccount??parent.pulseAccount).rows.length)box.outerHTML=scenario()
}
function scenario(){
 if(!(window.frameElement?.taskAccount??parent.pulseAccount).rows.length)return '<div class="stripe" data-no-scenario><b>תרחיש שינוי בשווי</b><p>כדי לחשב את השינוי דרושים נתוני סגירה של שתי החזקות. אפשר להמשיך בתרגול.</p>'+btn('פירוט החזקות','/#portfolio-detail')+'</div>'
 return '<div class="stripe" data-scenario><b>תרחיש להמחשה בלבד</b><p>כל ההחזקות משתנות יחד והמזומן קבוע. ללא עמלות או תנועות נוספות.</p><input aria-label="שינוי באחוזים" type="range" min="-30" max="30" value="-10" data-input="document.getElementById(\'out\').textContent=this.value+\'% → \'+money(account.cash+invest*(1+this.value/100))"><bdi id="out">-10% → '+money(scenarioTotal(-10))+'</bdi></div>'}
function answer(i){let l=lessons[s.lesson],correct=i===l[5];if(correct&&!done.includes(s.lesson))done.push(s.lesson);s.feedback=correct?'ok':'try';draw()}
function learning(){let i=s.lesson,l=lessons[i],ok=s.feedback==='ok';return title('מרכז הלמידה',tracks[t]+' · שיעור '+(i+1)+' מתוך 5')+wrap('<h2>'+l[0]+'</h2><p>'+l[1]+'</p>'+(i===2?scenario():'')+'<h3>'+l[2]+'</h3>'+[0,1].map(j=>act(l[3+j],'answer('+j+')','answer')).join('')+(s.feedback?'<div class="stripe"><b class="'+(ok?'good':'hot')+'">'+(ok?'נכון, השיעור הושלם':'נסו שוב')+'</b><p>'+l[1]+'</p></div>':'')+(ok?btn('חזרה למסלול ←','journey','cta'):'')+btn('לתרגול בהחלטה משלך','coach','link'),'<h2>כל השיעורים</h2>'+lessons.map((a,j)=>task('book',a[0],stages[j],act(i===j?'כאן':'לשיעור','pick('+j+')'),done.includes(j))).join('')+btn('כלים קשורים','tools'))}
const questions=['מה החלטת ולמה? אפשר גם להמתין.','איזה מקור בדקת ומתי?','מה עשוי לשנות את דעתך?','מה הרגשת בזמן ההחלטה?','איזה לקח תרצה לקחת להמשך?']
function coach(){let n=s.notes.find(x=>x.track===t)
return title('בדיקת החלטה','תרגיל אישי עם JARVIS · שאלות קבועות ומשוב לפי השדות שמילאת. אין חיבור למודל חיצוני.')+wrap(coachHead()+questions.map((q,i)=>'<label>'+q+'<textarea rows="2" data-input="s.form['+i+']=this.value" placeholder="'+['למשל, להמתין עד שאגדיר מטרה','מקור ותאריך','מידע שיסתור את ההנחה','אופציונלי','משפט אחד לעצמי'][i]+'">'+esc(s.form[i])+'</textarea></label>').join('')+'<label><input type="checkbox" '+(s.form.rule?'checked':'')+' data-change="s.form.rule=this.checked"> פעלתי לפי כלל שהגדרתי מראש</label><label><input type="checkbox" '+(s.form.keep?'checked':'')+' data-change="s.form.keep=this.checked"> להזכיר לי את הלקח בהחלטה הבאה במסלול זה</label><p id="warn" role="alert"></p>'+act('בדיקה ושמירה זמנית ביומן','save()','cta'),'<h2>לפני שמחליטים</h2><p>מה ידוע, מה השערה ואילו נתונים עוד חסרים?</p>'+(n?'<div class="stripe">מתוך החלטה '+n.id+'<p>'+esc(n.text)+'</p></div>':'<p>לא נבחר לקח אישי לתזכורת במסלול הזה.</p>')+scenario()+btn('למחקר','/research')+btn('לניהול סיכונים','/risk')+btn('לגרפים ומסחר','/dashboard')+'<small>הטיוטה נשמרת במפגש הזה בלבד. אין שליחת פקודות או כתיבה לחשבון.</small>')}
function save(){let f=s.form;if(!f[0]?.trim()||f.keep&&!f[4]?.trim()){return $('warn').textContent='יש למלא החלטה, ואם בחרת בתזכורת גם לקח.'}if(s.edit){s.entries=s.entries.filter(x=>x.id!==s.edit);s.notes=s.notes.filter(x=>x.id!==s.edit)}let e={...f,id:s.edit||(s.no=(s.no||0)+1),track:t};s.entries.unshift(e);if(f.keep)s.notes.unshift({id:e.id,text:f[4],track:t});s.edit=null;s.form={};go('memory')}
function edit(id){let e=s.entries.find(x=>x.id===id);s.form={...e};s.edit=id;s.track=e.track;go('coach')}
function remove(id){if(s.edit===id){s.form={};s.edit=null}s.notes=s.notes.filter(n=>n.id!==id);s.entries=s.entries.filter(e=>e.id!==id);draw()}
function feedback(e){return !e[1]?.trim()?'חסר מקור. בפעם הבאה כדאי לציין מה בדקת ומתי.':!e[2]?.trim()?'כדאי להגדיר איזה מידע ישנה את ההחלטה.':!e.rule?'כתבת מקור וטיעון נגדי. מה היה הכלל שהנחה אותך?':'תיעדת מקור, תנאי לבחינה מחדש ועמידה בכלל. אפשר לבדוק בהמשך מה קרה בפועל.'}
function records(){return s.entries.map(e=>'<article class="stripe stack"><b>החלטה '+e.id+' · '+tracks[e.track]+'</b>'+questions.map((q,i)=>e[i]?'<div><small>'+q+'</small><div>'+esc(e[i])+'</div></div>':'').join('')+'<p>'+feedback(e)+'</p><div class="inline">'+act('עריכה','edit('+e.id+')')+act('מחיקה','remove('+e.id+')')+'</div></article>').join('')||'<p>עדיין אין החלטות במפגש הזה. אפשר להתחיל בתיעוד קצר של שאלה שעדיין פתוחה.</p>'}
function memory(){return title('יומן וזיכרון אישי','התרגילים זמניים עד לשמירה מפורשת. היומן הקבוע מפריד אותם מעסקאות אמיתיות.')+wrap('<div class="row"><h2>ההחלטות שלי</h2>'+btn('תיעוד חדש','coach','cta')+'</div>'+records(),'<h2>לקחים לתזכורת</h2>'+(s.notes.map(n=>'<div class="stripe stack">'+esc(n.text)+'<small>מתוך החלטה '+n.id+' · '+tracks[n.track]+'</small>'+act('הפסקת התזכורת','forget('+n.id+')')+'</div>').join('')||'<p>בעת תיעוד החלטה אפשר לבחור אם להזכיר את הלקח בפעם הבאה. אפשר לערוך או למחוק את התיעוד.</p>')+btn('החלטה או המתנה','decision')+btn('יומן המסחר הקיים','/journal')+btn('למדדי ההתפתחות','stats'))}
function forget(id){s.notes=s.notes.filter(x=>x.id!==id);s.entries.find(x=>x.id===id).keep=false;draw()}
function stat(label,v,n){return '<div><div class="row"><b>'+label+'</b><bdi>'+(n?v+' / '+n:'אין נתונים')+'</bdi></div><div class="strip"><i style="width:'+(n?100*v/n:0)+'%"></i></div></div>'}
function stats(){let a=s.entries.filter(e=>e.track===t),n=a.length;return title('ההתפתחות שלי','מדדי התהליך מבוססים על תיעוד עצמי במפגש הזה בלבד · '+tracks[t])+wrap('<div class="row"><h2>איכות התיעוד</h2><span class="pill">'+n+' החלטות</span></div>'+stat('שיעורים שהושלמו',done.length,5)+[['מקור שנרשם',1],['תנאי לבחינה מחדש',2],['לקח שנכתב',4],['דיווח על עמידה בכלל','rule']].map(([label,k])=>stat(label,a.filter(e=>String(e[k]||'').trim()).length,n)).join('')+'<small>המונה סופר החלטות עם שדה מלא או סימון. אין כאן בדיקה של נכונות התוכן.</small><p>'+(n?feedback(a[0]):'אין עדיין בסיס להערכת שינוי. תעדו החלטה ראשונה כדי להפעיל את המדדים.')+'</p>'+btn('פתיחת התיעודים','memory','link')+act('השוואת תקופות לדוגמה','example()'),'<h2>סקירה עצמית</h2><label>מה אעשה אחרת בפעם הבאה?<textarea id="review" data-input="s.reviewText'+t+'=this.value">'+esc(s['reviewText'+t])+'</textarea></label>'+act(s.review.includes(t)?'הסקירה הושלמה ✓':'סיום סקירה','review()','cta')+'<p id="msg"></p><h3>התוצאה הכספית בנפרד</h3><p>'+(today?'נתוני התיק והיומן ל־'+today:'נתוני סגירה אינם זמינים')+'. התרגילים המקומיים אינם משנים את התוצאות.</p>'+btn('לניתוח הביצועים','/analytics')+btn('לתוכנית להיום','/plan'))}
function review(){if(!$('review').value.trim())return $('msg').textContent='כתוב דבר אחד שתרצה לשנות.';if(!s.review.includes(t))s.review.push(t);draw()}
function example(){$('pop').innerHTML='<div class="stack"><h2>דוגמה בלבד · נתונים מומצאים</h2><p>כמה החלטות כללו מקור מתוך כלל ההחלטות שתועדו בכל תקופה?</p>'+stat('תקופה קודמת',4,10)+stat('תקופה נוכחית',7,10)+'<p>בשלוש החלטות נוספות תועד מקור. מכאן אי אפשר לקבוע שהתוצאות הכספיות השתפרו.</p>'+act('סגירה','document.querySelector("dialog").close()'.replaceAll('"',"'"))+'</div>';$('pop').showModal()}
function reminders(){return (s.flags[0]?'<p>השיעור הבא · '+lessons[next][0]+'</p>':'')+(s.flags[1]?'<p>'+(s.review.includes(t)?'הסקירה שלך הושלמה':'נותרה סקירה קצרה להיום')+'</p>':'')||'<p>התזכורות כבויות</p>'}
function alerts(){return title('התזכורות שלי','התזכורות מופיעות בבית במפגש הנוכחי בלבד.')+wrap(['שיעור הבא','סקירת החלטות'].map((x,i)=>'<label><input type="checkbox" '+(s.flags[i]?'checked':'')+' data-change="s.flags['+i+']=this.checked;draw()"> '+x+'</label>').join('')+btn('למרכז ההתראות הקיים','/alerts'),reminders()+btn('חזרה לבית','home'))}
function guide(){let i=s.tool??(t?2:0),x=tools[i];return title('כלים והדרכה','בחרו כלי כדי לראות מה אפשר לבדוק בו ולפתוח את המסך הקיים.')+wrap('<div class="group">'+tools.map((r,j)=>act(r[0],'s.tool='+j+';draw();document.getElementById(\'detail\').scrollIntoView({block:\'nearest\'})',i===j?'cta':'')).join('')+'</div>'+act('כל עמודי המערכת','parent.menu()'),'<h2 id="detail">'+x[0]+'</h2><h3>'+x[2]+'</h3><p>'+x[3]+'</p>'+(i===7?scenario():'')+btn('פתיחת '+x[0]+' ←',x[1],'cta')+btn(['המסלול שלי','תיעוד מטרה','תוכנית הלמידה','בדיקת החלטה','מחקר','בדיקת הנחות','תיעוד מקור','תרגול','זיכרון אישי','ההתפתחות שלי','מאמן אישי','תזכורות','תיעוד מעקב','מחקר','תרגול'][i],['journey','coach','home','coach','/research','coach','coach','learn','memory','stats','coach','alerts','coach','/research','learn'][i]))}
const weight=v=>(v/total*100).toFixed(1)+'%'
function popup(content){$('pop').innerHTML='<div class="stack">'+content+'</div>';if(!$('pop').open)$('pop').showModal()}
function splitView(){
popup('<div class="row"><h2>חלוקת התיק</h2>'+act('סגירה',"$('pop').close()")+'</div><p>אחוזים משווי התיק כולל מזומן · ' + (window.frameElement?.taskAccount??parent.pulseAccount).date + '</p><div>'+[['מזומן',account.cash],...account.rows.map(r=>[r.sym,r.value])].map(([x,v])=>'<div class="item"><b>'+x+'</b><span><i style="width:'+weight(v)+'"></i></span><bdi>'+money(v)+'</bdi><bdi>'+weight(v)+'</bdi></div>').join('')+'</div><p>החלוקה מציגה ניירות בנפרד. היא לא בודקת חפיפה בין החברות שבתוך הקרנות.</p>'+btn('לתוכנית לטווח ארוך','/long-term')+act('סיימתי לבדוק ✓',"s.checked=true;$('pop').close();draw()",'cta'))
}
function noteBox(){
popup('<div class="row"><h2>רגע למחשבה</h2>'+act('סגירה',"$('pop').close()")+'</div><label>מה החלטת, ומה הוביל לכך?<textarea id="why" maxlength="420" placeholder="אפשר גם לכתוב למה בחרת להמתין">'+esc(s.quickWhy)+'</textarea></label><label>מה תרצה לזכור בפעם הבאה?<textarea id="what" maxlength="240" placeholder="לקח אחד לעצמי">'+esc(s.quickWhat)+'</textarea></label><small>התיעוד יופיע ביומן הזמני עד לרענון או לסגירה. הלקח יוצג בבית כל עוד התזכורת פעילה.</small><p role="alert" id="hint"></p>'+act('שמירה למפגש הזה','quickSave()','cta')+btn('לתיעוד המודרך','coach','link'))
}
function quickSave(){
let a=$('why').value.trim(),b=$('what').value.trim()
if(!a||!b){$('hint').textContent='יש למלא החלטה ולקח קצר.';return}
let id=s.no=(s.no||0)+1
s.entries.unshift({id,track:t,0:a,4:b,keep:true})
s.notes.unshift({id,track:t,text:b})
$('pop').close();draw()
}
function simple(){
let day=parent.isLight(),r=account.rows[0],last=s.notes.find(n=>n.track===t)
let links=[['home','בית','home'],['/#portfolio-detail','התיק שלי','bag'],['memory','היומן שלי','pen'],['journey','למידה','book']].map(([k,v,ic])=>btn(I(ic)+v,k,k==='home'?'active':'')).join('')
let menu='<button class="ico" title="כל הכלים" aria-label="כל הכלים" data-click="parent.menu()">'+I('menu')+'</button>'
let logo='<button class="logo" data-click="go(\'home\')"><svg viewBox="0 0 32 32" fill="currentColor"><path d="M1 29V20L6 17V29ZM9 29V14L14 11V29ZM17 29V9L22 6V29ZM25 29V4L30 1V29Z"/></svg><b>TTT</b><span>THE<br>TRADING TEAM</span></button>'
$('shell').innerHTML='<header><nav>'+logo+'<div class="seg">'+links+'</div><div class="inline"><button class="ico" id="theme3" aria-label="החלפת מצב" data-click="toggle()">'+I(day?'moon':'sun')+'</button>'+menu+'</div></nav></header><main><div class="bar row"><h1>שלום</h1><small><i class="dot"></i> נתוני חשבון · סגירת ' + (window.frameElement?.taskAccount??parent.pulseAccount).date + '</small></div>'+
'<section class="hero"><div class="intro"><div class="label">שווי התיק שלי</div><bdi class="value">'+money(total)+'</bdi><div class="cashline"><i style="width:'+weight(invest)+'"></i></div><div class="numbers"><div><small><i class="dot"></i>מושקע · '+weight(invest)+'</small><bdi>'+money(invest)+'</bdi></div><div><small><i class="dot"></i>מזומן · '+weight(account.cash)+'</small><bdi>'+money(account.cash)+'</bdi></div></div><div class="inline">'+btn('לפתיחת התיק　←','/#portfolio-detail','cta')+act('איך התיק מחולק?','splitView()','link')+'</div></div></section>'+
'<div class="grid"><article class="card"><div class="inline">'+stamp('chart',s.checked)+'<h2>'+(s.checked?'הבדיקה הושלמה':'מה כדאי לבדוק?')+'</h2></div><p>'+(s.checked?'עברת על חלוקת התיק במפגש הזה. אפשר לסיים כאן גם בלי לבצע עסקה.':'<strong>'+r.sym+' היא ההחזקה הגדולה ('+weight(r.value)+').</strong> האם המשקל שלה עדיין מתאים לתוכנית שלך?')+'</p>'+(s.checked?btn('לתוכנית שלי ←','/long-term','link'):act('לבדיקת החלוקה ←','splitView()','link'))+'</article>'+
'<article class="card"><div class="inline">'+stamp('pen')+'<h2>'+(last?'לקח ששמרת לעצמך':'לקח מההחלטה האחרונה')+'</h2></div><p>'+(last?esc(last.text):'מה תרצה לזכור בפעם הבאה? אפשר לתעד גם בחירה להמתין.')+'</p><div class="inline" style="margin-top:auto">'+act(last?'תיעוד נוסף ←':'לכתיבת לקח קצר ←','noteBox()','link')+(last?btn('לעריכה ביומן','memory','link'):'')+'</div></article></div>'+
'<div class="foot"><div class="inline">'+btn('התוכנית להיום','/plan','link')+btn('ההתפתחות שלי','stats','link')+act('כל הכלים','parent.menu()','link')+'</div><small dir="ltr">TTT 3.0　·　The Trading Team</small></div></main><div class="mobile">'+links+act(I('tools')+'עוד','parent.menu()')+'</div>'
}

function legacyDraw(){let day=parent.isLight();document.body.classList.toggle('day',day);document.body.style.setProperty('--art','url('+parent.art3[+day]+')');if(page==='classicOne'){document.body.classList.add('quiet');$('shell').innerHTML=prevOne();return}if(page==='previous'){document.body.classList.add('quiet');$('shell').innerHTML=original5();return}if(page==='home'){document.body.classList.add('quiet');return simple()}let links=navs.map(([k,label,ic])=>btn(I(ic)+label,k,page===k?'active':'')).join('')
$('shell').innerHTML='<header><nav><button class="logo" data-click="go(\'home\')"><svg viewBox="0 0 32 32" fill="currentColor"><path d="M1 29V20L6 17V29ZM9 29V14L14 11V29ZM17 29V9L22 6V29ZM25 29V4L30 1V29Z"/></svg><b>TTT</b><span>THE<br>TRADING TEAM</span></button><div class="seg">'+links+'</div><div class="inline"><button class="ico" title="כל העמודים" data-click="parent.menu()">'+I('menu')+'</button><button class="ico" title="תזכורות" data-click="go(\'alerts\')">'+I('bell')+'</button><button class="ico" id="theme3" title="החלפת מצב" data-click="toggle()">'+I(day?'moon':'sun')+'</button></div></nav></header><main><div class="bar row"><div class="inline"><select aria-label="מסלול" data-change="s.track=this.selectedIndex;s.edit=null;s.form={};s.lesson=0;s.feedback=null;refresh()">'+tracks.map((x,i)=>'<option '+(i===t?'selected':'')+'>'+x+'</option>').join('')+'</select><select aria-label="רמת פירוט" data-change="s.level=this.selectedIndex;draw()">'+levels.map((x,i)=>'<option '+(i===s.level?'selected':'')+'>'+x+'</option>').join('')+'</select>'+btn('התיק שלי','/#portfolio-detail','link')+'</div><small><i class="dot"></i> TTT 3.0　·　נתוני חשבון　·　תרגול זמני</small></div>'+({home,full:home,journey,learn:learning,coach,memory,stats,tools:guide,alerts,alerts3:alerts}[page]||home)()+'<div class="foot">'+btn('גרפים ומסחר','/dashboard','link')+act('מרכז הכלים','parent.menu()','link')+'<p>תרגול בלבד · ללא מסחר או שמירה לחשבון · התרגילים נמחקים ברענון הקובץ</p></div></main><div class="mobile">'+links+'</div>'}
const A=account.rows,pol=s.policy,first=A[0],today=account.date,cashPct=first?100*account.cash/total:null,bigPct=first?100*first.value/total:null
const has=k=>pol[k]!==undefined&&pol[k]!==''
const tests5=!first?[]:[['מזומן מתוך התיק',cashPct,'min',-1],['ההחזקה הגדולה · '+first.sym,bigPct,'max',1],['פער מיעד ההשקעה',100-cashPct,'target',0]]
const needs=tests5.filter(([a,v,k,m])=>m&&has(k)&&m*(v-Number(pol[k]))>0)
function focus5(){
if(needs.length)return ['חריגה מהכלל שלך',needs[0][0]+' עומד על '+needs[0][1].toFixed(1)+'% לעומת סף אישי של '+pol[needs[0][2]]+'%.',btn('לבדיקת הכללים ←','health','link')]
if(s.checked)return ['הבדיקה הושלמה','בדקת את חלוקת התיק במפגש הזה. אפשר לסיים כאן גם בלי לבצע עסקה.',btn('למדיניות שלי ←','policy','link')]
if(has('max')&&has('min'))return ['שני הכללים בטווח שהגדרת','בדקנו מזומן ומשקל של נייר בודד לפי הסגירה השמורה. חשיפות בתוך קרנות לא נבדקו.',btn('לפירוט הבדיקה ←','health','link')]
return ['מה כדאי לבדוק?',first.sym+' היא ההחזקה הגדולה ('+weight(first.value)+'). האם המשקל שלה מתאים לתוכנית שלך?',act('לבדיקת החלוקה ←','splitView()','link')]
}
function original5(){
let [heading,body,action]=focus5(),last=s.notes.find(n=>n.track===t)
return `<main class="compact5"><div class="bar row"><h1>שלום</h1><small><i class="dot"></i> שערי סגירה ${today}</small></div>
<section class="hero"><div class="intro"><div class="label">${s.calm?"מצב שקט · הסכומים מוסתרים בבית":"שווי התיק שלי"}</div><bdi class="value">${money(total)}</bdi><div class="cashline"><i style="width:${weight(invest)}"></i></div><div class="numbers"><div><small><i class="dot"></i>משקל בתיק · ${weight(invest)}</small><bdi>${money(invest)}</bdi></div><div><small><i class="dot"></i>מזומן · ${weight(account.cash)}</small><bdi>${money(account.cash)}</bdi></div></div><div class="inline">${btn('התיק שלי　←','invest','cta')}${btn('התוכנית שלי','policy','link')}</div></div></section>
<div class="grid"><section class="card"><div class="inline">${stamp('chart',s.checked&&!needs.length)}<h2>${heading}</h2></div><p>${body}</p>${action}</section><section class="card"><div class="inline">${stamp('pen')}<h2>${last?'לקח ששמרת לעצמך':'מה למדתי לאחרונה?'}</h2></div><p>${last?esc(last.text):'איזו החלטה קיבלת, ומה תרצה לזכור לפעם הבאה? גם המתנה היא החלטה.'}</p><div class="inline" style="margin-top:auto">${act('תיעוד קצר ←','noteBox()','link')}${btn(last?'למקור ביומן':'תיעוד המתנה','decision','link')}</div></section></div>
${s.calm?'<div class="stripe">אפשר לסיים את הבדיקה גם בלי לבצע פעולה. כל הכלים זמינים בתפריט.</div>':'<button class="j5" data-click="go(\'mentor\')"><span class="orb">'+I('star')+'</span><strong>JARVIS</strong><p>מה תרצה להבין היום?</p><span class="hot">מורה · מאמן · מבקר　←</span></button>'}
<div class="foot"><div class="inline">${btn('התוכנית להיום','/plan','link')}${btn('סיכום חודשי','monthly','link')}${btn('העדפות','prefs','link')}${act('כל הכלים','parent.menu()','link')}</div><small>תיעוד זמני · ללא כתיבה לחשבון</small></div></main>`
}
function invest5(){return title('התיק שלי','סקירה לפי שערי הסגירה של '+today+' · נתוני החשבון')+wrap('<div class="row"><h2>שווי התיק</h2><bdi class="m5">'+money(total)+'</bdi></div><div class="row5"><div class="ring" style="--pct:'+weight(invest)+'"><div><bdi>'+weight(invest)+'</bdi></div></div><div class="stack"><div>מושקע　<bdi>'+money(invest)+'</bdi></div><div>מזומן　<bdi>'+money(account.cash)+'</bdi></div></div></div><div class="inline">'+btn('כל ההחזקות ←','/#portfolio-detail','cta')+act('פירוט החלוקה','splitView()')+'</div><details class="stripe" '+(s.level?'open':'')+'><summary>פירוט לפי נייר</summary>'+A.map(r=>task('chart',r.sym,weight(r.value)+' · '+money(r.value),btn('מחקר','/analyze?s='+r.sym))).join('')+'</details>','<h2>התוכנית והחשיפה שלי</h2>'+task('route','מדיניות השקעה',esc(pol.goal||'הגדרת מטרה וכללים אישיים'),btn('עריכה','policy'))+task('chart','בדיקת התיק',focus5()[0],btn('בדיקה','health'))+task('bag','תוכנית לטווח ארוך','הקצאה ומעקב',btn('פתיחה','/long-term'))+task('chart','ביצועים','היסטוריה ומדדי התיק',btn('פתיחה','/analytics'))+task('book','תנועות כספים','הפקדות ומשיכות מהעותק',btn('פירוט','cash'))+btn('ניהול סיכונים','/risk'))}
function cash5(){let flows=account.flows;return title('תנועות כספים','תנועות מתועדות בצילום החשבון · ללא שינוי היתרה')+wrap('<h2>תנועות מתועדות</h2>'+flows.map((f,i)=>task('bag',Number(f.amount)<0?'משיכה':'הפקדה',esc((f.flow_date||f.date||f.created_at||'').slice(0,10)),'<bdi>'+money(+f.amount)+'</bdi>')).join('')+btn('לניהול התיק המקורי','/#portfolio-detail'),'<h2>הון שהופקד נטו</h2><bdi class="m5">'+money(account.capital)+'</bdi><p>הון התחלתי בתוספת תנועות כספיות. הפקדה משנה את השווי בלי ליצור רווח השקעה.</p>'+btn('לניתוח ביצועים','/analytics'))}
const fields=[['goal','מטרת ההשקעה'],['horizon','מתי אצטרך את הכסף?'],['risk','אילו תנודות אוכל לשאת?'],['bench','מדד ייחוס לבחירה'],['min','מזומן מינימלי (%)'],['max','משקל מרבי לנייר (%)'],['target','יעד מושקע (%)'],['date','מועד הסקירה הבאה'],['condition','מתי אבחן את ההחלטה מחדש?']]
function policy5(){return title('מדיניות ההשקעה שלי','הכללים הם לבחירתך. שדה ריק יישאר ללא בדיקה. הערכים לא יישמרו בחשבון.')+wrap('<form class="stack" data-submit="event.preventDefault();savePol(this)"><div class="form5">'+fields.map(([k,x],i)=>'<label>'+x+'<input name="'+k+'" value="'+esc((s.policyDraft||pol)[k])+'" data-input="s.policyDraft=Object.fromEntries(new FormData(this.form))" '+(i>=4&&i<=6?'type="number" min="0" max="100" step="any"':i===7?'type="date"':'maxlength="170"')+'></label>').join('')+'</div><div id="err" class="bad" role="alert"></div><button class="cta">בדיקת התיק לפי הכללים ←</button></form>',!first?'<h2>מדיניות ללא השוואה</h2><p>אפשר למלא כללים במפגש. השוואה תתאפשר כשיהיו נתוני סגירה לשתי החזקות.</p>'+btn('התוכנית המקורית','/long-term'):'<h2>החלוקה הנוכחית</h2>'+stat('שיעור השקעה באחוזים',+(100-cashPct).toFixed(1),100)+'<p>המזומן הוא '+weight(account.cash)+' מהתיק. משקל הנייר הגדול ביותר הוא '+weight(first.value)+'.</p><p>הבדיקה משתמשת בשערים שמורים. חפיפות בתוך קרנות ועסקאות חדשות אינן כלולות.</p>'+scenario()+btn('התוכנית המקורית','/long-term'))}
function savePol(form){let o=Object.fromEntries(new FormData(form));if(o.min&&o.target&&+o.min + +o.target>100){$('err').textContent='יעד ההשקעה ומינימום המזומן עולים יחד על 100%.';return}s.policy=o;s.policyDraft=null;s.checked=false;go('health')}
function health5(){return title('בדיקת התיק','השוואה לכללים שהזנת במפגש · '+today)+wrap('<h2>חלוקה וחריגות</h2>'+tests5.map(x=>{let [label,v,k,m]=x,ok=has(k)&&!needs.includes(x);return task('chart',label,!has(k)?'לא הוגדר כלל':!m?'יעד אישי '+pol[k]+'%':(ok?'בטווח':'מחוץ לטווח')+' · סף '+pol[k]+'%','<bdi class="'+(ok&&m?'good':'hot')+'">'+(!m&&has(k)?(v-Number(pol[k])).toFixed(1)+' pp':!m?'—':v.toFixed(1)+'%')+'</bdi>')}).join('')+'<small>פער מהיעד מוצג בנקודות אחוז (pp).</small>'+task('route','מועד הסקירה',esc(pol.date||'טרם נקבע'),'')+btn('עריכת הכללים','policy','cta'),'<h2>גבולות הבדיקה</h2><p>אחזקות בתוך קרנות אינן זמינות בצילום. לכן אי אפשר לקבוע את החפיפה או את הריכוזיות בחברות הבסיס.</p>'+act('שיעור קצר על פיזור',"s.track=0;pick(1)") +scenario()+btn('לניהול סיכונים','/risk'))}
function lab5(){let r=s.research
return title('מחקר','מפרידים בין מה שנמדד, מה שמשערים ומה שעדיין חסר.')+wrap('<h2>השוואת ניירות בתיק</h2><div class="form5">'+[0,1].map((n)=>'<label>נייר '+(n+1)+'<select style="display:block;width:100%;margin-top:7px" data-change="s.research['+n+']=this.selectedIndex;draw()">'+A.map((a,j)=>'<option '+(j===(r[n]??n)?'selected':'')+'>'+a.sym+'</option>').join('')+'</select></label>').join('')+'</div>'+[0,1].map(n=>{let a=A[r[n]??n];return '<div class="stripe"><div class="row"><h3>'+a.sym+'</h3><bdi>'+money(a.price)+'</bdi></div><p>משקל בתיק '+weight(a.value)+' · כמות '+a.qty.toFixed(3)+'</p>'+btn('לניתוח המלא ←','/analyze?s='+a.sym,'link')+'</div>'}).join('')+'<small>מקור הנתונים · מחירי סגירה מתיק TTT ב־' + (window.frameElement?.taskAccount??parent.pulseAccount).date + '. מחירי העבר אינם תחזית.</small><div class="inline">'+btn('מחקר חברה','/research')+btn('רשימת מעקב','/watch')+btn('סורק','/scanner')+btn('הזדמנויות','/opportunities')+'</div>','<h2>בדיקת השערה</h2>'+['מה הטענה שלי?','מקור ותאריך','מה עלול להפריך אותה?'].map((x,i)=>'<label>'+x+'<textarea data-input="s.research.f'+i+'=this.value">'+esc(r['f'+i])+'</textarea></label>').join('')+act('העברה ליומן לבדיקה','transfer()','cta')+btn('בדיקה עם JARVIS','mentor'))}
function transfer(){let r=s.research;s.edit=null;s.form={0:A[r[0]??0].sym+' / '+A[r[1]??1].sym+' · '+(r.f0||''),1:r.f1||'',2:r.f2||''};go('coach')}
function decision5(){return title('החלטה או המתנה','לפני שממשיכים אפשר לעצור ולתעד גם בחירה להמתין.')+wrap('<h2>מה בחרת לעשות?</h2><div class="seg">'+['להמתין','לבחון פעולה','להיצמד לתוכנית'].map((x,i)=>act(x,'s.choice='+i+';draw()',(s.choice||0)===i?'active':'')).join('')+'</div>'+['למה בחרתי כך?','מה השתנה מאז הבדיקה הקודמת?','מה יגרום לי לשקול מחדש?'].map((x,i)=>'<label>'+x+'<textarea data-input="s.d'+i+'=this.value">'+esc(s['d'+i])+'</textarea></label>').join('')+act('המשך לתיעוד המודרך','passDecision()','cta'),'<h2>בדיקה עצמית</h2><p>האם זה היה חלק מהתוכנית? האם יש תחושת לחץ לפעול?</p>'+['חוסר ודאות','לחץ','רוגע','העדפה לא לתעד רגש'].map(x=>act(x,"s.feel='"+x+"';draw()",s.feel===x?'answer chosen':'answer')).join('')+btn('לעיון בתוכנית','policy'))}
function passDecision(){s.edit=null;s.form={0:['להמתין','לבחון פעולה','להיצמד לתוכנית'][s.choice||0]+' · '+(s.d0||'')+(s.d1?' · '+s.d1:''),2:s.d2||'',3:s.feel||''};go('coach')}
function mentor5(){let e=s.entries[0],m=s.persona;return title('JARVIS','משוב מקומי לפי כללים קבועים · ללא מודל חיצוני')+wrap(coachHead()+'<div class="seg">'+['מורה','מאמן','מבקר'].map((x,i)=>act(x,'s.persona='+i+';draw()',m===i?'active':'')).join('')+'</div>'+[!first?'<h2>משקל בתיק</h2><p>מחלקים את שווי הנייר בשווי התיק כולל מזומן. אין נתוני סגירה להשוואה כרגע.</p>'+btn('ללמידה','learn'):'<h2>משקל בתיק</h2><p>מחלקים את שווי הנייר בשווי התיק כולל מזומן. '+first.sym+' בשווי '+money(first.value)+' מתוך '+money(total)+' מהווה '+weight(first.value)+' מהתיק.</p>'+btn('לבדיקה','health'),'<h2>מה ישנה את דעתך?</h2><p>נסח הנחה, חפש מידע שסותר אותה ותעד מתי תחזור לבדוק אותה.</p>'+btn('בדיקת החלטה','decision','cta'),'<h2>בדיקת התיעוד האחרון</h2><p>'+(e?'החלטה '+e.id+' · '+esc(e[0])+'</p><p>'+feedback(e):'אין תיעוד זמני לביקורת.')+'</p>'+btn('לעיון במקור','memory')][m],'<h2>על מה התשובה מבוססת?</h2><p>'+[!first?'הסבר כללי בלבד.':'שווי לפי סגירת ' + (window.frameElement?.taskAccount??parent.pulseAccount).date + '. אין פירוט של הנכסים בתוך קרנות.','שאלות תרגול קבועות. אין הערכה של מצבך הרגשי.','נבדק אם השדות מולאו. אין אימות של תוכן הטענה.'][m]+'</p>'+btn('מקורות וזיכרון','vault')+btn('סוכני המחקר הקיימים','/agents')+btn('תיעוד מודרך','coach'))}
function vault5(){let n=s.entries.length,c=s.entries.filter(x=>!x[1]?.trim());return title('מקורות וזיכרון','תיק שמור ותרגילים זמניים מוצגים בנפרד.')+wrap(task('bag','חשבון',today?'נתונים עד '+today:'נתוני סגירה אינם זמינים',btn('לתיק','invest'))+task('route','מטרה',esc(pol.goal||'טרם הוגדרה'),btn('עריכה','policy'))+task('pen','לקחים לתזכורת',s.notes.length+' במפגש',btn('ניהול','memory'))+act('איפוס המפגש הזמני','parent.resetSession()'),'<h2>בדיקת תיעודים</h2><p>'+(n?c.length+' מתוך '+n+' החלטות במפגש ללא מקור רשום.':'אין החלטות במפגש הזה.')+'</p><p>היעדר רישום אינו מוכיח שלא בוצעה בדיקה.</p>'+c.map(x=>task('pen','החלטה '+x.id,esc(x[0]),act('תיקון','edit('+x.id+')'))).join('')+btn('ליומן','memory'))}
function growth5(){return title('ההתפתחות שלי','מה תרגלתי ומה עדיין דורש בדיקה?')+wrap('<h2>מפת מיומנויות · '+tracks[t]+'</h2>'+lessons.map((x,i)=>task('book',x[0],done.includes(i)?'ענית נכון על שאלה אחת':'טרם הושלם תרגיל',act('תרגול','pick('+i+')'),done.includes(i))).join('')+btn('בחירת מסלול ורמת פירוט','journey'),'<h2>מה אפשר להסיק?</h2><p>תשובה נכונה אחת אינה מספיקה כדי להעריך שליטה במיומנות.</p>'+['היכרות · זיהוי המושג','הבנה · הסבר במילים שלך','יישום · פתרון תרחיש','עצמאות · מקרה חדש בלי עזרה'].map((a,i)=>'<div class="stripe">'+a+'<small>'+['תרגילים שהושלמו במפגש · '+done.length+' מתוך 5','אפשר לתעד הסבר ביומן','אפשר לתרגל בעזרת התרחיש','עדיין לא נבדק במפגש'][i]+'</small></div>').join('')+btn('למדדי התיעוד','stats','cta')+btn('לסיכום החודשי','monthly'))}
function monthly5(){return title('סיכום חודשי · נתוני סגירה','צילום חלקי עד ' + (window.frameElement?.taskAccount??parent.pulseAccount).date + ' · תרגול במפגש בנפרד.')+wrap('<h2>מה קרה לכסף שלי?</h2><bdi class="m5">'+money(total)+'</bdi><p>זהו שווי התיק בסוף התקופה הזמינה. חסרה כאן סדרת שווי להשוואה חודשית מתואמת לתזרימים.</p>'+btn('לנתוני הביצועים','/analytics')+'<h2>מה השתנה בחשיבה שלי?</h2><p>'+(s.entries.length?'במפגש תיעדת '+s.entries.length+' החלטות. '+feedback(s.entries[0]):'אין מספיק תיעודים להשוואה.')+'</p>'+btn('לעיון ביומן','memory'),'<h2>מה אנסה בחודש הבא?</h2><label>שינוי שאפשר לבדוק<textarea data-input="s.month=this.value">'+esc(s.month)+'</textarea></label>'+act('הצגת היעד לסקירה','s.monthSaved=s.month;draw()','cta')+'<p id="goalFeedback" role="status">'+(s.monthSaved?'יעד לסקירה · '+esc(s.monthSaved):'')+'</p>'+'<p>היעד זמין עד לרענון הקובץ.</p>'+btn('למדיניות ההשקעה','policy'))}
function trading5(){return title('Trading Pro','סביבת תרגול למסחר · ללא שליחת פקודות.')+wrap('<h2>סביבת עבודה</h2>'+task('chart','גרף וסימולציה','תרחיש כניסה, סטופ ויעד',act('פתיחה',"parent.startPro=true;go('/dashboard')"))+task('route','תוכנית המסחר','התוכנית הקיימת',btn('פתיחה','/plan'))+task('bag','פוזיציות','עסקאות פתוחות',btn('צפייה','/#open-positions'))+task('tools','סורק','תוצאות לפי אסטרטגיה',btn('לסורק','/scanner'))+task('chart','בדיקה קדימה','מעקב אחר אסטרטגיות',btn('פתיחה','/forward-test')),'<h2>לפני מסחר</h2>'+btn('בדיקת החלטה או המתנה','decision','cta')+btn('מגבלות סיכון','/risk')+btn('יומן המסחר','/journal')+btn('מסך היום','/today')+btn('מסך פתיחה','prefs'))}
function prefs5(){return title('העדפות תצוגה','מסך הפתיחה וערכת הצבעים נשמרים במחשב. התרגילים זמניים.')+wrap('<h2>מסך פתיחה</h2>'+[['home','בית'],['trading','Trading Pro']].map(([k,x])=>act(x,"localStorage.setItem('ttt5-start','"+k+"');draw()",(parent.localStorage.getItem('ttt5-start')||'home')===k?'cta':'')).join('')+btn('הגדרות המערכת','/settings'),'<h2>העדפות</h2>'+act(s.calm?'יציאה ממצב שקט':'הפעלת מצב שקט','parent.calmToggle()')+btn('תזכורות למידה','alerts3')+btn('התראות','/alerts')+btn('רמת הפירוט ומסלול','journey')+btn('מקורות וזיכרון','vault'))}
function draw(){
let day=parent.isLight();document.body.classList.toggle('day',day);document.body.style.setProperty('--art','url('+parent.art3[+day]+')')
if(page==='classicOne'){document.body.classList.add('quiet');$('shell').innerHTML=prevOne();return}if(page==='previous'){document.body.classList.add('quiet');$('shell').innerHTML=original5();return}if(page==='home'){document.body.classList.add('quiet');document.body.classList.toggle('calm5',s.calm);$('shell').innerHTML=start5();return}
if(page==='simple'){document.body.classList.add('quiet','legacy');simple();return}
const views={invest:invest5,policy:policy5,cash:cash5,health:health5,lab:lab5,mentor:mentor5,decision:decision5,vault:vault5,growth:growth5,monthly:monthly5,trading:trading5,prefs:prefs5}
if(!views[page]){legacyDraw();if(page==='memory')$('shell').querySelector('main')?.insertAdjacentHTML('afterbegin',archiveCard());return}
$('shell').innerHTML='<main class="fiveWrap">'+views[page]()+(page==='invest'?overlapCard():['mentor','growth','monthly'].includes(page)?progressCard():'')+'<div class="foot"><p>תרגילים נשמרים במפגש בלבד</p>'+btn('בית','home','link')+act('מרכז הכלים','parent.menu()','link')+'</div></main>'
}
function stage1(i){if(i===0&&parent.returnHome4)return parent.returnHome4();s.step1=i;draw();scrollTo(0,0)}
function begin1(){s.step1=0;s.result1='';draw()}
function save1(outcome){
s.result1=outcome;s.step1=2
let note=(s.note1||'').trim()
if(note){let id=s.no=(s.no||0)+1;s.entries.unshift({id,track:t,0:outcome,4:note,keep:true});s.notes.unshift({id,track:t,text:note});s.note1=''}
draw();scrollTo(0,0)
}
function chart1(){
let j=s.symbol1||0,r=A[j],hist=r.history.slice(-22),vals=hist.map(h=>+h[1]),low=Math.min(...vals),diff=Math.max(...vals)-low||1,pts=vals.map((v,i)=>[5+590*i/(vals.length-1),98-90*(v-low)/diff]),line='M'+pts.join(' L'),delta=100*(r.price/vals[0]-1),c=delta>=0?'var(--up)':'var(--down)'
return `<div class="row"><div class="sec1"><h2>${r.sym}</h2><bdi id="q1" class="graphValue">${money(r.price)}</bdi></div><small id="date1">${today}</small></div>
<svg class="graph1" dir="ltr" viewBox="0 0 600 108" preserveAspectRatio="none" role="img" aria-label="מחירי הסגירה של ${r.sym} ב־22 ימי המסחר האחרונים בקובץ" data-pointermove="read1(event)" data-pointerleave="read1(event,true)"><defs><linearGradient id="shade1" x2="0" y2="1"><stop stop-color="${c}" stop-opacity=".32"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs><path d="M5 20H595 M5 55H595 M5 90H595" stroke="currentColor" opacity=".14" stroke-dasharray="4 6"/><path d="${line}V108H5Z" fill="url(#shade1)"/><path d="${line}" stroke="${c}" stroke-width="2.6" fill="none" pathLength="1" class="gline" stroke-linejoin="round"/><circle id="pt1" cx="595" cy="${pts.at(-1)[1]}" r="4.5" fill="${c}"/></svg>
<div class="row"><small>מחיר סגירה · 22 ימי מסחר</small><bdi style="color:${c}">${delta>=0?'+':''}${delta.toFixed(2)}%</bdi></div><div class="scroll1">${A.map((x,i)=>act(x.sym,'change1('+i+')',i===j?'sel':'')).join('')}</div>`
}
function change1(j){s.symbol1=j;$('chart1').innerHTML=chart1();document.querySelectorAll('.tape button').forEach((el,i)=>el.setAttribute('aria-pressed',String(i===j)));if(document.querySelector('.tape'))return $('chart1').scrollIntoView({block:'nearest'});$('chart1').querySelector('.sel').scrollIntoView({block:'nearest',inline:'nearest'})}
function read1(e,end=false){
let rect=e.currentTarget.getBoundingClientRect(),h=A[s.symbol1||0].history.slice(-22),i=end?21:Math.max(0,Math.min(21,Math.round(((e.clientX-rect.left)/rect.width*600-5)/590*21))),v=h.map(x=>+x[1]),low=Math.min(...v),diff=Math.max(...v)-low||1
$('q1').textContent=money(v[i]);$('date1').textContent=h[i][0].split('-').reverse().join('.');$('pt1').setAttribute('cx',5+590*i/21);$('pt1').setAttribute('cy',98-90*(v[i]-low)/diff)}
function prevOne(){
if(s.calm)return original5()
let two=A.slice(0,2),both=two[0].value+two[1].value,step=s.step1||0,latest=s.notes.find(x=>x.track===t)
let top=`<div class="row meta"><span>סגירת ${today}</span>${btn('כלי המחקר שלי ←','lab','plain')}</div>`
let hero=`<section class="hero"><div class="intro"><div class="eyebrow"><span class="orb">${I('star')}</span>JARVIS　·　${step===2?'סיימנו להיום':'בדיקה קצרה בתיק שלך'}</div>
<h1>${step===2?'סיימת את הבדיקה':needs.length?'כלל שהגדרת דורש בדיקה':'איפה הכסף שלך?'}</h1>
<p>${step===2?esc(s.result1)+' אפשר לעצור כאן.':needs.length?focus5()[1]:`שתי ההחזקות הגדולות שלך הן ${two[0].sym} ו־${two[1].sym}. בוא נראה כמה מהתיק הן תופסות יחד.`}</p>
${step===2?act('חזרה לבדיקה','begin1()','plain'):needs.length?btn('בדיקת הכלל שלי　←','health','cta'):act('בוא נבדוק יחד　←','stage1(1)','cta')}
${step===2?'<small>לא בוצעה עסקה · התרגול זמני</small>':''}</div></section>`
let review=`<section class="section1 card"><div class="row"><h2>שתי ההחזקות הגדולות שלך</h2>${act('חזרה לבית','stage1(0)','plain')}</div><div class="money">${weight(both)}</div><p>מתוך התיק כולו, כולל המזומן. בשתי הקרנות יחד יש לך <bdi>${money(both)}</bdi>.</p><div class="rail1"><i style="width:${weight(first.value)}"></i><i style="width:${weight(two[1].value)}"></i><i style="flex:1"></i></div><div class="opt">${two.map(x=>'<b>'+x.sym+'　<bdi>'+weight(x.value)+'</bdi></b>').join('')}<small>יתר התיק ${weight(total-both)}</small></div><div class="stripe"><b>מה אי אפשר לדעת מהגרף?</b><p>שתי קרנות יכולות להחזיק באותן חברות. בקובץ אין פירוט של הרכב הקרנות, ולכן אי אפשר לקבוע מה החפיפה ביניהן.</p></div><label>מה תרצה לזכור לפעם הבאה? <small>לבחירתך · הלקח יופיע ביומן עד לרענון</small><textarea maxlength="280" data-input="s.note1=this.value" placeholder="למשל, לבדוק אילו חברות משותפות לשתי הקרנות">${esc(s.note1)}</textarea></label><div class="opt">${act('סיום הבדיקה ✓',"save1('בדקת את המשקל המשותף של שתי הקרנות.')",'cta')}${btn('למדיניות שלי','policy','link')}</div></section>`
return '<main class="one">'+top+(step===1?review:hero)+`<div class="summary"><section class="card"><div class="row"><h2>התיק שלי</h2>${btn('לכל ההחזקות ←','/#portfolio-detail','plain')}</div><bdi class="money">${money(total)}</bdi><div class="cashline"><i style="width:${weight(invest)}"></i></div><div class="numbers"><div><small><i class="dot"></i>משקל בתיק · ${weight(invest)}</small><bdi>${money(invest)}</bdi></div><div><small><i class="dot"></i>מזומן · ${weight(account.cash)}</small><bdi>${money(account.cash)}</bdi></div></div></section><section class="card" id="chart1">${chart1()}</section></div>
${latest?'<div class="stripe" style="overflow-wrap:anywhere"><b>לקח ששמרת</b><p>'+esc(latest.text)+'</p>'+btn('לעריכה ביומן','memory','link')+'</div>':''}
<div class="foot"><small class="fine">תרגול לפי נתונים שמורים · ללא מסחר או שמירה בחשבון</small><div class="inline">${btn('העדפות','prefs','link')}${act('מרכז הכלים','parent.menu()','link')}</div></div></main>`
}

function halo5(){
let dots=Array.from({length:63},(_,i)=>'<circle cx="'+(i*241%800)+'" cy="'+(i*i*29%440)+'" r="'+(.5+(i%4)*.39)+'" opacity="'+(.15+(i%7)*.1)+'"/>').join('')
return `<div class="stageArt" aria-hidden="true"><div class="bull"></div><div class="dust"></div>
<svg viewBox="0 0 800 460" preserveAspectRatio="none" class="halo" fill="none"><g stroke="currentColor" transform="rotate(-13 400 230)"><ellipse cx="400" cy="230" rx="385" ry="182" stroke-dasharray="1 9" opacity=".74" stroke-width="3"/><ellipse cx="400" cy="230" rx="373" ry="175" opacity=".36"/><ellipse class="orbit" cx="400" cy="230" rx="373" ry="175" pathLength="608" stroke-width="2.4"/><circle cx="773" cy="230" r="5" fill="currentColor"/><circle cx="773" cy="230" r="13"/><circle cx="27" cy="230" r="4" fill="currentColor"/></g><g fill="currentColor" class="blip">${dots}</g></svg></div>`
}
function dial5(value){
let z=value/total*100;return `<div class="gyro" dir="ltr"><svg viewBox="0 0 132 132" fill="none" aria-hidden="true"><circle cx="66" cy="66" r="62" stroke="var(--purple)" opacity=".68" stroke-dasharray="1 4" stroke-width="4"/><g transform="rotate(-90 66 66)" stroke-width="10"><circle cx="66" cy="66" r="51" stroke="#a678ee" pathLength="100" stroke-dasharray="98 2"/><circle class="slice" cx="66" cy="66" r="51" stroke="var(--beam)" pathLength="100" stroke-dasharray="${z} 100"/><circle cx="66" cy="66" r="51" stroke="var(--panel)" pathLength="100" stroke-dasharray="1 99" stroke-dashoffset="${-z}"/></g><circle cx="66" cy="66" r="39" stroke="var(--cut)"/></svg><bdi>${weight(value)}</bdi></div>`
}
function overlapCard(){
 const rows=account.covered
 return '<section class="fxOverlap"><div class="row"><h2>חשיפה ישירה ודרך QQQ</h2><small>כיסוי חלקי</small></div>'+
 (rows.length?rows.map(x=>'<div class="fxExposure"><b>'+esc(x.sym)+'</b><div><div class="fxLine"><i style="width:'+100*x.direct/x.combined+'%"></i></div><small>ישיר '+money(x.direct)+'　·　דרך הקרן '+money(x.indirect)+'</small></div><bdi>'+money(x.combined)+'</bdi></div>').join(''):'<p>אין פירוט חפיפה זמין.</p>')+
 '<small>הרכב QQQ · '+esc(account.asOf||'לא זמין')+'　|　מחירים · '+today+'<br>אומדן בלבד. קרנות אחרות אינן כלולות. אין להוסיף את החשיפה לשווי התיק.</small></section>'
}
function progressCard(){
 const m=account.metrics
 return '<section class="fxOverlap"><div class="row"><h2>JARVIS · סקירה שבועית</h2><small>לפי כללים · כל התקופות</small></div><p>'+(!m.ready?'היומן אינו זמין כרגע':m.deviations?'סימנת חריגה ב־'+m.deviations+' עסקאות. השבוע בדקו מה השתנה בין הכניסה ליציאה.':m.pending?'השבוע בחרו עסקה סגורה אחת ותעדו מה הייתם בודקים שוב.':'אין עסקאות שממתינות לסקירה.')+'</p><div class="row"><span>'+m.planned+' עם תוכנית מוקדמת</span><span>'+(m.closed-m.pending)+' מתוך '+m.closed+' נסקרו</span>'+btn('פתיחת היומן','/journal','cta')+'</div></section>'
}
function archiveCard(){
 return '<section class="fxOverlap"><h2>תרגולים שמורים</h2><p>שמירה מפורשת בלבד. התרגולים אינם נספרים כעסקאות.</p>'+
 (s.entries[0]&&!s.entries[0].kept?'<button class="cta" id="keepPractice">שמירת התרגול האחרון ביומן</button>':'')+
 account.archive.map(e=>'<p>'+esc(e.text)+' · '+esc(e.lesson)+'</p>').join('')+btn('ליומן הקבוע','/journal','link')+'</section>'
}
document.addEventListener('click',async e=>{
 if(e.target.id!=='keepPractice')return
 const x=s.entries[0],b=e.target;b.disabled=true
 try{await account.savePractice(String(x[0]||''),String(x[4]||''));x.kept=true;if(document.getElementById('keepPractice'))document.getElementById('keepPractice').textContent='נשמר ביומן'}
 catch{b.textContent='לא נשמר · נסו שוב';b.disabled=false}
})
function start5(){
if(!parent.returnHome4&&s.calm)return original5()
document.body.classList.add('pulse')
let both=A[0].value+A[1].value,step=s.step1||0,last=s.notes.find(n=>n.track===t)
let head=step===2?'הבדיקה הושלמה<span>אפשר לעצור כאן.</span>':needs.length?'כלל שהגדרת<span>דורש בדיקה</span>':'כמה מהתיק שלך<span>ב־<bdi>' + A[0].sym + '</bdi> וב־<bdi>' + A[1].sym + '</bdi>?</span>'
let lead=step===2?'יחד הן מהוות '+weight(both)+' מהתיק בצילום הסגירה. לא בוצעה עסקה.':needs.length?focus5()[1]:'אלה שתי ההחזקות הגדולות שלך. בלחיצה אחת תראה כמה הן שוות יחד ומה חלקן בתיק.'
let button=step===2?act('צפייה חוזרת בחלוקה','stage1(1)','plain'):needs.length?btn('לבדיקת הכלל ←','health','launch'):act(I('chart')+'הצג לי את החלוקה <span>←</span>','stage1(1)','launch')
let m=account.metrics
if(!step&&!needs.length){
 head=m.locked?(m.reason==='weekly'?'מגבלת ההפסד<span>השבועית נחצתה</span>':'בדיקת מסגרת<span>הסיכון שלך</span>'):m.pending&&m.ready?'מה אפשר ללמוד<span>מעסקה אחת?</span>':'מה מצב התיק<span>שלך היום?</span>'
 lead=m.locked?(m.reason==='weekly'?'הפסד מסחר ממומש של '+money(m.weekLoss)+' מול מגבלה שבועית של '+money(m.weekLimit)+'. בדקו אילו עסקאות השפיעו על התוצאה.':'אחת המגבלות פעילה. בדקו מה השתנה לפני תכנון נוסף.'):m.pending&&m.ready?(m.missing?m.missing+' עסקאות ללא הערות. ':'')+'מתוך '+m.closed+' עסקאות סגורות, '+m.pending+' ממתינות לסקירה ביומן החדש.':'התחילו בבדיקת שתי ההחזקות הגדולות. אפשר גם להמתין.'
 button=m.locked?btn('בדיקת הסיכון ←','/risk','launch'):m.pending&&m.ready?btn('לסקירת עסקה ←','/journal','launch'):act('בדיקת החלוקה ←','stage1(1)','launch')
 button+='<div class="fxQuick">'+btn('התוכנית להיום','/plan','plain')+btn('התיק שלי','invest','plain')+btn('סקירת עסקה','/journal','plain')+btn('מחקר','/research','plain')+'</div>'
}
let hero=`<section class="scene combo">${halo5()}<div class="focusText"><div class="salute">${I('bag')} שווי התיק בסגירה　·　${today}</div><h1><bdi>${money(total)}</bdi></h1><div class="sums"><div>מושקע <bdi>${money(invest)}</bdi></div><div>מזומן פנוי <bdi>${money(account.cash)}</bdi></div></div><div class="signal"><div><strong>${head.replace('<span>',' ').replace('</span>','')}</strong><p>${lead}</p></div>${button.split('<div class="fxQuick">')[0]}</div></div></section>`
const tape=A.map((r,i)=>{
 const h=r.history.slice(-22).map(a=>+a[1]),pct=100*(r.price/h[0]-1),min=Math.min(...h),range=Math.max(...h)-min||1
 return `<button data-click="change1(${i})" aria-pressed="${i===(s.symbol1||0)}" style="--dir:${pct>=0?'var(--up)':'var(--down)'}"><span>${esc(r.sym)}<small>${money(r.price)}</small></span><span><svg viewBox="0 0 56 20"><polyline points="${h.map((v,j)=>j*54/(h.length-1)+','+(18-(v-min)*16/range)).join(' ')}" stroke="currentColor" fill="none" stroke-width="1.7"/></svg><bdi>${pct>=0?'+':''}${pct.toFixed(2)}%</bdi></span></button>`
}).join('')
function tiles(list,x,y,w,h){
 if(list.length===1){
 const r=list[0],pct=100*(r.price/r.history.slice(-22)[0][1]-1)
 return `<button data-click="change1(${A.indexOf(r)})" style="right:${x}%;top:${y}%;width:${w}%;height:${h}%;--tone:${pct>=0?'#24bc9a':'#e35c83'}"><b>${esc(r.sym)}</b><small>${weight(r.value)}</small></button>`
 }
 const sum=items=>items.reduce((v,r)=>v+r.value,0)
 let j=1;while(j<list.length-1&&sum(list.slice(0,j))<sum(list)*.43)j++
 const a=list.slice(0,j),b=list.slice(j),f=sum(a)/sum(list)
 return w*2>h?tiles(a,x,y,w*f,h)+tiles(b,x+w*f,y,w*(1-f),h):tiles(a,x,y,w,h*f)+tiles(b,x,y+h*f,w,h*(1-f))
}
const overview=`<div class="tape" dir="ltr">${tape}</div><div class="summary hybrid"><section class="card"><div class="row"><h2>מפת החזקות</h2>${btn('לכל ההחזקות ←','/#portfolio-detail','plain')}</div><div class="tiles">${tiles(A,0,0,100,100)}</div><div class="row"><small>משקל בתיק · צבע לפי שינוי ב־22 ימי מסחר</small>${act('חלוקה ←','stage1(1)','link')}</div></section><section class="card" id="chart1">${chart1()}</section></div>`
let detail=`<section class="reveal"><div class="rInfo">${act('→ חזרה לבית','stage1(0)','plain')}<h2>החלק של ${A[0].sym} ו־${A[1].sym} בתיק</h2><div class="valueRow">${dial5(both)}<div><bdi class="money">${money(both)}</bdi><small>מתוך שווי התיק כולל מזומן</small></div></div><div class="stripInfo">${A.slice(0,2).map(r=>'<span>'+r.sym+'　<bdi>'+weight(r.value)+'</bdi></span>').join('')}<span>יתר התיק　${weight(total-both)}</span></div></div><div class="rInfo"><h2>מה אפשר ללמוד מזה?</h2><p>המשקל המשותף מראה כמה מהתיק מושפע משני הניירות. אם מדובר בקרנות, כדאי לבדוק גם אילו חברות הן מחזיקות במשותף.</p><label>לקח ליומן <small>· לא חובה · נשמר עד לרענון</small><textarea rows="2" data-input="s.note1=this.value" maxlength="280" placeholder="מה תרצה לזכור לבדיקה הבאה?">${esc(s.note1)}</textarea></label>${act('סיום הבדיקה ✓',"save1('הבדיקה הושלמה')",'launch')}</div></section>`
if(parent.returnHome4)return `<main class="one galaxy">${step===2?'<section class="card"><h2>הבדיקה הושלמה</h2>'+act('חזרה לבית','stage1(0)','plain')+act('בדיקה חוזרת','stage1(1)','launch')+'</section>':detail}</main>`
return `<main class="one galaxy">${step===1?detail:hero}<div class="deck">${overview}<div class="fxBand"><div><small>רווח ממוצע</small><bdi>${m.gain==null?'—':money(m.gain)}</bdi></div><div><small>הפסד ממוצע</small><bdi>${m.loss==null?'—':money(m.loss)}</bdi></div><div><small>${m.locked?'מצב המסגרת':'יתרת מגבלה יומית'}</small><bdi>${m.locked?'מוגבלת':money(m.remaining)}</bdi></div>${btn('לניתוח הביצועים ←','/analytics','link')}</div>${last?'<div class="stripe"><b>לקח ששמרת</b><p>'+esc(last.text)+'</p>'+btn('לעריכה ביומן','memory','link')+'</div>':''}<div class="bottomNote"><small>נתוני סגירה שמורים · ללא מסחר בפועל</small><div class="inline">${btn('גרפים ומסחר','/dashboard','link')+btn('מדיניות השקעה','policy','link')}${act('מרכז הכלים','parent.menu()','link')}</div></div></div></main>`
}

draw()
function evalNextUX(){return next}
parent.guideUX(page)

// Delegate only explicit actions. No inline script or evaluation of DOM strings.
document.addEventListener('click',e=>{
 const c=e.target.closest('[data-click]')?.dataset.click
 if(!c)return
 let m
 if((m=c.match(/^go\('([^']+)'\)$/)))return go(m[1])
 if((m=c.match(/^(pick|stage1|edit|forget|remove|change1|answer)\((\d+)\)$/)))return ({pick,stage1,edit,forget,remove,change1,answer})[m[1]](+m[2])
 if((m=c.match(/^save1\('([^']+)'\)$/)))return save1(m[1])
 if((m=c.match(/^s\.(tool|choice|persona)=(\d+)/))){s[m[1]]=+m[2];draw();if(m[1]==='tool')$('detail')?.scrollIntoView({block:'nearest'});return}
 if((m=c.match(/^s.feel='([^']+)'/))){s.feel=m[1];return draw()}
 if((m=c.match(/^localStorage.setItem\('ttt5-start','(home|trading)'/))){parent.localStorage.setItem('ttt5-start',m[1]);return draw()}
 if((m=c.match(/^s.track=(\d)/))){s.track=+m[1];if(c.includes('pick'))return pick(1);return switchTrack()}
 if(c.startsWith('parent.startPro')){parent.startPro=true;return go('/dashboard')}
 if(c.includes('.close()')){$('pop').close();if(c.includes('s.checked')){s.checked=true;draw()}return}
 if(c.startsWith('s.monthSaved')){const field=document.querySelector('textarea[data-input^="s.month"]')
 const value=field?.value.trim()
 if(!value){field?.focus();$('goalFeedback').textContent='יש להזין יעד לפני הסקירה';return}
 s.monthSaved=value;draw();$('goalFeedback').scrollIntoView({block:'nearest'});return}
 const handlers={'parent.menu()':parent.menu,'parent.resetSession()':parent.resetSession,'parent.calmToggle()':parent.calmToggle}
 if(handlers[c])return handlers[c]()
 if(/^(toggle|splitView|save|passDecision|transfer|example|begin1|quickSave|noteBox|review)\(\)$/.test(c))return window[c.slice(0,-2)]()
})
function switchTrack(){s.edit=null;s.form={};s.lesson=0;s.feedback=null;refresh()}
document.addEventListener('input',({target:x})=>{
 const c=x.dataset.input||''
 let m
 if((m=c.match(/^s\.(d\d+|month|note1|reviewText\d+)/)))s[m[1]]=x.value
 else if((m=c.match(/^s.form\[(\d+)\]/)))s.form[m[1]]=x.value
 else if((m=c.match(/^s.research\.(f\d+)/)))s.research[m[1]]=x.value
 else if(c.startsWith('s.policyDraft'))s.policyDraft=Object.fromEntries(new FormData(x.form))
 else if(c.startsWith('document.get'))$('out').textContent=x.value+'% → '+money(scenarioTotal(+x.value))
})
document.addEventListener('change',({target:x})=>{
 const c=x.dataset.change||''
 if(!c)return
 if(c.startsWith('s.track')){s.track=x.selectedIndex;return switchTrack()}
 if(c.startsWith('s.form')){s.form[c.includes('keep')?'keep':'rule']=x.checked;return}
 if(c.startsWith('s.flags'))s.flags[+c.match(/\d+/)[0]]=x.checked
 if(c.startsWith('s.research'))s.research[+c.match(/\d+/)[0]]=x.selectedIndex
 if(c.startsWith('s.level'))s.level=x.selectedIndex
 draw()
})
document.addEventListener('submit',e=>{e.preventDefault();if(e.target.dataset.submit)savePol(e.target)})
document.addEventListener('pointermove',e=>{
 const el=e.target.closest('[data-pointermove]')
 if(!el)return
 if(el.matches('svg'))return read1({currentTarget:el,clientX:e.clientX})
 const b=el.querySelector('.stageArt').getBoundingClientRect()
 el.style.setProperty('--mx',(e.clientX-b.left)*100/b.width+'%')
 el.style.setProperty('--my',(e.clientY-b.top)*100/b.height+'%')
})
document.addEventListener('pointerleave',e=>{if(e.target.dataset?.pointerleave)read1({currentTarget:e.target},true)},true)
