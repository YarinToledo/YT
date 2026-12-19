# דיבידנדים ורכישות חוזרות (Dividends & Buybacks)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס.

## בשורה אחת
דיבידנד ו־buyback הם שתי דרכים להחזיר מזומן. השאלה החשובה היא אם ההחזר מכוסה ב־FCFE, ולא אם יש החזר (corporate-finance.md, "Session 26").

## העיקר
- **הסדר הנכון:** מתחילים מהתזרים, מורידים את מה שמגיע למלווים ואת ההשקעה מחדש. מה שנשאר אפשר להחזיר (corporate-finance.md, "Session 24").
- **שלושה צעדים:** כמה החברה יכלה להחזיר (FCFE), כמה החזירה בפועל, והאם אפשר לסמוך על ההנהלה עם המזומן (ROE מול k_e) (corporate-finance.md, "Session 26").
- **דיבידנד "דביק".** רוב החברות לא משנות אותו, ושינוי נענה בתגובה שלילית של ה־clientele (corporate-finance.md, "Session 24"; life-cycle.md, "2. ... Basics").
- **buyback הוא "flexible dividend".** הוא לא יוצר ולא הורס ערך, רק מעביר אותו בין מי שמוכר למי שנשאר. הוא טוב למי שנשאר רק כשהמחיר נמוך מהשווי (blog.md, "DU8").
- **buyback תלוי בשלב.** בחברה צעירה הוא לפעמים רק מקזז דילול מ־SBC. בחברת צמיחה הוא יכול לרמוז שההזדמנויות מתמצות (life-cycle.md, "8. Dividends across the Life Cycle"; blog.md, "1. The Power of Expectations").
- **סימן value trap:** דיבידנד או buybacks מעל הרווח, או בלי ירידה בחוב (life-cycle.md, "שיעור 13").

## נוסחאות
(corporate-finance.md, Sessions 24–27)
- `Dividend payout = Dividends / Net income`. לא מוגדר ברווח שלילי.
- `Dividend yield = DPS / Price`.
- `Cash payout ratio = (Dividends + Buybacks) / Net income`.
- `FCFE = NI + D&A − CapEx − ΔNon-cash WC − Preferred div − Principal repaid + New debt issued`.
- צמיחה בת־קיימא: `g = (1 − payout) × ROE` (vs-lax.md, "בדיקת g", מתוך LB-3).

## מה זה אומר ל־TTT
(מידע בלבד)
- **לקס:** ב־S13 "רכישות חוזרות נספרות לטובה", ודיבידנד הוא בדיקת מידע בלבד (lax/method.md, א.5 ו־א.6).
- **סתירה חלקית:** Damodaran מסייג. buyback בלי FCFE חיובי, ממומן בחוב, או בלי ירידה במספר המניות, הוא דגל ולא נקודת זכות (blog.md, "DU8"; vs-lax.md, S13). ההחלטה של ירין.
- **backend:** הקוד כבר מסמן כמידע בלבד: VT1 ‏(buybacks מעל הרווח או ה־FCF), ‏VT2 ‏(buybacks בלי ירידה בחוב), ‏VT3 ‏(דיבידנד מעל הרווח, או דיבידנד ועוד buybacks מעל ה־FCF), ‏VT6 ‏(buybacks בלי ירידה במספר המניות) (`apps/web/src/lib/ltLifeCycle.ts`).
- **backend, ‏site:** הצמיחה בת־הקיימא כבר מחושבת ב־`ltSustainable.ts`. יש גם גרסה שסופרת buybacks כ־payout, ‏`gSustBB`. כש־g במחשבון גבוה ממנה ביותר מ־2 נקודות (`LT_SUST_TOL`, הנחה), מוצגת הערה. מידע בלבד.

## מלכודות נפוצות
- למדוד החזר רק לפי דיבידנד ולהתעלם מ־buybacks (corporate-finance.md, "Session 24").
- להשוות דיבידנד לרווח במקום ל־FCFE (corporate-finance.md, "Session 26").
- "ציפור ביד": המחיר יורד ביום ה־ex (corporate-finance.md, "Session 25").
- לשפוט חברה צעירה לפי מה שהיא מחזירה (life-cycle.md, "8. Dividends across the Life Cycle").

## מספרים עדכניים
(blog.md, "DU8", פברואר 2026, נתוני 2025)
- ארה"ב: ‏buybacks של ‎$1.153T, כ־60% מהמזומן שהוחזר.
- ‏payout חציוני בין המשלמות: כ־35% בארה"ב ו־59% בעולם. תשואת דיבידנד חציונית בין המשלמות: 1.10% בארה"ב ו־2.43% בעולם.
- פחות מ־30% מהחברות בארה"ב משלמות דיבידנד.
- כ־22% מהצעירות ביותר קונות בחזרה, מול כ־70% מהוותיקות.
- 37% מהחברות שהחזירו מזומן (בעולם) עשו זאת עם FCFE שלילי.
- **מספר חשוד:** ב־statistics.md ("שיעור 3A", נתונים של בערך 2021) החציון בקרב משלמות הדיבידנד בארה"ב הוא 2.43%. זה אותו מספר שב־DU8 מופיע כחציון העולמי. לא נבדק מול המקור.


## Mauboussin מוסיף (נלמד 15.12.2026, [summary.md](../mauboussin/summary.md))
מידע בלבד.
- **golden rule:** ‏buyback רק מתחת לשווי, ורק כשאין השקעה טובה יותר (Capital Allocation, ‏15.12.2022).
- **הגדלת EPS:** ‏buyback מעלה EPS רק כש־E/P גבוה מהעלות אחרי מס. ‏37% מה־buybacks רק קיזזו דילול מ־SBC (TSR, ‏24.10.2023).

## להרחבה
- [../damodaran/corporate-finance.md](../damodaran/corporate-finance.md), ‏Sessions 24–28
- [../damodaran/life-cycle.md](../damodaran/life-cycle.md), שיעור 8
- [../damodaran/blog.md](../damodaran/blog.md), ‏DU8
- [../lax/method.md](../lax/method.md), ‏S13

## מקורות
- `damodaran/corporate-finance.md`, ‏`life-cycle.md`, ‏`blog.md`, ‏`statistics.md`, ‏`vs-lax.md`. נקראו ב־15.12.2026.
- קוד, בקריאה בלבד: `apps/web/src/lib/ltLifeCycle.ts`, ‏`ltSustainable.ts`, נקרא ב־15.12.2026.
