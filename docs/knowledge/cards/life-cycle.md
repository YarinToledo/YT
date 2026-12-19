# מחזור החיים של חברה (Corporate Life Cycle)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס.

## בשורה אחת
לכל חברה יש שלב: start-up, ‏young growth, ‏high growth, ‏mature growth, ‏mature stable או decline. כל כלל סינון ומחשבון תקף רק בחלק מהשלבים (life-cycle.md, "מה הקורס מוסיף ל־TTT, בקצרה").

## העיקר
- **מודדים את השלב לפי מדדים תפעוליים, לא לפי סקטור.** טבלת Ch3 שקף 7: צמיחת הכנסות, מרווח תפעולי, reinvestment ו־FCF. "טכנולוגיה = צמיחה" כבר לא עובד (life-cycle.md, "3. Measures and Determinants").
- **מה בודקים בכל שלב** (אותו מקור, ו־"8. Dividends across the Life Cycle"):
  - Start-up / young: הפסד צפוי, FCF שלילי, SBC ודילול. בודקים unit economics ואת הוצאות הצמיחה.
  - High growth: האם ההפסד מצטמצם (scaling).
  - Mature growth: מרווח חיובי ועולה, FCF צומח מהר מהרווח, מתחילים buybacks.
  - Mature stable: moats, יציבות, ‏debt capacity בשיא.
  - Decline: הכנסות קופאות, מרווח יורד, FCFE גבוה מה־NI (מכירת נכסים).
- **ירידה מול "שנה רעה":** בודקים מגמה של 5–10 שנים, אם הירידה מקרו־מחזורית, ועומס חוב (life-cycle.md, "2. The Corporate Life Cycle - Basics", שקף 20).
- **FCFE/NI הוא מדד לשלב:** נמוך בצמיחה, קרוב ל־1 בבגרות, גבוה מ־1 בדעיכה (life-cycle.md, "8. Dividends across the Life Cycle").
- **המכפיל המתאים משתנה לפי שלב:** מ־TAM ומשתמשים בהתחלה, דרך PEG או forward PE ב־mature growth, ועד P/B בדעיכה (life-cycle.md, "9. Valuation and Pricing 101").
- **סימני value trap:** הכנסות שצומחות מתחת לאינפלציה, מרווח יורד, ודיבידנד או buybacks מעל הרווח או בלי ירידה בחוב (life-cycle.md, "תובנות מחלק ב'", סעיף 4).

## נוסחאות
- `FCFE = NI − (CapEx − D&A) − ΔNWC + (חוב חדש − החזר חוב)` (life-cycle.md, "8. Dividends across the Life Cycle").
- בחברה יורדת: `E[Value] = (1 − p_fail) × Going concern + p_fail × Distress value` (little-book.md, "9. Declining companies").

## מה זה אומר ל־TTT
(מידע בלבד)
- **research, ‏site:** המסננים של לקס (רווח חיובי, OCF/NI, חוב נמוך, מגמות של 5 שנים, buybacks) בוחרים בפועל high growth מאוחר עד mature stable. בצמיחה הם פוסלים כמעט הכל. בתחילת ירידה הם עלולים לאשר value trap (vs-lax.md, "עדשת מחזור החיים").
- **site:** המחשבון של לקס מתאים בעיקר ל־mature growth. ב־EPS שלילי הוא לא עובד (vs-lax.md, אותו סעיף).
- **backend:** הקוד כבר מחשב שלב וסימני value trap VT1–VT6 כמידע בלבד, ב־`apps/web/src/lib/ltLifeCycle.ts`. התאמת כל כלל לשלב נמצאת ב־`ltValidity.ts`. הספים שם, למשל צמיחה של 20% ל־high growth ו־8% ל־mature growth, מסומנים בקוד כהנחה (A). Damodaran לא נותן ספים מספריים (הערת הקובץ `ltLifeCycle.ts`).
- **סתירה:** לקס קובע MOS קבוע של 40%. Damodaran אומר שה־MOS צריך להשתנות לפי השלב, ושבחברה יורדת צריך g שלילי והסתברות כישלון (life-cycle.md, "תובנות מחלק ב'", סעיף 2). ההחלטה של ירין.

## מלכודות נפוצות
- לסווג לפי סקטור (life-cycle.md, "3. Measures and Determinants").
- להניח שמרווח שירד יחזור לממוצע כשיש disruption (שם).
- לפסול הערכת שווי כי ה־TV גדול. בחברה צעירה הוא 90%–120% מהשווי (life-cycle.md, "9. Valuation and Pricing 101").
- לשפוט חברה צעירה לפי מה שהיא מחזירה לבעלי המניות (life-cycle.md, "8. Dividends across the Life Cycle").

## מספרים עדכניים
- נתוני דצילי גיל (2021, life-cycle.md, "8. Dividends across the Life Cycle"): כ־73% מהצעירות מפסידות, מול פחות מ־9% מהוותיקות. ל־76% מהצעירות FCFE שלילי, מול 27% מהוותיקות.
- אין נתון מ־2026.

## להרחבה
- [../damodaran/life-cycle.md](../damodaran/life-cycle.md)
- [../damodaran/little-book.md](../damodaran/little-book.md), פרקים 7–9
- [../damodaran/vs-lax.md](../damodaran/vs-lax.md), "עדשת מחזור החיים"
- [../lax/method.md](../lax/method.md), א.5

## מקורות
- `damodaran/life-cycle.md`: Ch2, ‏Ch3, ‏Ch8, ‏Ch9, ‏"תובנות מחלק ב'". נקרא ב־15.12.2026.
- `damodaran/little-book.md`: פרק 9.
- `damodaran/vs-lax.md`: "עדשת מחזור החיים".
- קוד, בקריאה בלבד: `apps/web/src/lib/ltLifeCycle.ts`, ‏`ltValidity.ts`, נקרא ב־15.12.2026.
