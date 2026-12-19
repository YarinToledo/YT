# בדיקת אבטחה רבעונית: RLS, סודות והרשאות (Q4 2026)

- **נכתב על ידי:** qa
- **תאריך:** 15.12.2026
- **הקוד שנבדק:** main ‏c6d723e (אחרי #66)
- **שיטה:** קריאה בלבד: קובצי המיגרציות, קוד ה־Edge Functions, קוד ה־worker, ‏CI והיסטוריית git.
- **מה לא נבדק:** לא בוצעה שום פעולה מול Supabase, ‏Vercel או IBKR, ולא נקרא אף קובץ ‎.env.
- **הגבלה:** כל מה שתלוי בהגדרות ב־dashboard מסומן "לא נבדק", כי אין לי גישה ל־dashboard.

## סיכום

| תחום | מצב | ממצאים |
|---|---|---|
| ‏RLS בטבלאות | ✅ | RLS מופעל ב־23 מתוך 23 טבלאות. אין policy שפתוחה ל־anon |
| פונקציות SQL | ✅ עם הערה | כל ה־SECURITY DEFINER עם search_path ו־revoke. הערה נמוכה: set_updated_at |
| ‏Edge Functions: אימות | ✅ | כל הפונקציות מוגנות: JWT של משתמש, או סוד של 24 תווים לפחות שמושווה ב־constant-time |
| ‏Edge Functions: עלות | ⚠️ בינוני | 4 מסלולי Claude בלי מכסה יומית |
| סודות בעץ ובהיסטוריה | ✅ | 0 ממצאים ב־264 commits |
| קובצי ‎.env | ✅ עם הערה | כולם ב־gitignore. הערה נמוכה: הרשאות ה־‎.env של האתר |
| ה־worker מול IBKR | ✅ | ‏readonly=True, ‏paper, אין פורטים חשופים, ויש בדיקה שמונעת קריאות להוראות |
| ‏GitHub Actions | ✅ | ‏`permissions: contents: read`, בלי pull_request_target ובלי secrets |

**סך הכול:** אין ממצא קריטי ואין ממצא גבוה. יש ממצא בינוני אחד ושלושה נמוכים.

## ממצאים

### M-1 (בינוני): קריאות Claude בלי מכסה יומית, לכל משתמש מחובר

**איפה:** ‏`supabase/functions/market-data/index.ts`. הקריאות ל־`callClaude` בשורות 153 (AI analyst), ‏196 (catalysts), ‏252 (rank) ו־351 (company research). כולן עוברות רק את `signedInUser`, בשורה 339.

**מה ההבדל:** רק המסלול ltInputs, בשורות 369–372, עובר דרך `lt_ai_reserve`, כלומר יש לו מכסה יומית. גם research-thesis מוגבל, ל־12 ביום, בשורה 98.

**הסיכון:** כל מי שיש לו JWT תקף יכול לקרוא ל־Claude שוב ושוב, ולהוציא כסף על ANTHROPIC_API_KEY. אותו דבר חל גם על FMP.

**התלות בהרשמה:** באתר אין UI להרשמה, יש רק `signInWithPassword` ב־Login.tsx:17. אבל ב־Supabase ההרשמה דרך ה־API פתוחה כברירת מחדל, אלא אם כיבו אותה ב־dashboard. **לא נבדק** אם "Allow new users to sign up" כבוי.

**הצעה:**
- (א) ירין יוודא ב־dashboard, תחת Authentication → Providers/Sign In, שההרשמה כבויה.
- (ב) ‏backend יוסיף `lt_ai_reserve` עם מפתח יומי גם לארבעת המסלולים, כמו שעשו ב־research-thesis.

**מי מטפל:** ‏backend לסעיף (ב), ירין לסעיף (א).

### L-1 (נמוך): ‏`set_updated_at()` בלי search_path קבוע

**איפה:** ‏`20261117000000_init.sql`.

**מה המצב:** זו פונקציית trigger מסוג invoker, ולכן הסיכון נמוך. ה־linter של Supabase מסמן מקרה כזה כ־"function_search_path_mutable".

**הצעה:** להוסיף `set search_path = ''` במיגרציה הבאה שנוגעת בה.

**מי מטפל:** ‏backend.

### L-2 (נמוך): הרשאות קבצים מקומיות

**מה המצב:** ‏`apps/web/.env` הוא ‎644, כלומר קריא לכל משתמש במחשב. שאר קובצי ה־‎.env הם ‎600.

**הסיכון:** לפי הקוד, באתר נקראים רק `VITE_SUPABASE_URL`, ‏`VITE_SUPABASE_ANON_KEY` ו־`VITE_DEMO`, שהם ערכים ציבוריים. לכן הסיכון נמוך. את תוכן הקובץ לא קראתי.

**הצעה:** ‏`chmod 600 apps/web/.env`.

**מי מטפל:** ירין, ידנית.

### L-3 (נמוך): תמונת ה־gateway לא נעולה לגרסה

**איפה:** ‏`worker/ibkr/docker-compose.yml:6`.

**מה המצב:** התמונה היא `ghcr.io/gnzsnz/ib-gateway:stable`, תג נייד. ההערה בקובץ עצמו אומרת לנעול אותו לגרסה.

**הסיכון:** שרשרת אספקה. התמונה הזאת מקבלת את פרטי ההתחברות ל־IBKR, חשבון paper.

**הצעה:** לנעול לתג גרסה או ל־digest.

**מי מטפל:** ‏worker.

## פירוט הבדיקות

### RLS

**כיסוי:** כל 23 הטבלאות שנוצרות במיגרציות עושות `enable row level security`. אין `disable` ואין `drop`.

**טבלאות עם נתונים אישיים:** ‏trades, ‏watchlist, ‏account_settings, ‏cash_flows, ‏research_*, ‏lt_criteria, ‏lt_inputs, ‏lt_sector_medians ו־research_theses.
- ה־policy בכולן הוא `user_id = auth.uid()`.
- כשיש with check, הוא זהה.
- ‏research_reviews מוודא גם שה־decision שייך למשתמש.
- ‏research_theses: מותר insert רק לעמודות ticker ו־report.

**טבלאות ציבוריות למשתמשים מחוברים:** ‏`select to authenticated using (true)`. אלה market_signals, ‏lt_companies, ‏lt_facts, ‏lt_metrics, ‏lt_prices, ‏lt_reference, ‏lt_jobs, ‏plan_alerts, ‏worker_watchdog ו־app_alerts.
- כולן נתוני שוק או מצב מערכת, בלי נתונים אישיים.
- ל־anon אין שום הרשאה.
- ב־plan_alerts, ‏worker_watchdog ו־app_alerts יש revoke מפורש מ־anon, ו־authenticated מקבל רק select.

**טבלאות של שירות בלבד:** ‏lt_filings_seen, ו־worker_watchdog לכתיבה. ‏RLS מופעל, אין policy, ויש revoke מ־anon ומ־authenticated.

**פונקציות:**
- ‏handle_new_user, ‏lt_claim_due, ‏lt_invoke (כולל ההגדרה החדשה ב־20261214150000; ‏create or replace שומר על ה־grants), ‏lt_ai_reserve ו־worker_watchdog_invoke:
  - כולן SECURITY DEFINER.
  - לכולן search_path קבוע.
  - לכולן revoke מ־public, מ־anon ומ־authenticated.
  - כולן מקבלות grant רק ל־service_role.
- ‏trades_checklist_ok היא invoker, עם search_path קבוע.

**cron:** הסודות נשמרים ב־Vault, ‏`vault.decrypted_secrets`, ולא בקוד המיגרציה.

### Edge Functions

| פונקציה | אימות |
|---|---|
| market-data, research, research-thesis, long-term (מסלול משתמש) | בדיקת JWT מול `/auth/v1/user` |
| day-plan, ingest, scan-alert | ‏`x-ingest-secret`. אורך של 24 תווים לפחות, ‏`safeEqual` ב־constant-time |
| long-term (מסלולי cron ו־worker), watchdog | ‏`x-cron-secret` / `x-ingest-secret`, באותה שיטה |

**עוד דברים שנבדקו:**
- הודעות השגיאה לא מחזירות את ערך הסוד.
- ‏CORS הוא `*`, אבל האימות הוא דרך header של Bearer ולא דרך cookies, ולכן אין סיכון CSRF.
- **ולידציה של קלט:**
  - סימבולים נבדקים ב־regex.
  - יש גבולות גודל: ingest מקבל 200 שורות ו־50KB ל־payload. ב־market-data ה־context מוגבל ל־30KB.
  - ‏CIK צריך להיות 10 ספרות.

### סודות

**העץ הנוכחי והיסטוריית git:** סרקתי את כל 264 ה־revisions ‏(`git log --all -p`). הדפוסים: ‏sk-ant, ‏JWT (‏eyJ…), ‏ghp_ ו־github_pat, ‏AKIA, טוקן של בוט טלגרם, ‏sb_secret, ‏sk_live ו־PRIVATE KEY. **0 ממצאים.** מהסריקה הוחרגו קובצי fixtures ו־snap, שמכילים נתוני SEC ציבוריים.

**קובצי env שנכנסו ל־git:** רק שלושה קובצי `.env.example`. כל הערכים בהם ריקים או placeholder, כמו `https://YOUR-PROJECT.supabase.co`.

**קובצי ‎.env מקומיים:** ארבעה קבצים, וכולם ב־gitignore (`git check-ignore`). את תוכנם לא קראתי.

**הבנדל של האתר:** נקראים רק VITE_SUPABASE_URL, ‏VITE_SUPABASE_ANON_KEY ו־VITE_DEMO. אין `VITE_*` של סוד, של service או של token.

**תיקיות לא מנוהלות:** בתיקיות ‎.codex, ‏apps/web/src/supabase, ‏worker/ibkr/supabase ו־scripts/finnhub לא נמצאו דפוסי סודות.

### ה־worker מול IBKR

- **חיבור:** ‏`connectAsync(..., readonly=True)`, ב־worker.py:1696.
- **בדיקה אוטומטית:** הקובץ test_readonly.py אוסר placeOrder, ‏cancelOrder, ‏reqGlobalCancel, ‏whatIfOrder, ‏reqIds ו־reqOpenOrders בכל קובצי המקור. הבדיקה רצה ב־CI.
- **docker-compose:** ‏`TRADING_MODE: paper`, פורט 4004, שהוא paper. **אין פורטים חשופים לרשת.**

### ‏GitHub Actions

‏ci.yml מוגדר עם `permissions: contents: read`. אין שימוש ב־`secrets.*` ואין `pull_request_target`.

**לא נבדק:** branch protection ו־required reviews, כי הם הגדרות ב־GitHub.

## מה לא נבדק, ודורש dashboard או ירין

- ב־Supabase Auth: האם ההרשמה כבויה, מה מדיניות הסיסמאות, והאם MFA מופעל. זה רלוונטי ל־M-1.
- ההגדרות ב־Supabase בפועל מול המיגרציות. לא בדקתי drift, למשל policy שנוספה ידנית ב־dashboard.
- ה־env של Vercel, ומי ב־team יכול לראות אותו.
- הרשאות ה־bot בטלגרם, והאם ה־chat הוא פרטי.
- ‏branch protection ב־GitHub.

## המשך

- הממצאים M-1, ‏L-1 ו־L-3 עוברים לסוכן של התחום, דרך המנהל. ‏L-2 ו־M-1(א) עוברים לירין.
- ממצא נסגר רק אחרי בדיקה חוזרת שרצה בפועל.
- הבדיקה הבאה: Q1 2027.
