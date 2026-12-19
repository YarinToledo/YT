# אירועי שוק (Earnings Gaps, IPO, SPAC, Secondary, Splits, Index Inclusion)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס.

## בשורה אחת
לפני שמגיבים לחדשות, שואלים איזה סוג אירוע זה. אירוע שווי משנה תזרים, צמיחה או סיכון. אירוע מחיר משנה mood, מומנטום או נזילות (blog.md, "7. Stock Splits and Index Inclusions").

## העיקר
- **שלושה סוגים:** ‏value event, ‏pricing event ו־gap event. ‏gap event לא משנה שווי, אבל מושך תשומת לב, ולכן הפער בין מחיר לשווי נסגר. דוגמאות: spin-off, אקטיביסט (blog.md, "7.").
- **דוח מול ציפיות:** מה שקובע הוא הפער מהציפייה, כולל ההכאה שהחברה רגילה לה. Nvidia ‏(28.8.2024) הכתה ב־6% וירדה ב־8% למחרת (blog.md, "1. The Power of Expectations").
- **מהירות:** כ־91% מהתגובה לדוח קורית תוך 3 שעות. במניות סחירות זה כבר ב־pre-market. ה־drift שנשאר הוא כ־+5% על פני 60 יום, בהפתעות הקיצוניות (ip-transcripts.md, "שיעור 25").
- **IPO:** הקפיצה ביום הראשון היא בעיקר underpricing מכוון של הבנקים. אחרי ההנפקה יש פיגור של שנים. אין ראיות על יום 2 (investment-philosophies.md, "שיעור 18"; blog.md, "10. Disrupting the IPO Process").
- **SPAC:** אחרי המיזוג התשואות שליליות כמעט בכל מדד. "יום המיזוג הוא השיא" (blog.md, "11. The SPAC Revolution").
- **הנפקה משנית:** מגדילה את ההיצע ויכולה לשבור מומנטום. היא מעבירה ערך מהקונים החדשים לבעלי המניות הקיימים (blog.md, "6. Price/Value Feedback Loop").
- **ספליט:** אין לו אפקט שווי. הוא מגיע אחרי עלייה של כ־32% ב־30 חודשים, ואין drift אחריו (investment-philosophies.md, "שיעור 26").
- **הכללה במדד:** האפקט כמעט נעלם ב־20 השנים האחרונות (blog.md, "8. The Indexing Question").

## נוסחאות
אין.

## מה זה אומר ל־TTT
(מידע בלבד)
- **לקס:** אסטרטגיית גאפ (5% ומעלה, מחזור פי 2, חדשות) ו־IPO ביום 2 (lax/method.md, ב.2).
- **research, ‏backend:** בגאפ על דוח, לבדוק גם guidance ואת גודל ההכאה מול ההכאות הקודמות (blog.md, "1."; vs-lax.md, "נתוני שוק עדכניים").
- **backend:** לסמן direct listing, ‏de-SPAC, הנפקה משנית, ATM או S-3 פעיל, וסוף lock-up (blog.md, סעיפים 6, 9–11). בחיפוש בקוד (15.12.2026) לא מצאתי תגים כאלה ב־`apps/web/src/lib`.
- **site:** בשדה "לבדוק חדשות", להוסיף את סוג האירוע: value, ‏pricing או gap (blog.md, "7.").
- **סתירה:** לקס סוחר ב־IPO ביום 2. Damodaran לא מציג ראיות בעד, ומראה פיגור ארוך טווח (vs-lax.md, "סתירות עיקריות", סעיף 5). אם "יום 2" כולל de-SPAC, הראיות שליליות (blog.md, "11."). ההחלטה של ירין.

## מלכודות נפוצות
- לבדוק רק אם החברה "הכתה" (blog.md, "1.").
- לראות בכל ירידה גדולה overreaction. בחברה צעירה דוח אחד יכול באמת לשנות את השווי (blog.md, "2. The Violent Earnings Season").
- לסמוך על market cap בהנפקה טרייה בלי אופציות ו־RSU. ב־Peloton ‏9.5B ולא 8.1B (blog.md, "9. IPO Lessons").
- לבנות אסטרטגיה על "נכנסת ל־S&P". ‏Tesla ‏(12.2020) ירדה ביותר מ־10% אחרי ההכללה (blog.md, "8.").

## מספרים עדכניים
- IPO: ‏+15.8% ביום הראשון בממוצע (13,308 הנפקות). בארה"ב 1980–2017: ‏+17.9% ביום הראשון ו־‎−7.1% מתואם שוק בשלוש שנים (investment-philosophies.md, "שיעור 18"). ב־2009–2018 ה־underpricing החציוני כ־15% (blog.md, "10."). אלה מדגמים שונים, ולכן המספרים שונים.
- SPAC: ‏sponsor מקבל כ־20%, ונשארים כ־6.67$ מזומן למניה מתוך 10$ (blog.md, "11.", מחקר מ־2021).
- אין נתון מ־2026.

## להרחבה
- [../damodaran/blog.md](../damodaran/blog.md), חלק ב'
- [../damodaran/investment-philosophies.md](../damodaran/investment-philosophies.md), שיעורים 18, 25, 26
- [../damodaran/ip-transcripts.md](../damodaran/ip-transcripts.md), שיעורים 18, 25
- [../lax/method.md](../lax/method.md), ב.2

## מקורות
- `damodaran/blog.md`, ‏`investment-philosophies.md`, ‏`ip-transcripts.md`, ‏`vs-lax.md`. נקראו ב־15.12.2026.
