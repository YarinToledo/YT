# מכפיל יציאה (Exit PE, Terminal Value)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס.

## בשורה אחת
מכפיל היציאה הוא הערך הסופי של המחשבון. לפי Damodaran, כל מכפיל יציאה מניח במובלע r, ‏g לנצח ו־ROE לנצח, וצריך להיות עקבי איתם.

## העיקר
- אצל לקס, PE היציאה הוא האמצע בין המכפיל הנוכחי לעתידי, ויש גרסאות שמרניות של פחות 5 ופחות 10 (method.md, "א.4").
- ערך סופי לפי מכפיל הוא "הכי קל, אבל הופך את ההערכה ל־relative" (valuation.md, "שיעור 9"; blog.md, "Terminal Value Myth 1").
- PE של חברה בצמיחה יציבה נגזר מ־payout, ‏g ו־r. ביציבות payout = 1 − g/ROE, ולכן הצמיחה כבר "משולמת" בהשקעה מחדש (valuation.md, "שיעור 15"; blog.md, "Terminal Value Myth 3").
- ההנחה הגדולה בערך הסופי היא ה־excess return (ROE מעל r), לא g. כש־ROE = r, ל־g אין השפעה על הערך (valuation.md, "שיעור 9"; tools.md, "8. Terminal Value").
- ה־PE של שנה 5 צריך לשקף r של חברה בוגרת. ‏r גבוה לחמש שנים עם מכפיל יציאה שמניח r נמוך הוא לא עקבי (blog.md, "Discount Rate Myth 3").
- כשהריבית עולה, גם PE היציאה העקבי יורד. בדוגמה מ־12.4 ל־10.3 (foundations.md, "תובנות מחלק ב'", 1).

## נוסחאות
```
PE (trailing, יציב) = Payout × (1+g)/(r − g)                     (valuation.md, "שיעור 15")
PE עקבי = (1 − g/ROE) × (1+g)/(r − g)                            (blog.md, "תובנות: חלק ג'", 2)
ROE = r  →  PE ≈ (1+g)/r                                         (tools.md, "8. Terminal Value")
ROE גלום ב־PE נתון: ROE = g ÷ (1 − PE × (r − g)/(1+g))           (tools.md, "8. Terminal Value")
```

## מה זה אומר ל־TTT
- **סתירה, ההחלטה של ירין:** לקס: האמצע בין המכפיל הנוכחי לעתידי (`exitPe: 'midpoint_trailing_forward'` ב־`ltCriteria.ts`). ‏Damodaran: מכפיל שנגזר מצמיחה יציבה. בתרגיל NVDA ההבדל מגיע לכ־75% ב־FV (vs-lax.md, "סתירות עיקריות", 2).
- **site, research:** להציג ליד המחשבון את ה־PE העקבי, ואת ה־ROE וה־g הגלומים ב־PE היציאה, עם אזהרה כשה־ROE גבוה מ־r ב־5 נקודות ומעלה. מידע בלבד (tools.md, "8. Terminal Value"; vs-lax.md, "א.2", הצעה 2).
- **research:** לבדוק שה־g הגלום ב־PE היציאה לא עובר את Rf. מידע בלבד (blog.md, "Terminal Value Myth 2").
- **איפה באתר:** החישוב ב־`apps/web/src/lib/ltValue.ts`, והגרסאות השמרניות ב־`conservativeDeltas: [5, 10]` ב־`ltCriteria.ts` (נקרא 15.12.2026). לא נמצא בקוד חישוב PE עקבי.

## מלכודות נפוצות
- להשוות PE בלי לשלוט בצמיחה ובסיכון. "רוב מה שנראה זול ראוי להיות זול" (valuation.md, "שיעור 15").
- להניח שצמיחה תמיד מעלה את ה־PE. זה לא נכון כש־ROE < cost of equity (valuation.md, "שיעור 15").
- להחיל את המכפיל הנוכחי של חברת צמיחה על שנה 5. אצל Damodaran זה תמחור לפי חברות דומות היום (blog.md, "Terminal Value Myth 1").
- PE יציאה של 25–30 מניח במובלע g לנצח קרוב ל־r (blog.md, "Terminal Value Myth 2").

## מספרים עדכניים
- ב־r של 10% ו־g של 3%: ‏PE עקבי 10.3 ב־ROE של 10%, ‏11.8 ב־15%, ו־12.5 ב־20% (blog.md, "Terminal Value Myth 3"; חושב שוב ב־15.12.2026). זה חישוב להמחשה, לא נתון שוק.
- S&P 500, ‏1.1.2026: ‏trailing PE ‏25.2, ‏CAPE ‏32.4. חציון ה־PE המצרפי של 94 התעשיות בארה"ב, רק רווחיות: 22.43 (blog.md, "סיכום: PE של השוק ושל התעשיות").
- תרגיל NVDA (שיעור של לקס): מכפיל של צמיחה יציבה (כ־10–12) במקום 45 מוריד את ה־FV בכ־75% (vs-lax.md, "א.2").


## Mauboussin מוסיף (נלמד 15.12.2026, [summary.md](../mauboussin/summary.md))
מידע בלבד.
- **PE = PE 'סחורה' (1/r) + franchise** (What Does a P/E Mean, ‏29.1.2014). ב־r של 10.17%, ה־PE 'סחורה' הוא כ־9.8. ‏PE יציאה של 45 אומר שכ־78% מהשווי בשנה 5 הם franchise (חישוב שלנו).
- **רגרסיה לממוצע:** פער ה־PE בין החמישונים ירד מ־17.3 ל־12.5 נקודות ב־2012–2022 (TSR, ‏24.10.2023).
- **הקשר קמור:** ירידה של 3 נקודות בצמיחה מורידה את ה־PE ב־23–25% (Math of Value, ‏9.6.2020).

## להרחבה
- [valuation.md](../damodaran/valuation.md)
- [tools.md](../damodaran/tools.md)
- [blog.md](../damodaran/blog.md)
- [foundations.md](../damodaran/foundations.md)
- [vs-lax.md](../damodaran/vs-lax.md)
- [method.md](../lax/method.md)

## מקורות
- valuation.md: "שיעור 9", "שיעור 15" (נכתב 14.12.2026).
- tools.md: "8. Terminal Value".
- blog.md: "Terminal Value Myth 1", "Terminal Value Myth 2", "Terminal Value Myth 3", "Discount Rate Myth 3", "תובנות: חלק ג'", "סיכום: PE של השוק ושל התעשיות".
- foundations.md: "תובנות מחלק ב'". ‏vs-lax.md: "א.2", "סתירות עיקריות". ‏method.md: "א.4".
- קוד, קריאה בלבד ב־15.12.2026: `apps/web/src/lib/ltValue.ts`, ‏`apps/web/src/lib/ltCriteria.ts`.
