# Beneish M-Score
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. פוצל מ־[forensic-scores.md](forensic-scores.md), שבו המיפוי המלא ל־ltFacts. המקורות בסוף הכרטיס: [B13], [B99].

## בשורה אחת
מודל probit עם שמונה משתנים, שאומד את הסיכוי שחברה מנפחת רווחים. ‏M מעל ‎−1.78 הוא סימן לבדיקה ידנית. זו לא הוכחה.

## העיקר
- **M (Beneish):** מודל probit שאומד את ההסתברות שחברה מנפחת רווחים. המדגם: ‏74 חברות שניפחו רווחים, מול 2,332 חברות ביקורת מאותו ענף, בשנים 1982–1992 ([B13], ‏Table A1). האמידה נעשתה על 1982–1988, וה־holdout על 1989–1992 ([B13], הפרק על מודל Beneish 1999a). לפי התקציר, המודל מזהה בערך מחצית מהמניפולטורים לפני הגילוי, ואת התוצאה צריך לבדוק ידנית ([B99]).
  - **מגבלה שנכתבה:** "financial firms (to which the model does not apply)" ([B13], ‏Appendix B). ‏Beneish הוא אחד המחברים.
  - **מחקר אחר כך** ([B13], ‏1993–2010, בלי SIC ‏6000–6899): חברות מעל הסף הניבו בשנה שאחרי תשואה מתואמת גודל של ‎−7.5%. השאר הניבו ‎+2.4%, פער של 9.9 נקודות. בדיקה מחוץ למדגם: המודל סימן 12 מ־17 מקרי הונאה מפורסמים בשנים 1998–2002 (71%).

## נוסחה, ספים ופירוש
**M-Score** ([B13], ‏Appendix B ו־Exhibit A1, על פי Beneish 1999, ‏Table 3).
```
M = −4.84 + 0.920·DSRI + 0.528·GMI + 0.404·AQI + 0.892·SGI + 0.115·DEPI − 0.172·SGAI + 4.679·Accruals − 0.327·LEVI
DSRI = (receivables/sales)_t / (receivables/sales)_t-1
GMI  = gross margin_t-1 / gross margin_t
AQI  = [1 − (PPE + current assets)/TA]_t / [same]_t-1
SGI  = sales_t / sales_t-1
DEPI = depreciation rate_t-1 / depreciation rate_t   (rate = depreciation ÷ depreciable base)
SGAI = (SG&A/sales)_t / (SG&A/sales)_t-1
Accruals = (income before extraordinary items − CFO) / average TA   (the version in [B13])
LEVI = [(LTD + current liabilities)/TA]_t / [same]_t-1
Flag: M > −1.78
```
- הסף ‎−1.78 מתאים ליחס עלויות בין Type I ל־Type II של 20:1 עד 30:1. בסף הזה סומנו כ־13% מחברות ה־holdout, ובתוכן כמחצית מהמניפולטורים ([B13], על פי 1999, ‏Table 5).
- **‎−2.22 לא אומת.** הוא לא מופיע בשום מקור שקראתי.
- **Accruals:** במקור משנת 1999 חושב מהמאזן. ‏[B13] עבר ל־CFO. ההגדרה המדויקת משנת 1999 לא אומתה.
- **DEPI:** הנוסחה המלאה של ה־depreciation rate לא חולצה מה־PDF. לא אומת.
- **מובהקות ב־100 אמידות חוזרות:** ‏DSRI ו־SGI ב־100, ‏Accruals ב־95, ‏GMI ו־AQI ב־84. ‏DEPI רק ב־18, ‏SGAI ב־12 ו־LEVI ב־2 ([B13], ‏Exhibit A1 notes).

## מה זה אומר ל־TTT
מידע בלבד. נקרא בקוד ב־15.12.2026, קריאה בלבד: `apps/web/src/lib/ltFacts.ts`. הקובץ `supabase/functions/_shared/scan/ltFacts.ts` זהה לו, חוץ משורת import.
- **backend: יישור לשנת כספים.** ‏`bal` הוא ה־instant האחרון של Assets, וזה יכול להיות רבעון. ‏`balPrev` מכיל רק `assets`, `liab`, `debt` ו־`equity`. ‏F ו־M צריכים מאזן בסוף FY t, ‏FY t-1 ובחלק מהרכיבים גם FY t-2 ("total assets at the beginning of the year" ב־t-1). את זה ltFacts לא שומר. ‏`fy[]` שומר רק `equity` לכל שנה.
- **backend: נאסף.** ‏`rev`, ‏`gp` (או rev−cogs), ‏`op`, ‏`ni`, ‏`ocf` ו־`da` לכל FY. ‏`assetsCur`, ‏`liabCur`, ‏`liab`, ‏`equity` ו־`assets` רק ב־`bal`. ‏`shares` קיים, אבל המחיר לשווי השוק ב־X4 לא נמצא ב־ltFacts ולא נבדק.
- **backend: חסר ל־M:** מאזן לפי FY ‏(t ו־t-1), ‏`AccountsReceivableNetCurrent` ‏(DSRI), ‏`PropertyPlantAndEquipmentNet` ‏(AQI ו־DEPI), ‏`SellingGeneralAndAdministrativeExpense` ‏(SGAI), וחוב לטווח ארוך בנפרד (LEVI).
- **backend: קירובים שלא אומתו כשקולים למקור.** ‏`op` במקום EBIT, ‏`ni` במקום "before extraordinary items", ו־`da` במקום depreciation בלבד. ‏`da` כולל amortization (ltFacts.ts, הערה מעל `da`). ‏Altman כתב ש־"tangible assets, not including intangibles, are used" ([A02], ‏X1). ‏`Assets` ב־TTT כולל מוניטין.
- **backend ו־site:** לא להפעיל על חברות פיננסיות. יש לזה מקור מפורש ([B13], ‏Appendix B).
- **research:** משלים את S10 (‏OCF/NI) ואת S13 (מגמות) של לקס (method.md, "א.5"), ולא סותר אותם. מידע בלבד, וההחלטה של ירין.

## מלכודות נפוצות
- להתייחס ל־M כהוכחה. התוצאה מחייבת בדיקה ידנית ([B99]).
- לשנות את הסף ל־‎−2.22 בלי מקור. הסף הזה לא אומת.

## להרחבה
- [earnings-quality.md](earnings-quality.md)
- [method.md](../lax/method.md): "א.5"
- [piotroski-f.md](piotroski-f.md), ‏[altman-z.md](altman-z.md)

## אימות מול המקור (15.12.2026)
- **Beneish 1999, טקסט מלא:** לא נקרא. ב־CFA ובפרסום של Taylor & Francis הוא זמין רק עם מנוי. העותק ב־calctopia החזיר שגיאה 403, והדף של המחבר באוניברסיטת אינדיאנה לא נמצא. בעותקים ב־Scribd לא השתמשתי, כי לא ברור אם הם מורשים.
- **המקדמים והסף ‎−1.78:** מקורם עדיין [B13]. זה מאמר של 2013 ש־Beneish הוא אחד מכותביו, והוא מצטט את Table 3 ו־Table 5 של 1999. לכן זו ראיה משנית טובה, אבל לא אימות מול המקור.
- **‎−2.22, ‏DEPI ו־Accruals כפי שהוגדרו ב־1999:** לא אומתו.
- **מה צריך כדי לסגור את זה:** גישה לטקסט המלא דרך ספרייה או מנוי של ירין, או אישור של ירין להשתמש בעותק שאינו של המחבר. עד אז, ‏backend יכול לעבוד עם הסף ‎−1.78 לפי [B13], ולא עם ‎−2.22.

## מקורות
כל המקורות נקראו ב־15.12.2026.
- [B13] Beneish, Lee, Nichols, "Earnings Manipulation and Expected Returns", ‏FAJ 69(2), 2013. **מקור משני** למודל של 1999, ו־Beneish מחבר בו. https://bpb-us-w2.wpmucdn.com/sites.udel.edu/dist/a/855/files/2020/07/Earnings-Manipulation-and-Expected-Returns.pdf
- [B99] Beneish, "The Detection of Earnings Manipulation", ‏FAJ 55(5), 1999. תקציר בלבד, כי הטקסט המלא מיועד לחברים: https://rpc.cfainstitute.org/research/financial-analysts-journal/1999/the-detection-of-earnings-manipulation
