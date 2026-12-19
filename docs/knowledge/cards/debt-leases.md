# חוב וחכירות (Debt, Leases, Interest Coverage)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס.

## בשורה אחת
לפי Damodaran, חוב הוא כל התחייבות חוזית שאי־עמידה בה מסכנת את החברה, כולל חכירות. אין יחס חוב "סביר" אחד, ובודקים כמה נוח לחברה לשאת אותו.

## העיקר
- חוב = כל התחייבות נושאת ריבית, קצרה וארוכה, ועוד כל החכירות, תפעוליות ומימוניות (corporate-finance.md, "Session 12"; valuation.md, "שיעור 6").
- מ־2019 ‏GAAP ו־IFRS רושמים את כל החכירות במאזן. גם התחייבויות חוזיות אחרות, כמו תוכן ב־Netflix, הן חוב (accounting.md, "שיעור 5").
- יחס חוב בשווי שוק ולא בספרים. ‏Netflix: כ־195% בספרים מול כ־7% בשוק (accounting.md, "נוסחאות ויחסים").
- "cash is a transient asset", ולכן Damodaran מעדיף חוב כולל על חוב נטו (accounting.md, "Damodaran מול S3, S4, S8–S13", S9).
- אין יחס אחד נכון. החוב האופטימלי ממזער את ה־WACC, ותלוי במס, בתזרים, בסיכון התפעולי וביחס ERP למרווח (corporate-finance.md, "איך Damodaran שופט חוב...", 3).
- הבדיקה המרכזית: interest coverage → דירוג סינתטי → מרווח. ‏Debt/EBITDA טוב יותר מ־D/Capital לסיכון חדלות פירעון (corporate-finance.md, "Session 12"; accounting.md, "נוסחאות ויחסים").
- יחס שוטף ויחס מהיר הם בעיניו "very little use" לחברות של היום (accounting.md, "Damodaran מול S3, S4, S8–S13", S11).

## נוסחאות
```
Interest coverage = EBIT ÷ Interest expense                     (corporate-finance.md, "Session 12")
Pre-tax Kd = Rf + Default spread
Lease debt = PV(lease commitments @ pre-tax Kd)                 (accounting.md, "שיעור 5")
Adj. EBIT = EBIT + lease expense − depreciation on lease asset
```
טבלת הדירוג הסינתטי (T-bond ‏2.75%, ‏Session 18): כיסוי מעל 8.5 = AAA. בין 2.5 ל־3 = BBB. מתחת ל־0.2 = D.

## מה זה אומר ל־TTT
- **S9 אצל לקס:** עובר אם מזומן והשקעות קצרות ≥ חוב, או חוב נטו ÷ שווי שוק ≤ 10%. אף פעם לא פוסל. ב־V1 הסף היה 4% (method.md, "א.5 בדיקות רצויות").
- **סתירה, ההחלטה של ירין:** לקס: סף אחיד של 10%. ‏Damodaran: אין יחס סביר אחד, ובודקים coverage ודירוג (vs-lax.md, "תמצית", ו"א.3 בדיקות רצויות", S9).
- **backend:** לכלול `OperatingLeaseLiability` בחוב. בקמעונאות ובמסעדות זה יכול להכפיל את החוב, ויותר חברות ייפלו ב־S9. מידע בלבד, באישור ירין (tools.md, "#4: Capitalizing Leases").
- **backend, site:** להציג interest coverage ו־Debt/EBITDA ליד S11 ו־S12. מידע בלבד (vs-lax.md, "א.3 בדיקות רצויות").
- **איפה באתר (נקרא 15.12.2026):** שרשרת החוב ב־`apps/web/src/lib/ltFacts.ts:40` (`debtLt`), בלי `OperatingLeaseLiability`. ‏`intCov` (רווח תפעולי ÷ הוצאות ריבית) כבר מחושב ב־`ltLifeCycle.ts:133`, ומוצג ב־`components/longterm/LifeCycle.tsx`.

## מלכודות נפוצות
- להשמיט חכירות מהחוב (valuation.md, "שיעור 6").
- עלות חוב לפי ריבית בספרים, או לפני מס (corporate-finance.md, "Session 12").
- לחשב כיסוי ריבית על שנת שיא. בעסק תנודתי משתמשים ב־EBIT ממוצע (accounting.md, "נוסחאות ויחסים").
- להוסיף חכירות הוניות פעמיים. הן כבר בחוב במאזן (tools.md, "#4: Capitalizing Leases").
- בבנקים, יחס חוב לא אומר כלום, כי החוב הוא חומר הגלם (vs-lax.md, "סוגי חברות...").

## מספרים עדכניים
ינואר 2026, ‏94 תעשיות בארה"ב, ‏`dbtfund.html` (blog.md, DU7):
- חציון D/C בשוק, כולל חכירות: 21.9%. ‏coverage חציוני 4.95, ‏Debt/EBITDA ‏3.44.
- רק 12 מ־94 תעשיות עם D/C של 10% ומטה. ‏Semiconductor ‏2.53%, ‏Software (Sys & App) ‏5.28%, ‏Utility (General) ‏44.90%, ‏REIT ‏45.79%.
- כל השוק בלי פיננסים: D/C ‏14.74%, ‏coverage ‏6.73.
- ההשוואה ל־S9 מקורבת בלבד: הטבלה מודדת חוב ברוטו ÷ (D+E), ו־S9 חוב נטו ÷ שווי שוק (blog.md, DU7).

## להרחבה
- [corporate-finance.md](../damodaran/corporate-finance.md)
- [accounting.md](../damodaran/accounting.md)
- [tools.md](../damodaran/tools.md)
- [blog.md](../damodaran/blog.md)
- [vs-lax.md](../damodaran/vs-lax.md)
- [method.md](../lax/method.md)

## מקורות
- corporate-finance.md: "Session 12", "Session 13", "Session 18", "איך Damodaran שופט חוב, נזילות ואיכות רווח" (נכתב 14.12.2026).
- accounting.md: "שיעור 5", "נוסחאות ויחסים", "Damodaran מול S3, S4, S8–S13".
- valuation.md: "שיעור 6". ‏tools.md: "#4: Capitalizing Leases". ‏blog.md: "DU7".
- vs-lax.md: "תמצית", "א.3 בדיקות רצויות", "סוגי חברות...". ‏method.md: "א.5 בדיקות רצויות".
- קוד, קריאה בלבד ב־15.12.2026: `apps/web/src/lib/ltFacts.ts`, ‏`ltLifeCycle.ts`, ‏`components/longterm/LifeCycle.tsx`.
