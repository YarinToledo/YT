# תשואה על ההון (ROE, ROA, ROIC)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס.

## בשורה אחת
מדדי תשואה בודקים כמה החברה מרוויחה על ההון שהושקע בה. לפי Damodaran, הם אומרים משהו רק בהשוואה למחיר ההון.

## העיקר
- **עקביות:** המונה והמכנה שייכים לאותם בעלי הון. ‏ROE מול cost of equity, ו־ROIC מול WACC (accounting.md, "נוסחאות ויחסים"; corporate-finance.md, "Session 13").
- **הון של תחילת השנה:** רווח השנה מחולק בהון של סוף השנה הקודמת (tools.md, "7. Accounting Returns").
- ‏ROE מעוות בגלל buybacks, הון שלילי ו־R&D לא מהוון. כשההון שלילי, המדד "לא משמעותי" (accounting.md, "נוסחאות ויחסים"; tools.md, "7. Accounting Returns").
- **היוון R&D:** ‏R&D הוא capex. ההיוון לא משנה את ה־FCFF, אבל משנה את ה־ROIC ואת המרווח (tools.md, "#5: Capitalizing R&D"; accounting.md, "שיעור 5").
- צמיחה יוצרת ערך רק כש־ROIC > WACC (corporate-finance.md, "איך Damodaran שופט חוב, נזילות ואיכות רווח", 7).
- ‏ROIC נמוך בחברות צעירות ובצמיחה מהירה, ולכן לא מעיד שם על איכות (blog.md, DU6).

## נוסחאות
```
ROE  = NI ÷ Book equity (תחילת השנה)                                    (tools.md, "7. Accounting Returns")
ROIC = EBIT(1−t) ÷ (Debt + Equity − Cash)_previous year                  (corporate-finance.md, "Session 14")
IC (מלא) = חוב נושא ריבית + חכירות + הון + minority − goodwill − מזומן   (tools.md, "7. Accounting Returns")
Non-cash ROE = (NI − הכנסת ריבית ממזומן אחרי מס) ÷ (הון − goodwill − מזומן)
EVA = (ROC − WACC) × Invested capital                                    (corporate-finance.md, "Session 14")
```

## מה זה אומר ל־TTT
- **backend:** ‏`roe` בקוד מחלק בהון של סוף התקופה. ‏Damodaran מחלק בהון של תחילת השנה, שכבר קיים ב־`balPrev.equity` (tools.md, "7. Accounting Returns"). מידע בלבד, שינוי באישור ירין.
- **backend, ההחלטה של ירין:** ‏`roa = NI ÷ total assets` מפר את כלל העקביות. Damodaran מעדיף ROIC (vs-lax.md, "א.3 בדיקות רצויות", S3).
- **backend, research:** להוסיף כמידע ROIC מול מחיר ההון (S13). רק כרבע מהחברות בארה"ב עוברות את המבחן (vs-lax.md, "א.3 בדיקות רצויות"; blog.md, DU6).
- **איפה באתר (נקרא 15.12.2026):** ‏`roe` ו־`roa` ב־`apps/web/src/lib/ltMetrics.ts:89`. ‏ROIC מקורב ב־`ltLifeCycle.ts:135–136`: ‏EBIT × (1 − מס קבוע) ÷ (הון + חוב − מזומן − STI), בלי חכירות ובלי היוון R&D. הוא מוצג ב־`components/longterm/LifeCycle.tsx`.

## מלכודות נפוצות
- ‏ROE גבוה בגלל הון קטן (buybacks) הוא לא רווחיות (tools.md, "7. Accounting Returns").
- ‏ROIC שבא ממס אפקטיבי נמוך לא בר־קיימא. עדיף marginal tax (valuation.md, "שיעור 8").
- להשאיר חכירות ו־R&D כהוצאות. כך ה־ROC מעוות (valuation.md, "שיעור 7").
- ‏ROE ו־ROIC מצרפיים של סקטור גבוהים בהרבה מהחציון, כי חברות גדולות נושאות את האגרגט (blog.md, DU6).

## מספרים עדכניים
- 2025, ארה"ב: ‏24% מהחברות עם ROIC מעל ה־cost of capital, ו־28% עם ROE מעל ה־cost of equity. בעולם: 28% ו־29% (blog.md, DU6).
- 2025: ‏ROIC מצרפי בטכנולוגיה בארה"ב 49.67%, גם אחרי היוון R&D. החציון נמוך בהרבה (blog.md, DU6).
- דוגמאות: Walmart, שנת 2012: ‏ROIC ‏17.28% ו־ROE מתואם 33.55% (tools.md, "7. Accounting Returns"). ‏Microsoft, ‏2012: היוון R&D הוריד את ה־ROC מ־21.19% לכ־18% (tools.md, "#5: Capitalizing R&D"). ‏Alphabet: המרווח התפעולי עולה מ־26.5% ל־30%, וה־ROE וה־ROC יורדים (little-book.md, "7. Growth companies").


## Mauboussin מוסיף (נלמד 15.12.2026, [summary.md](../mauboussin/summary.md))
מידע בלבד.
- **השינוי ב־ROIC חשוב יותר מהרמה:** מעבר מהחמישון התחתון לעליון נתן TSR של ‎+33% לשנה, ומהעליון לתחתון ‎−11% (Russell 3000, 1990–2022; ‏ROIC and the Investment Process, ‏6.6.2023).
- **דעיכת CFROI ל־4 שנים לפי סקטור:** ‏Staples 0.78, ‏IT 0.50, ‏Energy 0.35 (Base Rate Book). צפי = ממוצע + r × (נוכחי − ממוצע).
- **נכסים לא מוחשיים:** היוון שלהם מקרב את הקצוות של ה־ROIC לממוצע (ROIC and Intangible Assets, ‏9.11.2022). ‏ROE מעוות מאוד, למשל הון שלילי של Home Depot (MEROI, ‏14.4.2021).

## להרחבה
- [tools.md](../damodaran/tools.md)
- [accounting.md](../damodaran/accounting.md)
- [corporate-finance.md](../damodaran/corporate-finance.md)
- [blog.md](../damodaran/blog.md)
- [vs-lax.md](../damodaran/vs-lax.md)
- [method.md](../lax/method.md)

## מקורות
- tools.md: "7. Accounting Returns", "#5: Capitalizing R&D" (נכתב 14.12.2026).
- accounting.md: "שיעור 5", "נוסחאות ויחסים".
- corporate-finance.md: "Session 13", "Session 14", "איך Damodaran שופט חוב, נזילות ואיכות רווח".
- valuation.md: "שיעור 7", "שיעור 8". ‏little-book.md: "7. Growth companies". ‏blog.md: "DU6".
- vs-lax.md: "א.3 בדיקות רצויות". ‏method.md: "א.5".
- קוד, קריאה בלבד ב־15.12.2026: `apps/web/src/lib/ltMetrics.ts`, ‏`ltLifeCycle.ts`, ‏`ltFacts.ts`, ‏`components/longterm/LifeCycle.tsx`.
