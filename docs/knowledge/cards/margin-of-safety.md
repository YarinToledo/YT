# מרווח ביטחון (Margin of Safety, MOS)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס.

## בשורה אחת
מרווח ביטחון הוא הפער בין השווי המחושב למחיר. אצל לקס הוא סף קבוע של 40%. ‏Damodaran מקבל את הרעיון, אבל לא כמספר אחיד.

## העיקר
- אצל לקס: מרווח של 40% לפחות הוא בדיקת חובה (G2), ו־50% רצוי (method.md, "א.3 בדיקות חובה").
- MOS לא חינמי: הוא מוריד טעויות של קנייה שגויה ומעלה טעויות של פספוס (blog.md, "11. The Margin of Safety"; vs-lax.md, "א.1 בדיקות חובה", G2).
- MOS צריך לרדת ככל שהתיק מפוזר. ב־3–5 מניות הוא צריך להיות גבוה בהרבה מאשר ב־15–25 (blog.md, "11. The Margin of Safety").
- ארבעה דברים קובעים אותו: אי־הוודאות בשווי, מקור אי־הוודאות, האמון ביעילות השוק, ו־catalyst (blog.md, "11. The Margin of Safety").
- **שמרנות כפולה:** הקטנת g או PE, ‏r של 10% ועוד MOS של 40% סופרים את אותו סיכון כמה פעמים. "Keep it in one place" (tools.md, "From First Principles to Valuation Models"; blog.md, "Discount Rate Myth 4").
- MOS הוא לא תחליף להערכת סיכון. מסננים שמבוססים עליו נוטים לבחור value traps (vs-lax.md, "א.1 בדיקות חובה", G2).
- **טווח במקום מספר אחד:** 3 תרחישים או Monte Carlo על g ועל PE, ונקודת קנייה מתוך ההתפלגות (vs-lax.md, "א.1 בדיקות חובה", G2; tools.md, "From First Principles to Valuation Models").

## נוסחאות
```
מרווח = FV ÷ מחיר − 1                                     (method.md, "א.4")
ערך צפוי עם סיכון כישלון = FV × (1 − p) + ערך בכישלון × p   (valuation.md, "שיעור 13")
```

## מה זה אומר ל־TTT
- **סתירה, ההחלטה של ירין:** לקס: 40% קבוע לכל מניה (`minMarginPct: 40` ב־`ltCriteria.ts`). ‏Damodaran: ‏MOS שתלוי בפיזור ובאי־ודאות (vs-lax.md, "סתירות עיקריות", 7).
- **research, site:** להציג MOS "מותאם" כמידע ליד הכלל: לפי מספר המניות בתיק, סוג הסיכון ו־catalyst. הכלל של לקס נשאר הכלל. מידע בלבד (blog.md, "11. The Margin of Safety", הצעה 1).
- **site, backend:** ביומן, למדוד אחוז מזומן לאורך זמן ותשואה מול תיק ETF. מידע בלבד (blog.md, "11. The Margin of Safety", הצעה 2).
- **site:** להציג ליד המרווח את ההנחות שהכי משפיעות עליו (vs-lax.md, "א.1 בדיקות חובה", G2).
- **research:** בחברה עם סיכון בדיד (חוב גבוה, רגולציה), לכתוב הסתברות לכישלון במקום להסתמך על ה־40% (blog.md, "Discount Rate Myth 4").

## מלכודות נפוצות
- מרווח גדול שבא מ־g או מ־PE מנופחים, ולא ממחיר זול (vs-lax.md, "א.1 בדיקות חובה", G2).
- לחשוב ש־MOS מכסה על הערכה מרושלת (blog.md, "11. The Margin of Safety").
- בחברה בדעיכה, MOS לא מספיק. צריך g שלילי והסתברות לכישלון (vs-lax.md, "א.1 בדיקות חובה", G2).
- לספור את אותה התאמה גם בשיעור ההיוון וגם בדיסקאונט (valuation.md, "שיעור 13").

## מספרים עדכניים
אין נתון שוק. נתונים להמחשה:
- מבחן התיק של Damodaran: אם התיק באופן קבוע עם 30–50% מזומן, ולא מכה תיק פסיבי, התהליך לא עובד (blog.md, "11. The Margin of Safety", כנראה 2015–2016).
- בסימולציה להמחשה, גם עם MOS של 40%, ב־12% מהריצות השווי יצא נמוך ממחיר הקנייה (vs-lax.md, "א.1 בדיקות חובה", G2, לפי statistics.md ST-6B).
- נקודת קנייה מהתפלגות: Damodaran שם limit buy באחוזון ה־40 על 6 מניות FAANG (tools.md, "From First Principles...", הרצאה מ־10.3.2022). ב־blog.md מוזכר גם אחוזון 25 ("תובנות: חלק ג'", 5).


## Mauboussin מוסיף (נלמד 15.12.2026, [summary.md](../mauboussin/summary.md))
מידע בלבד.
- **MOS ביחס ל־expected value** של כמה תרחישים, ולא ביחס לנקודה אחת (The Importance of Expectations, ‏21.8.2012).
- **ביטחון יתר:** התרחישים צריכים להיות רחבים בערך פי 2 מהתחזיות (Base Rate Book, ‏2016).

## להרחבה
- [blog.md](../damodaran/blog.md)
- [tools.md](../damodaran/tools.md)
- [valuation.md](../damodaran/valuation.md)
- [vs-lax.md](../damodaran/vs-lax.md)
- [method.md](../lax/method.md)

## מקורות
- blog.md: "11. The Margin of Safety", "Discount Rate Myth 4", "תובנות: חלק ג'" (נכתב 14.12.2026).
- tools.md: "From First Principles to Valuation Models".
- valuation.md: "שיעור 13".
- vs-lax.md: "א.1 בדיקות חובה", "סתירות עיקריות". ‏method.md: "א.3 בדיקות חובה", "א.4".
- קוד, קריאה בלבד ב־15.12.2026: `apps/web/src/lib/ltCriteria.ts`.
