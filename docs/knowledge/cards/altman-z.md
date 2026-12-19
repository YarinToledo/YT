# Altman Z-Score (Z, Z', Z'')
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. פוצל מ־[forensic-scores.md](forensic-scores.md), שבו המיפוי המלא ל־ltFacts. המקורות בסוף הכרטיס: [A02], [A16], [A17].

## בשורה אחת
ציון לסיכון לפשיטת רגל מחמישה יחסים פיננסיים. ‏Z המקורי נבנה לחברות ייצור נסחרות. ‏Z' מיועד לחברות פרטיות, ו־Z'' לחברות שאינן יצרניות.

## העיקר
- **Z (Altman):** נבנה ב־1968 בשיטת multiple discriminant analysis. המדגם: ‏66 חברות ייצור, 33 שהגישו בקשה לפשיטת רגל בשנים 1946–1965 ו־33 שלא, מזווגות לפי ענף וגודל. הנכסים שלהן היו בין 1 ל־25 מיליון דולר. הנתונים נלקחו מהדוח השנתי האחרון לפני פשיטת הרגל ([A02], §5). ה־22 יחסים צומצמו ל־5, ו־Altman כותב שאין טענה שהפונקציה אופטימלית ([A02], §5).
  - **מגבלות שהמחבר כתב:** המודל המקורי מיועד לחברות נסחרות. החלפת שווי השוק בשווי בספרים "ad hoc" אינה תקפה, וצריך לאמוד מחדש ([A02], §6–7). ‏X5 רגיש לענף ([A02], §9). מודל ייעודי לענף עדיף ([A02], §9). שגיאת Type II עלתה: עד 25% מהחברות נמצאות מתחת ל־1.81 ([A02], §5).
  - **בנקים:** במקורות שקראתי Altman לא כותב במפורש "לא לבנקים". המודל נבנה על חברות ייצור, ו־Z'' נועד לחברות שאינן יצרניות ([A02], §9). מחקר 2017 בדק חברות לא פיננסיות בלבד ([A17]).
  - **מחקר אחר כך:** הבדיקות של Altman עצמו (שנה לפני הכישלון, בסף 2.675): ‏82% במדגם 1969–1975, ‏85% במדגם 1976–1995 ו־94% במדגם 1997–1999 ([A02], Figure 3). מחקר 2017 בדק 31 מדינות באירופה ועוד 3 מחוצה לה. הדיוק היה בערך 0.75, ועלה מעל 0.90 באמידה לכל מדינה. את התקציר בלבד קראתי ([A17]).

## נוסחה, ספים ופירוש
**Z-Score** ([A02], Figure 2; ‏[A16], שקפים 11–12, 30–31). ‏X1 = (current assets − current liabilities)/TA, ‏X2 = retained earnings/TA, ‏X3 = EBIT/TA, ‏X4 = market value of equity/total liabilities, ‏X5 = sales/TA.
```
Z   = 1.2X1 + 1.4X2 + 3.3X3 + 0.6X4 + 1.0X5     safe > 2.99 | grey 1.81–2.99 | distress < 1.81
      (in percent: .012X1 + .014X2 + .033X3 + .006X4 + .999X5, [A16] slide 11; single cutoff 2.675, [A02])
Z'  = 0.717X1 + 0.847X2 + 3.107X3 + 0.420X4 + 0.998X5   (X4 = book equity / TL; private companies)
                                                safe > 2.90 | grey 1.23–2.90 | distress < 1.23
Z'' = 6.56X1 + 3.26X2 + 6.72X3 + 1.05X4          (no X5; X4 = book equity / TL; non-manufacturers)
      distress < 1.10 ([A02] §9). With a constant of +3.25 (EM Score): safe > 5.85 | grey 4.35–5.85 | distress < 4.35 ([A16] slide 31)
```
חשבון שלי, לא מהמקור: בלי הקבוע של 3.25 הסף העליון של Z'' יוצא 2.60, והתחתון 1.10. התחתון תואם את [A02].

## מה זה אומר ל־TTT
מידע בלבד. נקרא בקוד ב־15.12.2026, קריאה בלבד: `apps/web/src/lib/ltFacts.ts`. הקובץ `supabase/functions/_shared/scan/ltFacts.ts` זהה לו, חוץ משורת import.
- **backend: יישור לשנת כספים.** ‏`bal` הוא ה־instant האחרון של Assets, וזה יכול להיות רבעון. ‏`balPrev` מכיל רק `assets`, `liab`, `debt` ו־`equity`. ‏F ו־M צריכים מאזן בסוף FY t, ‏FY t-1 ובחלק מהרכיבים גם FY t-2 ("total assets at the beginning of the year" ב־t-1). את זה ltFacts לא שומר. ‏`fy[]` שומר רק `equity` לכל שנה.
- **backend: נאסף.** ‏`rev`, ‏`gp` (או rev−cogs), ‏`op`, ‏`ni`, ‏`ocf` ו־`da` לכל FY. ‏`assetsCur`, ‏`liabCur`, ‏`liab`, ‏`equity` ו־`assets` רק ב־`bal`. ‏`shares` קיים, אבל המחיר לשווי השוק ב־X4 לא נמצא ב־ltFacts ולא נבדק.
- **backend: חסר ל־Z:** ‏`RetainedEarningsAccumulatedDeficit` ל־X2, ומחיר המניה לשווי השוק ב־X4. המחיר לא נמצא ב־ltFacts.
- **backend: קירובים שלא אומתו כשקולים למקור.** ‏`op` במקום EBIT, ‏`ni` במקום "before extraordinary items", ו־`da` במקום depreciation בלבד. ‏`da` כולל amortization (ltFacts.ts, הערה מעל `da`). ‏Altman כתב ש־"tangible assets, not including intangibles, are used" ([A02], ‏X1). ‏`Assets` ב־TTT כולל מוניטין.
- **site:** להציג את הגרסה שבשימוש, Z, ‏Z' או Z'', יחד עם הספים שלה בלבד. בבנקים ובביטוח לא להציג (המודל נבנה על חברות ייצור, Z'' לא־יצרניות; [A02], §9).
- **research:** ‏Z נמוך משלים את `E[V] = (1−p) × FV` (little-book.md, "9. Declining companies"). מידע בלבד, וההחלטה של ירין.

## מלכודות נפוצות
- לערבב ספים: 1.81/2.99 שייכים ל־Z, ‏1.23/2.90 ל־Z', ו־1.10 ל־Z'' ([A02]; ‏[A16]).
- להכניס X1–X4 באחוזים לנוסחה של 1.2/1.4 ([A16], שקף 11).
- להחליף ב־Z את שווי השוק בשווי בספרים בלי לעבור ל־Z' ([A02], §6).

## להרחבה
- [statistics.md](../damodaran/statistics.md): "6A"
- [little-book.md](../damodaran/little-book.md): "9. Declining companies"
- [company-types.md](company-types.md), ‏[piotroski-f.md](piotroski-f.md), ‏[beneish-m.md](beneish-m.md)

## אימות מול המקור (15.12.2026)
נבדק מול מאמר שני של Altman עצמו, [A02b] (NYU Stern, ‏2002). את הטקסט חילצתי ישירות מה־PDF.
- **Z:** המקדמים 1.2/1.4/3.3/0.6/1.0, וההגדרות של X1–X5 (‏X4 = market value equity / book value of total liabilities). **אומת** ([A02b], ‏Panel B).
- **ספים של Z:** ‏1.81 הוא "the lower bound of the zone-of-ignorance". ‏Altman ממליץ עליו כסף "more realistic" מ־2.675, כי טעות Type II עלתה. הסף 2.675 נתן את הטעות הכוללת הנמוכה ביותר במדגם המקורי. **אומת** ([A02b], §"Testing the Model on Subsequent Distressed Firm's Samples"). את הסף העליון, 2.99, לא מצאתי בטקסט של [A02b]. המקור לו נשאר [A02] ו־[A16].
- **Z':** המקדמים 0.717/0.847/3.107/0.420/0.998. **אומת** ([A02b]). הספים 1.23/2.90 לא מופיעים בטקסט של [A02b]. המקור להם נשאר [A16], שקפים של Altman עצמו.
- **Z'':** המקדמים 6.56/3.26/6.72/1.05, ומצוקה מתחת ל־1.10. **אומת** ([A02b]). שם כתוב גם שהקבוע ‎+3.25 נוסף במודל EM "so as to standardize the scores with a score of zero (0) equated to a D (default) rated bond". הסף העליון 2.60 הוא חשבון שלי ולא מהמקור.
- **המדגם:** ‏66 חברות, 33 בכל קבוצה, חברות ייצור שפשטו רגל בשנים 1946–1965. **אומת** ([A02b], §5).
- **מה לא נקרא:** מאמר 1968 המקורי (JF) ומאמר 2000 (Zscores.pdf). הדף באתר של NYU מחזיר שגיאה 500, והגישה ל־web.archive.org חסומה לכלים שלי.
- **מה זה אומר ל־backend (מידע בלבד):** אפשר להשתמש בספים כפי שהם בכרטיס. להחלטה של ירין: האם להציג גם את 2.675 כסף יחיד, או רק את האזורים 1.81/2.99.

## מקורות
כל המקורות נקראו ב־15.12.2026.
- [A02] Altman, "Corporate Distress Prediction Models in a Turbulent Economic and Basel II Environment", ‏NYU Stern, ספטמבר 2002. https://archive.nyu.edu/bitstream/2451/26496/2/02-52.pdf. את מאמר 1968 המקורי (JF) לא קראתי. הפרטים עליו לקוחים מהסיכום של Altman עצמו.
- [A02b] Altman, "Revisiting Credit Scoring Models in a Basel 2 Environment", ‏NYU Stern WP 02-41, ‏2002. https://archive.nyu.edu/bitstream/2451/26485/2/02-41.pdf. נקרא ב־15.12.2026.
- [A16] Altman, "Evolution of bankruptcy prediction models", שקפים, ‏Warsaw School of Economics, ‏14.4.2016. https://ssl-www.sgh.waw.pl/sites/sgh.waw.pl/files/2022-01/eward-altman-lecture-series-2016-edward-altman-evolution-of-bankruptcy-prediction-models-prezentacja.pdf
- [A17] Altman, Iwanicz-Drozdowska, Laitinen, Suvas (2017), ‏JIFMA 28(2). תקציר בלבד: https://international.vlex.com/vid/financial-distress-prediction-in-855618057
