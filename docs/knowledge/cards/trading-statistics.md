# סטטיסטיקה של מסחר (Win Rate, Sample Size, Expectancy, Fat Tails)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס.

## בשורה אחת
אחוז הצלחה בלי n הוא טווח רחב, ולא מספר. בודקים אותו מול ה־breakeven של היעד, אחרי עלויות, וזוכרים שהפסד יכול לעבור את 1R (vs-lax.md, "ב.4 הסטטיסטיקות של לקס דרך Statistics 101").

## העיקר
- **שגיאת תקן של אחוז הצלחה:** `SE = √(p(1−p)/n)`. רווח סמך של 95% הוא בערך ±2SE (statistics.md, "6A").
- **שימו לב:** בשקף 2 של Damodaran הנוסחה כתובה בטעות כ־`p(1−p)/√n`. היא מקטינה את ה־SE פי 2 ב־p=0.5 (statistics.md, "6A").
- **גודל מדגם:** 56% מ־50 עסקאות הם בערך 42%–69%. מ־20 עסקאות זה 35%–75%. דיוק של ±5 נקודות דורש כ־380 עסקאות (vs-lax.md, "ב.4").
- **breakeven ולא 50%:** הסף הוא `1/(1+R)` לפני עלויות. ב־3R זה 25%, וב־1.7R כ־37% (vs-lax.md, "ב.4").
- **fat tails:** תשואות יומיות של מניה בודדת הן הכי לא נורמליות. תנועות של 4–6σ קורות הרבה יותר מהצפוי (statistics.md, "4A").
- **Monte Carlo:** מגרילים R מההתפלגות האמפירית של היומן, כולל הפסדים מעבר ל־1R ועלויות. כך מקבלים התפלגות של תשואה חודשית ושל max drawdown (statistics.md, "6B").
- **בקטסט:** בודקים selection, ‏survivorship, ‏look-ahead ו־out-of-sample, ונטו מעלויות (vs-lax.md, "ב.4").

## נוסחאות
- `SE = √(p(1−p)/n)` (statistics.md, "6A").
- תוחלת ב־R: `p × target − (1 − p) − costs` (`apps/web/src/lib/expectancy.ts`).
- breakeven: `1/(1+R)` לפני עלויות (vs-lax.md, "ב.4").

## מה זה אומר ל־TTT
(מידע בלבד)
- **לקס:** יעדים לפי אסטרטגיה, למשל SC Swing ‏3R עם 56% ותוחלת ‎+0.86R, ו־Day After ‏1.7R עם 61%. אין גודל מדגם (lax/method.md, "ב.2א").
- **סתירה:** Damodaran אומר שבלי n אי אפשר לדעת אם יש edge (vs-lax.md, "סתירות עיקריות", סעיף 8). ההחלטה של ירין.
- **backend, מה כבר קיים בקוד:**
  - `wilson.ts`: טווח Wilson של 95% לאחוז הצלחה. מתחת ל־20 עסקאות (`SMALL_SAMPLE`) הטווח מוצג באפור. מידע בלבד.
  - `expectancy.ts`: עלות של 0.2R כמו בשיעור (`LESSON_COSTS_R`). "האזור המומלץ" הוא 50–60% הצלחה עם יעד של 1.5R–2.5R.
  - `planRisk.ts`: ‏`costR = (2 × 2.5$ + 0.15 × risk) / risk`. ההחלקה של 0.15 מסומנת כהנחה (A). בסיכון של 10$ (`SUGGESTED_RISK_USD`) זה 0.65R. אז ה־breakeven של יעד 2R הוא 55% ולא 33% (חישוב שלי ב־python3, 15.12.2026).
  - לא מצאתי בקוד Monte Carlo על עסקאות (חיפוש של "monteCarlo", ‏15.12.2026). לא נבדק לעומק.
- **site:** ליד כל אחוז הצלחה, להציג את המקור ("שיעור של לקס, n לא ידוע"), ואחר כך n וטווח מהיומן (vs-lax.md, "ב.4").

## מלכודות נפוצות
- לבדוק אחוז הצלחה מול 50% במקום מול ה־breakeven (statistics.md, "6A").
- להניח שההפסד המקסימלי הוא תמיד 1R (statistics.md, "4A").
- להסיק מתקופה של שוק עולה על כל התקופות (statistics.md, "6A").
- לראות ברצף של עליות הוכחה לאי־אקראיות. גם בשוק אקראי יש רצפים של 6–8 ימים (שם).
- סורק שמסנן רק מניות שקיימות היום (survivorship) (שם).

## מספרים עדכניים
אין נתון חדש. **מספר חשוד:** ב־SC Swing, ‏56% הצלחה ב־3R נותנים במודל פשוט (3R או ‎−1R) תוחלת של ‎+1.24R, ולא ‎+0.86R כמו בשיעור (חישוב שלי ב־python3). הפער, כ־0.38R, אולי עלויות או יציאות חלקיות. לא נבדק.


## Mauboussin מוסיף (נלמד 15.12.2026, [summary.md](../mauboussin/summary.md))
מידע בלבד.
- **מזל מול מיומנות:** ב־100 ניסיונות, המזל קובע כ־80% מה־batting average (Untangling Skill and Luck, ‏15.7.2010).
- **מבחן מיומנות:** האם המדד מתמיד בין תקופות (split-half). לפי Tango: ‏var(skill) = var(observed) − var(luck).
- **Probabilities and Payoffs (2025):** לא נלמד (403).

## להרחבה
- [../damodaran/statistics.md](../damodaran/statistics.md), ‏4A, ‏6A, ‏6B
- [../damodaran/vs-lax.md](../damodaran/vs-lax.md), ב.4
- [../damodaran/investment-philosophies.md](../damodaran/investment-philosophies.md), שיעור 6 (עלויות)
- [../lax/method.md](../lax/method.md), ב.1, ב.2א

## מקורות
- `damodaran/statistics.md`, ‏`vs-lax.md`, ‏`lax/method.md`. נקראו ב־15.12.2026.
- קוד, בקריאה בלבד: `apps/web/src/lib/wilson.ts`, ‏`expectancy.ts`, ‏`planRisk.ts`, נקרא ב־15.12.2026.
