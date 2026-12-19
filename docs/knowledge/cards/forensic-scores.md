# ציונים פורנזיים (Piotroski F-Score, Altman Z-Score, Beneish M-Score)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס, עם קיצור לכל אחד: [P], ‏[A02], ‏[A16], ‏[A17], ‏[B13], ‏[B99].

**כרטיס נפרד לכל ציון:** [piotroski-f.md](piotroski-f.md), ‏[altman-z.md](altman-z.md), ‏[beneish-m.md](beneish-m.md). הכרטיס הזה הוא הסקירה המשותפת ומיפוי הנתונים.

## בשורה אחת
שלושה ציונים שמחושבים רק מהדוחות. ‏F בודק אם חברת ערך מתחזקת, ‏Z בודק סיכון לפשיטת רגל, ו־M בודק סיכון לניפוח רווחים. כל אחד נבנה על מדגם מסוים, ומחוץ למדגם הזה הוא פחות אמין.

## העיקר
- **F (Piotroski):** המטרה הייתה להפריד בין "מנצחות" ל"מפסידות" בתוך מניות עם book-to-market גבוה, כלומר החמישון העליון של BM ב־Compustat. המדגם: ‏14,043 תצפיות בשנים 1976–1996 ([P], ‏§3.1). התשואה נמדדת מתחילת החודש החמישי אחרי סוף שנת הכספים ([P], ‏§3.2).
  - התוצאה: תיק של ציון 8–9 הניב תשואה מתואמת שוק של 13.4% בשנה. תיק של 0–1 הניב ‎−9.6%. הפער ביניהם 23.0%, והפער של 8–9 מול כל מניות ה־BM הגבוה 7.5% ([P], ‏Table 3 Panel A).
  - **מגבלות שהמחבר כתב:** התועלת מרוכזת בחברות קטנות ובינוניות, בחברות עם מחזור מסחר נמוך ובחברות בלי כיסוי אנליסטים. בחברות הגדולות ההבחנה חלשה ([P], ‏§4.3, ‏§8). המחבר מציין סיכון ל־data snooping ([P], ‏§8), וכותב שהמעבר לסימנים בינאריים עלול לאבד מידע ושהבחירה יכולה להיראות ad hoc ([P], ‏§2.3.4).
  - **בנקים:** בטקסט שחולץ לא מצאתי החרגה מפורשת של חברות פיננסיות. לא אומת.
- **Z (Altman):** נבנה ב־1968 בשיטת multiple discriminant analysis. המדגם: ‏66 חברות ייצור, 33 שהגישו בקשה לפשיטת רגל בשנים 1946–1965 ו־33 שלא, מזווגות לפי ענף וגודל. הנכסים שלהן היו בין 1 ל־25 מיליון דולר. הנתונים נלקחו מהדוח השנתי האחרון לפני פשיטת הרגל ([A02], §5). ה־22 יחסים צומצמו ל־5, ו־Altman כותב שאין טענה שהפונקציה אופטימלית ([A02], §5).
  - **מגבלות שהמחבר כתב:** המודל המקורי מיועד לחברות נסחרות. החלפת שווי השוק בשווי בספרים "ad hoc" אינה תקפה, וצריך לאמוד מחדש ([A02], §6–7). ‏X5 רגיש לענף ([A02], §9). מודל ייעודי לענף עדיף ([A02], §9). שגיאת Type II עלתה: עד 25% מהחברות נמצאות מתחת ל־1.81 ([A02], §5).
  - **בנקים:** במקורות שקראתי Altman לא כותב במפורש "לא לבנקים". המודל נבנה על חברות ייצור, ו־Z'' נועד לחברות שאינן יצרניות ([A02], §9). מחקר 2017 בדק חברות לא פיננסיות בלבד ([A17]).
  - **מחקר אחר כך:** הבדיקות של Altman עצמו (שנה לפני הכישלון, בסף 2.675): ‏82% במדגם 1969–1975, ‏85% במדגם 1976–1995 ו־94% במדגם 1997–1999 ([A02], Figure 3). מחקר 2017 בדק 31 מדינות באירופה ועוד 3 מחוצה לה. הדיוק היה בערך 0.75, ועלה מעל 0.90 באמידה לכל מדינה. את התקציר בלבד קראתי ([A17]).
- **M (Beneish):** מודל probit שאומד את ההסתברות שחברה מנפחת רווחים. המדגם: ‏74 חברות שניפחו רווחים, מול 2,332 חברות ביקורת מאותו ענף, בשנים 1982–1992 ([B13], ‏Table A1). האמידה נעשתה על 1982–1988, וה־holdout על 1989–1992 ([B13], הפרק על מודל Beneish 1999a). לפי התקציר, המודל מזהה בערך מחצית מהמניפולטורים לפני הגילוי, ואת התוצאה צריך לבדוק ידנית ([B99]).
  - **מגבלה שנכתבה:** "financial firms (to which the model does not apply)" ([B13], ‏Appendix B). ‏Beneish הוא אחד המחברים.
  - **מחקר אחר כך** ([B13], ‏1993–2010, בלי SIC ‏6000–6899): חברות מעל הסף הניבו בשנה שאחרי תשואה מתואמת גודל של ‎−7.5%. השאר הניבו ‎+2.4%, פער של 9.9 נקודות. בדיקה מחוץ למדגם: המודל סימן 12 מ־17 מקרי הונאה מפורסמים בשנים 1998–2002 (71%).
  - **F אחרי 2000:** לא נלמד.

## נוסחאות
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
**Z-Score** ([A02], Figure 2; ‏[A16], שקפים 11–12, 30–31). ‏X1 = (current assets − current liabilities)/TA, ‏X2 = retained earnings/TA, ‏X3 = EBIT/TA, ‏X4 = market value of equity/total liabilities, ‏X5 = sales/TA.
```
Z   = 1.2X1 + 1.4X2 + 3.3X3 + 0.6X4 + 1.0X5     safe > 2.99 | grey 1.8–2.99 | distress < 1.80
      (in percent: .012X1 + .014X2 + .033X3 + .006X4 + .999X5, [A16] slide 11; single cutoff 2.675, [A02])
Z'  = 0.717X1 + 0.847X2 + 3.107X3 + 0.420X4 + 0.998X5   (X4 = book equity / TL; private companies)
                                                safe > 2.90 | grey 1.23–2.90 | distress < 1.23
Z'' = 6.56X1 + 3.26X2 + 6.72X3 + 1.05X4          (no X5; X4 = book equity / TL; non-manufacturers)
      distress < 1.10 ([A02] §9). With a constant of +3.25 (EM Score): safe > 5.85 | grey 4.35–5.85 | distress < 4.35 ([A16] slide 31)
```
חשבון שלי, לא מהמקור: בלי הקבוע של 3.25 הסף העליון של Z'' יוצא 2.60, והתחתון 1.10. התחתון תואם את [A02].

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
- **backend: חסר.** מצאתי את התגים האלה ב־us-gaap אצל AAPL ב־SEC companyconcept ב־15.12.2026. כמה מגישים מדווחים עליהם לא נבדק.
  - `RetainedEarningsAccumulatedDeficit`, ל־X2 של Z.
  - `AccountsReceivableNetCurrent`, ל־DSRI.
  - `PropertyPlantAndEquipmentNet`, ל־AQI ול־DEPI.
  - `SellingGeneralAndAdministrativeExpense`, ל־SGAI.
  - `ProceedsFromIssuanceOfCommonStock`, ל־EQ_OFFER.
  - `LongTermDebtNoncurrent` כבר בשרשרת, אבל רק בתוך `debt`, שמחבר גם חוב קצר ו־CP. ‏Piotroski ו־Beneish צריכים רק LTD.
  - `IncomeLossFromContinuingOperations` לא קיים אצל AAPL.
- **backend: קירובים שלא אומתו כשקולים למקור.** ‏`op` במקום EBIT, ‏`ni` במקום "before extraordinary items", ו־`da` במקום depreciation בלבד. ‏`da` כולל amortization (ltFacts.ts, הערה מעל `da`). ‏Altman כתב ש־"tangible assets, not including intangibles, are used" ([A02], ‏X1). ‏`Assets` ב־TTT כולל מוניטין.
- **backend ו־site: לא להפעיל על בנקים וביטוח.** יש לזה מקור מפורש ב־M ([B13]). ב־Z, ‏Z'' מתאים יותר לחברה שאינה יצרנית ([A02], §9). ‏F נבנה רק על מניות BM גבוה ([P], ‏§3.1).
- **research:** ‏Z נמוך משלים את `E[V] = (1−p) × FV` שכבר הוצע (little-book.md, "9. Declining companies"). ‏F ו־M משלימים את S10 (‏OCF/NI) ואת S13 (מגמות) של לקס (method.md, "א.5"). לא סותרים אותם. ההחלטה על שילוב היא של ירין.

## מלכודות נפוצות
- להפעיל F על כל המניות. הוא נבדק רק בחמישון ה־BM הגבוה ([P], ‏§3.1).
- לערבב ספים: 1.81/2.99 שייכים ל־Z, ‏1.23/2.90 ל־Z', ו־1.10 ל־Z'' ([A02]; ‏[A16]).
- להכניס X1–X4 באחוזים לנוסחה של 1.2/1.4 ([A16], שקף 11).
- להחליף ב־Z את שווי השוק בשווי בספרים בלי לעבור ל־Z' ([A02], §6).
- להתייחס ל־M כהוכחה. התוצאה מחייבת בדיקה ידנית ([B99]).

## מספרים עדכניים
אין. מספרים היסטוריים עם תאריך: ממוצע Z לפי דירוג S&P בשנים 1995–1999. ‏AAA ‏5.02, ‏BBB ‏2.78, ‏B ‏1.67, ‏CCC ‏0.95 ([A02], Figure 4).

## להרחבה
- [statistics.md](../damodaran/statistics.md): "6A: Probabilities & Decision Trees in Finance" (Altman Z לפי Damodaran)
- [little-book.md](../damodaran/little-book.md): "9. Declining companies"
- [valuation.md](../damodaran/valuation.md): "שיעור 13"
- [method.md](../lax/method.md): "א.5"
- [earnings-quality.md](earnings-quality.md), ‏[company-types.md](company-types.md)

## מקורות
כל המקורות נקראו ב־15.12.2026.
- [P] Piotroski, "Value Investing: The Use of Historical Financial Statement Information to Separate Winners from Losers". זו גרסת Selected Paper 84 של University of Chicago GSB מינואר 2002, הדפסה מחודשת של JAR 38 (2000, supplement), ‏1–41. את גרסת ה־JAR עצמה לא קראתי. https://tevgeniou.github.io/EquityRiskFactors/bibliography/ValueInvestingReview.pdf
- [A02] Altman, "Corporate Distress Prediction Models in a Turbulent Economic and Basel II Environment", ‏NYU Stern, ספטמבר 2002. https://archive.nyu.edu/bitstream/2451/26496/2/02-52.pdf. את מאמר 1968 המקורי (JF) לא קראתי. הפרטים עליו לקוחים מהסיכום של Altman עצמו.
- [A16] Altman, "Evolution of bankruptcy prediction models", שקפים, ‏Warsaw School of Economics, ‏14.4.2016. https://ssl-www.sgh.waw.pl/sites/sgh.waw.pl/files/2022-01/eward-altman-lecture-series-2016-edward-altman-evolution-of-bankruptcy-prediction-models-prezentacja.pdf
- [A17] Altman, Iwanicz-Drozdowska, Laitinen, Suvas (2017), ‏JIFMA 28(2). תקציר בלבד: https://international.vlex.com/vid/financial-distress-prediction-in-855618057
- [B13] Beneish, Lee, Nichols, "Earnings Manipulation and Expected Returns", ‏FAJ 69(2), 2013. **מקור משני** למודל של 1999, ו־Beneish מחבר בו. https://bpb-us-w2.wpmucdn.com/sites.udel.edu/dist/a/855/files/2020/07/Earnings-Manipulation-and-Expected-Returns.pdf
- [B99] Beneish, "The Detection of Earnings Manipulation", ‏FAJ 55(5), 1999. תקציר בלבד, כי הטקסט המלא מיועד לחברים: https://rpc.cfainstitute.org/research/financial-analysts-journal/1999/the-detection-of-earnings-manipulation
- קוד, קריאה בלבד: `apps/web/src/lib/ltFacts.ts`, ‏`supabase/functions/_shared/scan/ltFacts.ts`.
