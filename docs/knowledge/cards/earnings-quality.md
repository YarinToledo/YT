# איכות הרווח (Earnings Quality: TTM, GAAP, SBC, Dilution, CapEx)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס.

## בשורה אחת
ה־EPS שנכנס למחשבון תלוי בהגדרות: איזו תקופה, GAAP או adjusted, איך סופרים מניות ואופציות, ומה נחשב השקעה. כל בחירה משנה את השווי.

## העיקר
- **TTM:** שנה מלאה − ה־YTD של אשתקד + ה־YTD הנוכחי. פריטי מאזן לוקחים מהדוח האחרון בלבד (tools.md, "6. Trailing 12-month").
- **GAAP מול adjusted:** לעולם לא מקבלים pro-forma כמו שהוא. ההתאמות הבעייתיות הן החזרת SBC ו"חד־פעמיים" שחוזרים כל שנה. הוון של R&D יכול להיות לגיטימי (accounting.md, "Damodaran מול S3, S4, S8–S13", S8).
- **SBC הוא הוצאה.** Damodaran: על החזרת SBC לתזרים "I disagree strongly". הוא תשלום בעין, לא non-cash (accounting.md, "שיעור 5"; blog.md, "11. Free Cash Flow").
- **אופציות לעובדים:** מעריכים את כל האופציות במחזור, גם שלא הבשילו, מנכים אחרי מס, ומחלקים במניות בפועל. חלוקה ב־fully diluted אחרי הניכוי היא ספירה כפולה (tools.md, "#9: Dealing with Employee Options").
- **דילול עתידי:** ‏EPS diluted לא כולל הנפקות עתידיות של חברה עם תזרים שלילי (blog.md, "12. Share Count Confusion").
- **capex כולל רכישות חברות,** גם רכישות במניות (valuation.md, "שיעור 7"; blog.md, "11. Free Cash Flow").
- **רווח תנודתי:** במניות מחזוריות TTM מטעה. משתמשים במרווח ממוצע לאורך המחזור (little-book.md, "11. Cyclical and commodity companies").

## נוסחאות
```
TTM (flow) = FY − YTD_prior + YTD_current                    (tools.md, "6. Trailing 12-month")
Right way: (Equity − Value of options) ÷ Actual shares       (valuation.md, "שיעור 13")
Treasury stock: (Equity + Exercise proceeds) ÷ (Shares + Options)
```

## מה זה אומר ל־TTT
- **אצל לקס:** ‏EPS הוא GAAP ‏TTM, ובקוד diluted (method.md, "א.4"; vs-lax.md, "א.2"). ‏S8 מסמן פער GAAP מול non-GAAP מעל 20% (method.md, "א.5 בדיקות רצויות").
- **ההסכמה:** GAAP כולל SBC כהוצאה, וזה מתאים ל־Damodaran (vs-lax.md, "א.2").
- **backend:** הקוד מחבר EPS של תקופות שונות. ‏Damodaran בונה TTM מ־NI ומחלק במספר המניות של היום. מוצעת בדיקת עקביות כמידע (tools.md, "6. Trailing 12-month").
- **backend:** שרשרת ה־capex לא כוללת רכישות חברות, ולכן ה־FCF של חברות שצומחות ברכישות יוצא גבוה מדי. מידע בלבד, באישור ירין (tools.md, "#5: Capitalizing R&D").
- **research:** בחברה עם FCFE שלילי, לציין שהמחשבון אופטימי ולבדוק את מגמת מספר המניות ב־5 שנים (blog.md, "12. Share Count Confusion").
- **איפה באתר (נקרא 15.12.2026):** ‏`EarningsPerShareDiluted` ב־`apps/web/src/lib/ltFacts.ts:20`, ‏capex ב־`ltFacts.ts:24`, ‏SBC ב־`ltFacts.ts:34`. ‏OCF/NI בלי SBC (`ocfNiExSbc`) כבר מוצג ליד S10 ב־`components/longterm/StockTab.tsx`.

## מלכודות נפוצות
- להשתמש ב־OCF שהחזיר SBC כראיה לאיכות רווח (accounting.md, "Damodaran מול S3, S4, S8–S13", S10).
- לספור דילול פעמיים: גם תזרים שלילי וגם מניות חדשות (blog.md, "12. Share Count Confusion").
- להניח שפער של 20% אומר מה בתוכו (accounting.md, "Damodaran מול...", S8).
- מספר מניות: tools.md לוקח basic, כי האופציות מוערכות בנפרד. ‏accounting.md כותב "diluted ולא basic". ההקשרים שונים, והפער לא הוכרע בבסיס הידע (tools.md, "6. Trailing 12-month"; accounting.md, "Damodaran מול...", EPS).

## מספרים עדכניים
אין נתון שוק עדכני. דוגמאות עם תאריך:
- Tesla, ‏Q1 2018: דילול מובלע של כ־33% מהשווי (blog.md, "12. Share Count Confusion").
- Cisco, ‏10-K של 2012: ערך האופציות אחרי מס 906M, כ־0.8% מהמחיר (tools.md, "#9").
- Microsoft, ‏FY2021: ‏FCFE כ־36.4 מיליארד, ואחרי נרמול (כולל רכישת Nuance) כ־21.6 מיליארד (blog.md, "11. Free Cash Flow").

## להרחבה
- [tools.md](../damodaran/tools.md)
- [accounting.md](../damodaran/accounting.md)
- [blog.md](../damodaran/blog.md)
- [valuation.md](../damodaran/valuation.md)
- [vs-lax.md](../damodaran/vs-lax.md)
- [method.md](../lax/method.md)

## מקורות
- tools.md: "6. Trailing 12-month", "#5: Capitalizing R&D", "#9: Dealing with Employee Options" (נכתב 14.12.2026).
- accounting.md: "שיעור 5", "Damodaran מול S3, S4, S8–S13".
- blog.md: "11. Free Cash Flow", "12. Share Count Confusion".
- valuation.md: "שיעור 7", "שיעור 13". ‏little-book.md: "11. Cyclical and commodity companies".
- vs-lax.md: "א.2". ‏method.md: "א.4", "א.5 בדיקות רצויות".
- קוד, קריאה בלבד ב־15.12.2026: `apps/web/src/lib/ltFacts.ts`, ‏`components/longterm/StockTab.tsx`.
