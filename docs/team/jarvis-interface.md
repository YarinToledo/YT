# החוזה בין TTT ל־JARVIS

סוכן הממשק TTT↔JARVIS. עודכן לאחרונה: 14.12.2026.

המסמך מתאר כל נקודה שבה JARVIS (‏`~/Downloads/TradePilot/jarvis`) קורא מ־TTT או תלוי בו. בכל נקודה מפורט: מי מייצר ומי צורך, הסכמה, ההרשאות, מה קורה כשהיא חסרה, ואיך בודקים.

**על מה זה מבוסס:** קריאה של הקוד ב־`main` של הריפו וב־JARVIS המותקנת (הבנייה מ־14.12). כשכתוב "לא נבדק", אין לזה ראיה.

**כלל בסיס:** JARVIS רק קוראת מ־TTT. היא לא כותבת לטבלאות ולא שולחת לברוקר שום הוראה.

---

## 1. מפת חיבורים

| # | נקודת חיבור | מייצר (TTT) | צורך (JARVIS) | מצב |
|---|---|---|---|---|
| 1 | הגדרות Supabase (URL ו־anon key) | `apps/web/.env` בריפו המקומי | `main.js` ‏`readTTTConfig()` ‏(`/api/config`) | פעיל |
| 2 | התחברות המשתמש | Supabase Auth | `main.js` ‏`supabaseSignIn()`, ‏`fillTTTLogin()` | פעיל, **בסיכון מ־2FA** (סעיף 9) |
| 3 | `trades`, ‏`watchlist` | האתר (המשתמש) | `index.html` ‏`loadTTT()`, ‏Ask TTT ‏`journalReport()` | פעיל. Ask TTT מותקן (14.12) |
| 3א | `market_signals` ‏kind=`day_plan` | backend ‏`day-plan` | Ask TTT ‏`planReport()` | מותקן (14.12) |
| 4 | heartbeat של ה־worker ‏(`market_signals`, ‏kind=`heartbeat`) | `worker/ibkr/worker.py` ‏`heartbeat_row` דרך `ingest` | `index.html` ‏`pollWorkerBeat()`, אייקון ב־menu bar | פעיל |
| 5 | `app_alerts`: התראות השרת | backend: ‏`scan-alert`, ‏`watchdog` ובהמשך גם `day-plan` | `index.html` ‏`pollRemoteAlerts()` | PR #29 פתוח. לא הורץ ולא נפרס |
| 6 | `plan_alerts` ו־`worker_watchdog` | backend: ‏`day-plan`, ‏`watchdog` | JARVIS לא קוראת מהן היום | אופציונלי, PR פתוח |
| 7 | האתר בתוך JARVIS: מקור, נתיבים ושדות התחברות | site | `main.js` ‏`ensureTTT()`, ‏`ttt:nav` | פעיל |
| 8 | נתיב `/mini` לחלון צף | site (PR #36) | `main.js` ‏`openMini()` | PR #36 מוזג ונפרס. ‏JARVIS מותקן ועובד (14.12) |
| 9 | IBKR: ‏client id 31 מול 17 | TWS על ה־Mac | `ibkr_worker.py` ‏(31) לצד `worker.py` ‏(17) | פעיל |

---

## 2. הגדרות Supabase (URL ו־anon key)

- **מייצר:** הקובץ `~/code/TradePilot/apps/web/.env`, במשתנים `VITE_SUPABASE_URL` ו־`VITE_SUPABASE_ANON_KEY`. אפשר להצביע על קובץ אחר דרך `TTT_ENV`.
- **צורך:** ‏`readTTTConfig()` קורא את הקובץ בכל בקשה ל־`/api/config` ומחזיר לדף `{ tttUrl, supabaseUrl, supabaseAnonKey, stt, native, rtlUi }`.
- **הרשאות:** ה־anon key ציבורי מעצם הגדרתו, וה־RLS הוא שמגן על הנתונים. ‏JARVIS לא קוראת שום מפתח אחר מה־.env.
- **אם חסר:** כשהריפו זז או שאין `.env`, ‏`supabaseUrl` חוזר null. במצב כזה אין חיבור ל־TTT: לוח השוק מציג רק ציטוטים, ואין עסקאות, התראות או heartbeat. גם ההתחברות נכשלת עם "TTT config missing".
- **תלות שכדאי לדעת:** JARVIS תלויה במיקום של הריפו על הדיסק. אם מעבירים או משנים שם ל־`~/code/TradePilot`, צריך להגדיר `TTT_ENV`.
- **בדיקה:** ‏`curl -s -H 'Host: 127.0.0.1:8788' http://127.0.0.1:8788/api/config | jq '.supabaseUrl != null'` צריך להחזיר `true`. לא להדביק את הפלט המלא בשום מקום. ב־14.12 זה עבר: ה־URL וה־anon key מוגדרים.

## 3. התחברות המשתמש

- **מייצר:** Supabase Auth, עם אותו משתמש יחיד של האתר. ההרשמה סגורה.
- **צורך:** יש שני מסלולים.
  1. **הדף של JARVIS:** ‏`supabase-js@2.45.4` נטען מ־jsDelivr, עם `storageKey: 'jarvis.ttt.auth'`. ‏session ריק או שפג תוקפו מפעיל את `CRED.signin()`. הוא שולח ל־`/auth/v1/token?grant_type=password` את המייל והסיסמה השמורים, שמוצפנים ב־`safeStorage` (Keychain) בקובץ `ttt-credentials.bin`.
  2. **האתר בתוך JARVIS:** ‏`WebContentsView` עם `partition: 'persist:ttt'`. ‏`fillTTTLogin()` ממלא את `#login-email` ו־`#login-password` ושולח, רק כשה־origin הוא בדיוק `TTT_ORIGIN`. יש עליו מגבלה של פעם ב־30 שניות כדי שלא ייווצר לולאה.
- **חוזה מול site:** מזהי השדות `login-email` ו־`login-password` ב־`apps/web/src/pages/Login.tsx`. **שינוי שלהם שובר את ההתחברות האוטומטית.** ‏site צריך להודיע על שינוי כזה לסוכן הממשק.
- **הרשאות:** הטוקן הוא של המשתמש, ולכן ה־RLS חל עליו. ‏JARVIS לא מחזיקה service role.
- **אם חסר:** בלי סיסמה שמורה, הדף מבקש להתחבר בפאנל השוק, ובינתיים מוצגים רק ציטוטים.
- **בדיקה:** בפאנל השוק של JARVIS מופיעות העסקאות הפתוחות. בדיקה עקיפה: האייקון ב־menu bar לא מציג "Worker: לא ידוע".

## 4. ‏`trades` ו־`watchlist`

- **מייצר:** האתר, בשם המשתמש.
- **צורך:** ‏`loadTTT()` כל 2 דקות:
  - `watchlist`: ‏`symbol, company, note`, ממוין לפי `created_at`.
  - `trades`: ‏`id, symbol, company, direction, status, entry_price, stop_loss, take_profit, quantity, opened_at, setup`, עם `status in ('OPEN','PLANNED')`.
  - על הנתונים האלה JARVIS מחשבת P&L ו־R, ומתריעה כשעסקה מתקרבת לסטופ (R ≤ ‎-0.8) או מגיעה ליעד.
- **הרשאות:** מדיניות `own trades` ו־`own watchlist`, לפי `user_id` ‏(`20261117000000_init.sql`).
- **אם חסר:** שגיאה נכתבת לשורת הלוג ("TTT: …"), והרשימות ריקות.
- **החוזה הוא שמות העמודות.** שינוי שם או הסרה של אחת מהן, למשל `stop_loss` או `take_profit`, שובר את JARVIS בשקט. ‏backend ו־site צריכים להודיע לפני שינוי כזה.
- **בדיקה:** בקריאה בלבד, עם טוקן משתמש: `select id,symbol,direction,status,entry_price,stop_loss,take_profit,quantity from trades where status='OPEN' limit 1` מחזיר את העמודות בלי שגיאה. לא נבדק בסשן הזה, כי אין לי טוקן ואני לא מתחבר בשם ירין.

## 5. heartbeat של ה־worker

- **מייצר:** ‏`worker/ibkr/worker.py` ‏`heartbeat_row()`, דרך Edge Function ‏`ingest`. נכתבת שורה ב־`market_signals` עם `kind='heartbeat'` ו־`symbol=null`.
- **הסכמה ש־JARVIS קוראת:** ‏`created_at`, ‏`payload.connected` ‏(bool). שאר השדות ב־`payload` (גרסה 2) הם `v, connected, blocked, at, phase, lag_s, delayed, as_of, stale, focus, budget, jobs, errors, day_plan, orb, calendar`. ‏JARVIS לא קוראת אותם היום.
- **צורך:** ‏`pollWorkerBeat()` כל 60 שניות: `select payload,created_at … eq kind heartbeat order created_at desc limit 1`.
  - מה ש־JARVIS מסיקה: מגיל 20 דקות ומעלה `silent`, אחרת `connected===false` ‏→ `disconnected`, ובכל מקרה אחר `ok`.
  - אם אין שורה או אין התחברות, המצב `unknown`.
- **הרשאות:** ‏`"signed-in users read signals"`, כלומר `to authenticated using (true)`.
- **סף:** 20 דקות, כמו `HEARTBEAT_STALE_MIN` באתר. ה־watchdog מחמיר פחות מחוץ לשעות המסחר (3 שעות בימי חול ו־24 שעות בסופ"ש). לכן מחוץ למסחר JARVIS תציג 🔴 "שקט" מוקדם יותר מטלגרם. זה מכוון: האייקון מראה מצב ולא שולח הודעה.
- **`payload.blocked`** (מ־PR #18, "החשבון פתוח במכשיר אחר") הוא חלק מהחוזה. כש־`blocked===true` וה־heartbeat טרי, JARVIS מציגה 🟠 "חסום". סדר העדיפויות: ‏`silent` לפני `blocked`, ‏`blocked` לפני `disconnected`. מצב: מותקן ב־14.12.
- **בדיקה:** עם טוקן משתמש, השאילתה מחזירה שורה אחת עם `created_at` מהדקות האחרונות בזמן מסחר. בתפריט של האייקון רואים "Worker: פעיל (דופק לפני N דק')". לא נבדק בסשן הזה.

## 5א. Ask TTT: היומן ותוכנית היום (קריאה בלבד)

- **צורך:** ‏`index.html`, בכלי `ask_ttt` ובמילות המפתח. כל המספרים מחושבים בקוד. מצב: מותקן ב־14.12.
- **`trades` (יומן):** ‏`select symbol,direction,entry_price,stop_loss,exit_price,quantity,fees,closed_at where status='CLOSED' and closed_at >= <תחילת התקופה>`.
  - P&L נטו = ‏`sign × (exit − entry) × quantity − fees`. ‏R = ‏`P&L / (|entry − stop| × quantity)`.
  - עסקה בלי `exit_price` לא נספרת. אותם כללים כמו `apps/web/src/lib/calc.ts` (‏`tradePnl`, ‏`rMultiple`).
  - **אם האתר ישנה את חישוב ה־P&L, למשל עמלות או חלקי פוזיציה, צריך לעדכן גם כאן.**
- **`market_signals` ‏kind=`day_plan`:** קודם ה־`trading_day` האחרון, ואז `select symbol,payload` של אותו יום.
  - מתוך `payload.plans[]` נקראים `symbol, side, status, order.entry, stop, rNow`.
  - הסכמה היא `DayPlanRow` / `Plan` ב־`apps/web/src/lib/planTypes.ts`.
  - שינוי שם של אחד מהשדות האלה, או של הסטטוסים `waiting`, ‏`forming`, ‏`triggered`, ‏`near`, שובר את התשובה. ‏backend ו־site צריכים להודיע לפני שינוי כזה.
- **הרשאות:** ‏`own trades` ו־`signed-in users read signals`. ‏2FA ישפיע גם כאן (סעיף 9).
- **אם חסר:** בלי התחברות, התשובה היא "TTT עוד לא מחובר". שגיאה בשאילתה מחזירה "לא הצלחתי לקרוא את הנתונים". אם אין תוכנית, התשובה היא "אין עדיין תוכנית יום".
- **בדיקה:** בעותק בדיקה, עם Supabase מדומה, החישובים יצאו נכונים (פירוט ב־`jarvis-backups/2026-12-14-blocked-askttt/CHANGES.md`). עם נתונים אמיתיים זה לא נבדק.

## 6. ‏`app_alerts`: התראות השרת ל־JARVIS

**מצב:** החוזה הסופי נמצא ב־PR #29 של backend (‏`feature/ttt-app-alerts`). המיגרציה עוד לא הורצה ושום דבר לא נפרס. זה מחכה לאישור של ירין. ה־poller ב־JARVIS כבר מותקן, וכל עוד אין טבלה הוא לא עושה כלום.

**הסכמה** (`supabase/migrations/20261214130000_app_alerts.sql`):

| עמודה | סוג | חוזה |
|---|---|---|
| `id` | bigint identity PK | עולה תמיד. ‏JARVIS שומרת את האחרון שראתה |
| `created_at` | timestamptz | |
| `kind` | text, כל `[a-z_]{1,32}` | היום יש `scan_close`, ‏`scan_open`, ‏`scan_late`, ‏`watchdog`, ‏`test`, ובהמשך יתווספו kinds של day-plan. **הצרכן לא מסנן לפי רשימה סגורה** |
| `title` | text, עד 140 תווים | השורה הראשונה של הודעת הטלגרם, בטקסט רגיל. מוצגת כותרת ומוקראת |
| `body` | text, עד 4000 תווים | שאר ההודעה, בטקסט רגיל בלי markup |
| `url` | text null | רק `https://`. ‏JARVIS לא משתמשת בו היום |

- **מייצר:** ‏`_shared/appAlerts.ts` (‏`toAppAlert`, ‏`recordAlert`), שנקרא מ־`scan-alert` ומ־`watchdog`.
  - הכתיבה מתבצעת **רק אחרי שהשליחה לטלגרם הצליחה**, כך שאין כפילויות.
  - כישלון בכתיבה לא עוצר את הטלגרם (timeout של 5 שניות).
  - הכתיבה ב־service role בלבד.
- **הרשאות:** ‏RLS פעיל. ל־authenticated יש `select using (true)`, ול־anon ול־authenticated אין הרשאת כתיבה.
- **שמירה:** שורות נמחקות אחרי 30 יום (pg_cron ‏`app-alerts-prune`).
- **Realtime:** לא מופעל, ולכן JARVIS עושה polling.
- **צורך:** ‏`pollRemoteAlerts()` ב־`index.html`, כל 30 שניות: `select id,created_at,kind,title,body,url where id > lastId order by id limit 20`.
  - `lastId` ודגל ההתחלה `alertsBase` נשמרים ב־localStorage.
  - בקריאה הראשונה, גם כשהטבלה ריקה, JARVIS מתחילה מעכשיו ולא מציגה את ההיסטוריה.
  - מוצגות רק התראות מהשעה האחרונה, ולכל היותר 3.
  - כל התראה הופכת להתראת macOS עם הכותרת והתחלת ה־body, והכותרת מוקראת אם ההקראה לא מושתקת.
- **אם חסר:** אם השאילתה נכשלת, למשל כשהטבלה לא קיימת או כשאין aal2 אחרי ה־2FA, ה־poller נח 10 דקות. אם יש שגיאת רשת, הוא נח 2 דקות. טלגרם ממשיך לעבוד כרגיל.
- **2FA:** לפי `2fa-design.md`, הטבלה תקבל את המדיניות ה־restrictive של `aal2` (סעיף 9).
- **בדיקה, בצד JARVIS** (14.12, עותק בדיקה עם Supabase מדומה): בקריאה ראשונה של טבלה ריקה לא הוצגה התראה. שורה חדשה הוצגה פעם אחת ולא חזרה. שורה בת שעתיים דולגה.
- **בדיקה מקצה לקצה** (אחרי מיגרציה ופריסה, באישור של ירין):
  1. ‏`scan-alert` עם `{mode:'test'}` מוסיף שורה עם `kind='test'`.
  2. בתוך 30 שניות מופיעה התראת macOS ב־JARVIS.
  3. ‏`select` עם anon בלי משתמש מחזיר 0 שורות.
  4. `insert` עם טוקן משתמש נכשל.

## 7. ‏`plan_alerts` ו־`worker_watchdog`

- **מייצר:** ‏`day-plan` (מניעת כפילויות בהתראות של תוכנית היום: `plan_key, event, trading_day, sent_at`) ו־`watchdog` (שורה אחת: `status, since, last_sent, last_beat_at, checked_at, scan_alerted_day`).
- **מצב:** ב־main רק ה־service role ניגש אליהן. ‏PR בענף `feature/ttt-alerts-read-rls` (מיגרציה `20261214120000_alerts_read_policies.sql`) מוסיף `select to authenticated using (true)`, בשביל מסך "התראות שנשלחו" באתר.
- **JARVIS:** לא קוראת מהן היום. ‏`plan_alerts` לא מכילה את הטקסט של ההודעה, ולכן היא לא תחליף ל־`app_alerts`. אפשר יהיה לקרוא `worker_watchdog.status` במקום לחשב את הסף מה־heartbeat, וכך JARVIS וטלגרם יציגו תמיד אותו מצב. זו אפשרות להמשך.
- **סתירה לבדוק:** ‏`2fa-design.md` אומר להשאיר את שתי הטבלאות ל־service role בלבד, וה־PR הזה פותח אותן לקריאה. ‏qa ו־backend צריכים ליישב את זה.

## 8. האתר בתוך JARVIS

- **מקור:** ‏`TTT_URL`, וברירת המחדל היא `https://yt-esuv.vercel.app` (גם ב־`ttt-app`). ניווט ל־origin אחר נפתח בדפדפן.
- **איך זה נטען:** ב־`WebContentsView` מקומי, לא ב־iframe. לכן `frame-ancestors 'none'` ו־`X-Frame-Options: DENY` ב־`apps/web/vercel.json` **לא חוסמים** את JARVIS. **כל תצוגה חדשה של האתר בתוך JARVIS חייבת להיות WebContentsView או BrowserWindow, ולא iframe.**
- **נתיבים ש־JARVIS מנווטת אליהם בקול** ‏(`index.html`, ‏`enterTTT(path)`): `/watch`, ‏`/journal`, ‏`/analytics`, ‏`/risk`, ‏`/plan`, ‏`/long-term`, ‏`/opportunities`, ‏`/hot`, ‏`/research`, ‏`/settings`, ‏`/analyze`. כולם מופיעים כרגע ב־`apps/web/src/App.tsx`. **שינוי שם או הסרה של נתיב שובר פקודה קולית.** נתיב לא מוכר מחזיר ל־`/`.
- **שליטה בדף:** ‏`ttt:controls`, ‏`ttt:press`, ‏`ttt:fill` ו־`ttt:read` מוצאים כפתורים ושדות לפי התווית הנראית. לחיצה על כפתור שהתווית שלו מסוכנת (מחיקה, שמירה, שליחה וכו', בעברית ובאנגלית) דורשת אישור קולי. החוזה כאן רופף: שינוי תוויות באתר עלול לשבור פקודות, ולכן כדאי לשמור על תוויות יציבות.
- **רענון אוטומטי (PR #14, ‏`UpdateWatcher`):** חל גם על האתר בתוך JARVIS, ואין צורך לבנות את JARVIS מחדש.
- **בדיקה:** ‏`ttt:nav('/plan')` טוען את תוכנית היום. אפשר גם להריץ `curl -sI https://yt-esuv.vercel.app/plan` ולוודא שמתקבל 200 (ה־SPA מגיש את index.html). ב־14.12 ה־curl החזיר 200.

## 8א. החלון הצף: ‏`/mini`

- **מייצר:** site, ב־PR #36 (‏`apps/web/src/pages/Mini.tsx`). הדף נמצא מחוץ ל־`Layout`, מאחורי `AuthGate`, ובקריאה בלבד: אין בו כפתורים או קישורים. הוא מציג סטטוס מערכת מקוצר, ‏P&L ממומש של יום המסחר בניו יורק, ושורות תוכנית היום (סמל, כיוון, סטטוס, כניסה, סטופ, יעד). הוא מתעדכן באותו קצב כמו `/plan`.
- **צורך:** ‏`main.js` ‏`openMini()`: ‏`BrowserWindow` (לא iframe, בגלל `frame-ancestors 'none'`) עם `partition: 'persist:ttt'`, כלומר אותו סשן כמו תצוגת TTT.
- **חוזה:**
  - הנתיב הוא בדיוק `/mini`.
  - הדף מתאים לרוחב 320–520px.
  - אין בו פעולות.
  - בלי התחברות מוצג מסך ההתחברות של האתר. **JARVIS לא ממלאת סיסמה בחלון הזה:** ירין מתחבר בתצוגת TTT או בחלון עצמו.
  - קישור שיוצא מ־`/mini` נפתח בתצוגת TTT הראשית.
- **אם חסר:** אם ה־catch-all מפנה ל־`/` תוך 6 שניות או שהטעינה נכשלה, מוצג "החלון הצף עוד לא זמין באתר" עם כפתור לנסות שוב.
- **בדיקה:** ‏⌃⌥P, או "פתח את החלון הצף", פותח חלון עם הכותרת "TTT · התוכנית להיום". בעותק בדיקה, מול הענף שרץ מקומית במצב הדגמה, זה עבר ב־14.12 (פירוט ב־`jarvis-backups/2026-12-14-mini-window/CHANGES.md`). מול נתונים אמיתיים: ירין פתח את החלון ב־14.12 אחרי הפריסה, והוא הציג את התוכנית.

## 9. סיכון: ‏2FA ישבור את החיבור של JARVIS

לפי `2fa-design.md` (qa, 14.12), כל גישה לנתונים תדרוש `aal2` דרך RLS restrictive. ההשפעה על JARVIS:

1. **`grant_type=password` מחזיר רק טוקן `aal1`.** אחרי המיגרציה, כל הקריאות של JARVIS (‏trades, ‏watchlist, ‏heartbeat, ‏app_alerts) יחזירו 0 שורות **בלי שגיאה**. האייקון יציג "לא ידוע", ולא יהיו התראות על סטופ.
2. **מילוי ההתחברות באתר שבתוך JARVIS** ייעצר במסך "קוד מהאפליקציה". זה דווקא תקין, כי המשתמש מקליד את הקוד בעצמו.

**מה צריך להחליט לפני ש־2FA עולה** (המנהל, ירין, ‏qa, ‏backend):
- (א) JARVIS תבקש קוד TOTP מהמשתמש ותבצע `mfa.challenge/verify` בעצמה, כדי לקבל טוקן aal2 שמתחדש עם refresh. זה שינוי בצד JARVIS.
- או (ב) הדף של JARVIS ישתמש ב־session של האתר שכבר עבר 2FA בתוך `persist:ttt`. גם זה שינוי בצד JARVIS.
- **לא** לפתור את זה בחריגה ב־RLS ל־JARVIS, או ב־service key בתוך JARVIS. זה עוקף בקרת אבטחה.
- עד שתהיה החלטה: **סדר הפריסה של 2FA צריך לכלול את JARVIS**, אחרת היא תפסיק לעבוד בשקט.

## 10. IBKR: ‏client id 31 מול 17

| | ה־worker של TTT | ה־reader של JARVIS |
|---|---|---|
| קובץ | `worker/ibkr/worker.py` | `~/Downloads/TradePilot/jarvis/ibkr_worker.py` |
| client id | `IB_CLIENT_ID`, ברירת מחדל **17** | `JARVIS_IB_CLIENT_ID`, ברירת מחדל **31** |
| מצב | `readonly=True` | `readonly=True`, ‏`StartupFetchNONE` |
| תפקיד | סורקים, נרות ו־heartbeat ל־Supabase | מצב חיבור כל כמה שניות. ציטוט או חשבון רק כשמבקשים |
| פורט | הגדרת ה־worker | 7497 ‏(paper) כברירת מחדל |

- **כלל:** שני המזהים חייבים להיות שונים זה מזה, ושונים גם מ־0 (ה־client הראשי של TWS) ומכל client אחר. התנגשות גורמת ל־TWS לדחות את החיבור השני. **אסור לשנות אף אחד מהם בלי לעבור דרך המנהל.**
- **מגבלות בקשות:** שני הלקוחות חולקים את אותו TWS. ה־reader של JARVIS כמעט לא שולח בקשות על דעת עצמו, אבל ציטוט קולי מבקש market data. אם ה־pacer של ה־worker יתחיל להיתקע, זה אחד הדברים שכדאי לבדוק.
- **"החשבון פתוח במכשיר אחר" (PR #18):** נוגע לחיבור הנתונים של החשבון ולא ל־client id. ‏JARVIS לא גורמת למצב הזה.
- **עותק בדיקה של JARVIS:** כשמריצים עותק נוסף, צריך לכבות בו את ה־reader (`JARVIS_IBKR_PYTHON=/nonexistent`), כדי שלא יתחבר שני client 31.
- **בדיקה:** ‏`curl -s -H 'Host: 127.0.0.1:8788' http://127.0.0.1:8788/api/ibkr` מחזיר `{"available":true,"connected":true,"mode":"paper",…}`. ב־14.12 זה עבר, עם connected=true ו־paper. בנוסף, ה־heartbeat של ה־worker מראה `connected: true` באותו זמן. את זה לא בדקתי.

---

## 11. בקשות פתוחות

| ל | בקשה | למה | מצב |
|---|---|---|---|
| ירין | למזג את PR #29 ולאשר את המיגרציה והפריסה של `app_alerts` | בלי זה התראות השרת לא מגיעות ל־JARVIS | מוכן, מחכה לאישור |
| site | **נתיב מצומצם `/mini`** לחלון צף (PR #36 מוזג ונפרס ב־14.12): רשימת המניות בתוכנית היום (סמל, סטטוס, כניסה/סטופ/יעד), ‏P&L יומי ומצב המערכת, בלי תפריט, header ו־footer. הנתיב צריך להתאים לרוחב 320–420px, להשתמש ב־session הרגיל של האתר, ולהיות לקריאה בלבד, בלי כפתורי פעולה | ה־JARVIS תציג אותו ב־BrowserWindow קטן "תמיד למעלה" (לא iframe) | **בקשה**. הפיתוח בצד JARVIS הוסר מהרשימה, וירין מחליט אם ממשיכים |
| site | להודיע לפני שינוי של `#login-email`, ‏`#login-password` או של הנתיבים בסעיף 8 | הם חלק מהחוזה | בקשה |
| backend, qa | לכלול את JARVIS בתוכנית ה־2FA (סעיף 9) | אחרת JARVIS תפסיק לראות נתונים בלי שום הודעה | פתוח |
| qa, backend | ליישב בין PR `ttt-alerts-read-rls` לבין `2fa-design.md` לגבי `plan_alerts` ו־`worker_watchdog` | שני המסמכים אומרים דברים הפוכים | פתוח |
| ירין | התקנת "חסום", ‏Ask TTT, תיקוני ההתראות והחלון הצף | | **הותקן ב־14.12 באישור של ירין** |
