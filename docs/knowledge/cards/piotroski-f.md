# Piotroski F-Score
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. פוצל מ־[forensic-scores.md](forensic-scores.md), שבו המיפוי המלא ל־ltFacts. המקורות בסוף הכרטיס: [P].

## בשורה אחת
תשעה תנאים בינאריים מהדוחות, שבודקים אם חברת ערך (book-to-market גבוה) מתחזקת: רווחיות, תזרים, מינוף, נזילות ויעילות. הציון בין 0 ל־9.

## העיקר
- **F (Piotroski):** המטרה הייתה להפריד בין "מנצחות" ל"מפסידות" בתוך מניות עם book-to-market גבוה, כלומר החמישון העליון של BM ב־Compustat. המדגם: ‏14,043 תצפיות בשנים 1976–1996 ([P], ‏§3.1). התשואה נמדדת מתחילת החודש החמישי אחרי סוף שנת הכספים ([P], ‏§3.2).
  - התוצאה: תיק של ציון 8–9 הניב תשואה מתואמת שוק של 13.4% בשנה. תיק של 0–1 הניב ‎−9.6%. הפער ביניהם 23.0%, והפער של 8–9 מול כל מניות ה־BM הגבוה 7.5% ([P], ‏Table 3 Panel A).
  - **מגבלות שהמחבר כתב:** התועלת מרוכזת בחברות קטנות ובינוניות, בחברות עם מחזור מסחר נמוך ובחברות בלי כיסוי אנליסטים. בחברות הגדולות ההבחנה חלשה ([P], ‏§4.3, ‏§8). המחבר מציין סיכון ל־data snooping ([P], ‏§8), וכותב שהמעבר לסימנים בינאריים עלול לאבד מידע ושהבחירה יכולה להיראות ad hoc ([P], ‏§2.3.4).
  - **בנקים:** בטקסט שחולץ לא מצאתי החרגה מפורשת של חברות פיננסיות. לא אומת.
  - **F אחרי 2000:** לא נלמד.

## נוסחה, ספים ופירוש
**F-Score** ([P], ‏§2.3.1–2.3.4). כל תנאי שווה 1 אם הוא מתקיים, אחרת 0. הציון הוא הסכום, בין 0 ל־9. "נמוך" הוא 0–1, ו"גבוה" הוא 8–9 ([P], ‏Table 3).
```
ROA     = NI before extraordinary items / total assets at the beginning of the year    F=1 if ROA > 0
CFO     = cash flow from operations / total assets at the beginning of the year        F=1 if CFO > 0
ΔROA    = ROA_t − ROA_t-1                                                              F=1 if > 0
ACCRUAL = (NI before extraordinary items − CFO) / total assets at the beginning of the year   F=1 if CFO > ROA
ΔLEVER  = change in (long-term debt / average total assets)                             F=1 if it fell
ΔLIQUID = change in (current assets / current liabilities) at year end                  F=1 if > 0
EQ_OFFER: F=1 if no common equity was issued in the year before portfolio formation
ΔMARGIN = gross margin / sales, t minus t-1                                             F=1 if > 0
ΔTURN   = sales / total assets at the beginning of the year, t minus t-1                F=1 if > 0
```

## מה זה אומר ל־TTT
מידע בלבד. נקרא בקוד ב־15.12.2026, קריאה בלבד: `apps/web/src/lib/ltFacts.ts`. הקובץ `supabase/functions/_shared/scan/ltFacts.ts` זהה לו, חוץ משורת import.
- **backend: יישור לשנת כספים.** ‏`bal` הוא ה־instant האחרון של Assets, וזה יכול להיות רבעון. ‏`balPrev` מכיל רק `assets`, `liab`, `debt` ו־`equity`. ‏F ו־M צריכים מאזן בסוף FY t, ‏FY t-1 ובחלק מהרכיבים גם FY t-2 ("total assets at the beginning of the year" ב־t-1). את זה ltFacts לא שומר. ‏`fy[]` שומר רק `equity` לכל שנה.
- **backend: נאסף.** ‏`rev`, ‏`gp` (או rev−cogs), ‏`op`, ‏`ni`, ‏`ocf` ו־`da` לכל FY. ‏`assetsCur`, ‏`liabCur`, ‏`liab`, ‏`equity` ו־`assets` רק ב־`bal`. ‏`shares` קיים, אבל המחיר לשווי השוק ב־X4 לא נמצא ב־ltFacts ולא נבדק.
- **backend: חסר ל־F:** מאזן לפי FY ‏(t, t-1 ו־t-2 לנכסים בתחילת השנה), `ProceedsFromIssuanceOfCommonStock` ל־EQ_OFFER, וחוב לטווח ארוך בנפרד מ־`debt` ל־ΔLEVER.
- **backend: קירובים שלא אומתו כשקולים למקור.** ‏`op` במקום EBIT, ‏`ni` במקום "before extraordinary items", ו־`da` במקום depreciation בלבד. ‏`da` כולל amortization (ltFacts.ts, הערה מעל `da`). ‏Altman כתב ש־"tangible assets, not including intangibles, are used" ([A02], ‏X1). ‏`Assets` ב־TTT כולל מוניטין.
- **site ו־research:** ‏F נבנה ונבדק רק על חמישון ה־BM הגבוה ([P], ‏§3.1). בבנקים ובביטוח לא נמצאה החרגה מפורשת אצל Piotroski (לא אומת). ההצעה של TTT היא לא להפעיל עליהם, אבל זו החלטה של ירין ולא כלל מהמאמר.
- **research:** ‏Z נמוך משלים את `E[V] = (1−p) × FV` שכבר הוצע (little-book.md, "9. Declining companies"). ‏F ו־M משלימים את S10 (‏OCF/NI) ואת S13 (מגמות) של לקס (method.md, "א.5"). לא סותרים אותם. ההחלטה על שילוב היא של ירין.

## מלכודות נפוצות
- להפעיל F על כל המניות. הוא נבדק רק בחמישון ה־BM הגבוה ([P], ‏§3.1).
- לקרוא ציון 8–9 כהבטחה. התוצאה במאמר היא ממוצע של תיק במדגם 1976–1996, ולא תחזית למניה בודדת ([P], Table 3).

## להרחבה
- [method.md](../lax/method.md): "א.5"
- [earnings-quality.md](earnings-quality.md)
- [altman-z.md](altman-z.md), ‏[beneish-m.md](beneish-m.md)

## מקורות
כל המקורות נקראו ב־15.12.2026.
- [P] Piotroski, "Value Investing: The Use of Historical Financial Statement Information to Separate Winners from Losers". זו גרסת Selected Paper 84 של University of Chicago GSB מינואר 2002, הדפסה מחודשת של JAR 38 (2000, supplement), ‏1–41. את גרסת ה־JAR עצמה לא קראתי. https://tevgeniou.github.io/EquityRiskFactors/bibliography/ValueInvestingReview.pdf
