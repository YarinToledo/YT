# סוגי חברות שהמסננים לא מתאימים להן (Banks, Cyclicals, Distressed, R&D-heavy)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס.

## בשורה אחת
המסננים של לקס בנויים לחברה תעשייתית בוגרת. בבנקים, בחברות מחזוריות, בחברות במצוקה ובחברות עם הרבה R&D, חלק מהם מודדים דבר אחר ממה שנראה (vs-lax.md, "סוגי חברות שהמסננים של לקס לא מתאימים להן").

## העיקר
- **בנקים וביטוח:** החוב הוא חומר הגלם. לכן OCF/NI ‏(S10), יחס שוטף ויחס מהיר (S11, ‏S12), חוב נטו (S9) ו־EV לא אומרים כלום. המשתנה המרכזי הוא ROE ארוך טווח מול k_e (little-book.md, "10. Financial service companies").
- **מחזוריות וסחורות:** EPS של TTM מטעה. בשיא המחזור ה־PE נראה נמוך, וזה בדרך כלל השיא. "מגמה של 5 שנים" יכולה להיות רק המחזור. מנרמלים: מרווח ממוצע × הכנסות נוכחיות (little-book.md, "11. Cyclical and commodity companies").
- **דעיכה ומצוקה:** OCF/NI גבוה יכול לבוא ממכירת נכסים ומשחרור הון חוזר. סיכון הכישלון נכנס כהסתברות נפרדת, ולא דרך שיעור ההיוון (little-book.md, "9. Declining companies").
- **R&D גבוה:** R&D נרשם כהוצאה, ולכן ה־ROC, ה־ROE והמרווח מוטים. ההיוון לא משנה את ה־FCF (little-book.md, "7. Growth companies").
- **חברה במצוקה נראית כמעט תמיד זולה** במכפילים מול חברות בריאות (little-book.md, "9. Declining companies", טעויות נפוצות).

## נוסחאות
(little-book.md, פרקים 9–11)
- בנק, DDM: `g = ROE × (1 − payout)`. בשלב היציב: `payout = 1 − g/ROE`.
- בנק, FCFE: `FCFE = NI − Δ(Tier 1 ratio × RWA)`.
- בנק, P/BV מוצדק: `P/BV = (ROE − g) / (k_e − g)`.
- מצוקה: `E[Value] = (1 − p_fail) × Going concern + p_fail × Distress value`.
- מחזורית: רווח מנורמל = מרווח ממוצע במחזור × ההכנסות האחרונות.

## מה זה אומר ל־TTT
(מידע בלבד)
- **backend:** הקוד כבר מתייג בנק, ביטוח ו־financial-other, ומסמן "מחזורית" אוטומטית (Energy, ‏Materials ותת־ענפים כמו Semiconductors), עם EPS מנורמל שדורש לפחות 3 שנים. כל זה מידע בלבד. הסימון הידני `cyclical` נשאר הקלט היחיד של `riskFlags` (`apps/web/src/lib/ltIndustry.ts`, הערת הקובץ). הרשימות מסומנות כהנחה (A).
- **backend:** בפיננסים, `gm` ו־`cashDebt` לא נכנסים לסטטיסטיקה של הסקטור (`FIN_SKIP` ב־`ltRules.ts`). הבדיקות S9–S12 עצמן עדיין רצות. מידע בלבד.
- **research:** בבנק: ROE ל־5 שנים מול k_e, ‏P/BV מול המוצדק, ו־Tier 1 מול הקבוצה. אם משתמשים במחשבון של לקס, g צריך להיות ROE × retention (little-book.md, "10. Financial service companies").
- **research:** בחברת סחורות: טבלת שווי לפי מחיר הסחורה, ומחיר ה־break-even (little-book.md, "11. Cyclical and commodity companies").
- **סתירה:** לקס מפעיל את אותם מסננים על כל חברה שעוברת את G1. Damodaran אומר שבבנק צריך "walk away" מ־EV/EBITDA, ‏WACC וחוב נטו (little-book.md, פרק 10, טעויות נפוצות). ההחלטה של ירין.

## מלכודות נפוצות
- לקנות בנק בגלל P/BV נמוך בלי לבדוק ROE מול k_e ואת Tier 1 (little-book.md, פרק 10).
- לקנות חברה מחזורית כי ה־PE נמוך (little-book.md, פרק 11).
- לבנות תחזית "כאילו היא בריאה" לחברה במצוקה (little-book.md, פרק 9).
- להשאיר R&D כהוצאה ואז להשוות ROC בין חברות (little-book.md, פרק 7).

## מספרים עדכניים
אין נתון מ־2026. דוגמאות מהמקורות (לא עדכניות):
- Citigroup, מאי 2023: ‏k_e מהשוק 11.67%, ‏P/BV כ־0.5 מול חציון 1.04 בבנקים הגדולים (little-book.md, פרק 10).
- Alphabet: היוון R&D מעלה את המרווח מ־26.5% ל־30% (vs-lax.md, "סוגי חברות...", מתוך LB-7).
- BB&B: יש שתי גרסאות. בספר: הסתברות כישלון 32% ושווי $3.33. בקורס Life Cycle: ‏23.74% ושווי ~$3.23. אלה שני ניתוחים בזמנים שונים (little-book.md, "9. Declining companies").

## להרחבה
- [../damodaran/little-book.md](../damodaran/little-book.md), פרקים 7, 9, 10, 11
- [../damodaran/life-cycle.md](../damodaran/life-cycle.md), שיעור 13
- [../damodaran/vs-lax.md](../damodaran/vs-lax.md)
- [../lax/method.md](../lax/method.md), א.3–א.5

## מקורות
- `damodaran/little-book.md`: פרקים 7, 9, 10, 11. נקרא ב־15.12.2026.
- `damodaran/vs-lax.md`: "סוגי חברות שהמסננים של לקס לא מתאימים להן".
- קוד, בקריאה בלבד: `apps/web/src/lib/ltIndustry.ts`, ‏`ltSector.ts`, ‏`ltRules.ts`, נקרא ב־15.12.2026.
