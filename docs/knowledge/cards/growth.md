# צמיחה (Growth: g, LTG)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס.

## בשורה אחת
לפי Damodaran, צמיחה צריך "להרוויח": היא באה מהשקעה מחדש ומהתשואה עליה. ‏g של אנליסטים הוא נקודת מוצא מוטה, לא עובדה.

## העיקר
- יש שלושה מקורות ל־g: היסטוריה, הנהלה ואנליסטים, ו־fundamentals. אנליסטים "גם הם מוטים", ושימוש בהם הוא ויתור על שיקול דעת (valuation.md, "שיעור 8").
- כ־60–70% מהאנליסטים לא מפרסמים תחזית צמיחה ל־5 שנים. היתרון שלהם מרוכז ברבעון הקרוב (ip-transcripts.md, "שיעור 24: Following the Analysts"; vs-lax.md, "א.1 בדיקות חובה", G3).
- צמיחה בת־קיימא: g = reinvestment rate × ROIC, או g = retention × ROE (valuation.md, "שיעור 8"; little-book.md, "פרק 3").
- צמיחה משיפור יעילות (ROIC שעולה) היא זמנית, ואסור להכניס אותה לערך הסופי (little-book.md, "פרק 3").
- g לטווח ארוך ≤ Rf, כי צמיחה לנצח לא יכולה לעבור את צמיחת הכלכלה (valuation.md, "שיעור 9"; blog.md, "Terminal Value Myth 2").
- צמיחה יוצרת ערך רק כש־ROIC > WACC. כש־ROIC < WACC היא הורסת ערך (blog.md, "Terminal Value Myth 3").
- g שלילי לנצח הוא לגיטימי בחברה בדעיכה. כרבע מהחברות בעולם עם הכנסות יורדות ב־10 שנים (blog.md, "Terminal Value Myth 4").

## נוסחאות
```
g_EPS  = Retention ratio × ROE      (Retention = 1 − Dividends/NI)
g_EBIT = Reinvestment rate × ROC
Reinvestment rate = (Net CapEx + ΔWC) / EBIT(1−t)          (valuation.md, "שיעור 8")
g ≤ Rf בשלב היציב                                          (valuation.md, "שיעור 9")
```

## מה זה אומר ל־TTT
- **סתירה, ההחלטה של ירין:** לקס: ‏g = צמיחת EPS של אנליסטים ל־3–5 שנים (`sa_eps_fwd_long_term_3_5y_cagr`, ‏method.md, "א.4"). ‏Damodaran: ‏g צריך להיגזר מ־reinvestment × ROC (vs-lax.md, "סתירות עיקריות", 1).
- **site, backend:** בדיקת g ≤ (1 − payout) × ROE כבר קיימת כמידע: `apps/web/src/lib/ltSustainable.ts` ו־`components/longterm/SustainNote.tsx` (נקרא 15.12.2026). היא לא נכנסת לכלל.
- **research:** לכל מניה בדוח, לציין את מקור הצמיחה: אנליסטים או reinvestment × ROC. מידע בלבד (vs-lax.md, "א.2", הצעה 4).
- **research:** במניה עם מגמת הכנסות יורדת, לא לקבל g חיובי של אנליסטים כברירת מחדל. מידע בלבד (blog.md, "Terminal Value Myth 4").
- **backend:** ב־ADR, להמיר את g לדולר (foundations.md, "תובנות מחלק ב'", 3).
- **S5 (`ltg`):** בדיקה רצויה אצל לקס. לפי vs-lax.md היא ⚠️ מאותה סיבה (vs-lax.md, "א.3").

## מלכודות נפוצות
- ממוצע חשבוני במקום גאומטרי. ‏EPS שעלה מ־90 ל־180 בחמש שנים: גאומטרי 14.87%, חשבוני 21.25% (valuation.md, "שיעור 8").
- שנת בסיס חלשה, או מעבר מהפסד לרווח (valuation.md, "שיעור 8").
- ‏g של EPS כבר כולל את אפקט ה־buybacks. לא לספור אותו שוב (tools.md, "3. Implied ERP").
- אינפלציה גבוהה בעבר מנפחת את g מול r נומינלי קבוע (foundations.md, "תובנות מחלק ב'", 2).
- להחזיק g של 35% לחמש שנים בלי דעיכה. בתרגיל NVDA, ‏g שדועך מ־35% ל־4% מוריד את ה־FV מ־1,490.92 ל־789 (vs-lax.md, "א.2").

## מספרים עדכניים
- T-bond ל־10 שנים, שהוא התקרה ל־g לנצח: ‏4.18% ב־1.1.2026, ו־4.96% ב־1.12.2026 (blog.md, "סיכום: ריבית, ERP ועלות הון מול ה־10% הקבוע").
- צמיחת רווחים צפויה ל־S&P 500 לחמש שנים, לפי האנליסטים: 10.5% לשנה (1.1.2026) (blog.md, DU2).


## Mauboussin מוסיף (נלמד 15.12.2026, [summary.md](../mauboussin/summary.md))
מידע בלבד.
- **base rates** (The Base Rate Book, ‏26.9.2016; 1950–2015, ריאלי): צמיחה של יותר מ־30% לשנה ב־5 שנים הופיעה ב־7.5% מהתצפיות ברווח הנקי, וב־3.5% בהכנסות. בחברות עם הכנסות מעל 50 מיליארד: כ־1% מעל 20%. ⚠️ ריאלי מול g נומינלי של אנליסטים.
- **אין התמדה:** מתאם צמיחת הרווח הנקי משנה לשנה ‎−0.05 (1950–2015), ול־5 שנים ‎−0.28 (2012–2022; ‏TSR, ‏24.10.2023).
- **ביטחון יתר:** סטיית התקן של תחזיות ההכנסות ל־3 שנים 8.3%, מול 18.7% בפועל (Base Rate Book).
- **NVDA בתרגיל של לקס:** ה־g שהמחיר מניח הוא 18.2%, מול 35.14% במחשבון (חישוב שלנו ב־python3, ‏15.12.2026).

## להרחבה
- [valuation.md](../damodaran/valuation.md)
- [little-book.md](../damodaran/little-book.md)
- [blog.md](../damodaran/blog.md)
- [vs-lax.md](../damodaran/vs-lax.md)
- [method.md](../lax/method.md)

## מקורות
- valuation.md: "שיעור 8", "שיעור 9" (נכתב 14.12.2026).
- little-book.md: "פרק 3". ‏ip-transcripts.md: "שיעור 24: Following the Analysts".
- blog.md: "Terminal Value Myth 2", "Terminal Value Myth 3", "Terminal Value Myth 4", "DU2", "סיכום: ריבית, ERP ועלות הון מול ה־10% הקבוע".
- tools.md: "3. Implied ERP". ‏foundations.md: "תובנות מחלק ב'".
- vs-lax.md: "א.2", "א.3", "סתירות עיקריות". ‏method.md: "א.4".
- קוד, קריאה בלבד ב־15.12.2026: `apps/web/src/lib/ltSustainable.ts`, ‏`components/longterm/SustainNote.tsx`.
