# שווי פנימי מול תמחור (Intrinsic Value, DCF)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס.

## בשורה אחת
שווי פנימי הוא הערך הנוכחי של התזרים הצפוי, מהוון בשיעור שמשקף את הסיכון. תמחור (pricing) הוא השוואה למכפילים של חברות אחרות.

## העיקר
- השווי תלוי בגודל התזרים ובאי־הוודאות לגביו. תזרים מוקדם שווה יותר (valuation.md, "שיעור 2").
- שני סוגי תזרים: FCFF לכל בעלי ההון, מהוון ב־WACC. ‏FCFE לבעלי המניות בלבד, מהוון ב־cost of equity. ערבוב ביניהם מנפח או מקטין את השווי (valuation.md, "שיעור 2", "שיעור 7").
- FCFE הוא "הדיבידנד הפוטנציאלי": מה שהחברה יכולה להחזיר אחרי השקעה מחדש ושינוי בחוב (valuation.md, "שיעור 7"; blog.md, "11. Free Cash Flow").
- ערך סופי לפי מכפיל "הופך את ההערכה ל־relative". הרבה DCF הם תמחור בתחפושת (valuation.md, "שיעור 9", "שיעור 14").
- **Reverse DCF:** פותרים קלט אחד שמסביר את מחיר השוק, ושואלים אם הוא סביר. החולשה: פותרים רק משתנה אחד (blog.md, "17. Uncertainty in Investing and Valuation").
- **טבלת break-even:** במקום "השווי הוא X", שואלים איזו צמיחה ואיזה מרווח מצדיקים את המחיר (little-book.md, "פרק 3").
- המחשבון של לקס בנוי כמו zero-coupon של 5 שנים: כל הערך בשנה 5, בלי תזרימי ביניים (foundations.md, "מה הקורס מוסיף ל־TTT, בקצרה"; blog.md, "Terminal Value Myth 5").

## נוסחאות
```
Value = Σ E(CF_t)/(1+r)^t                                   (valuation.md, "שיעור 2")
FCFF = EBIT(1−t) − (CapEx − Depreciation) − Δ non-cash WC
FCFE = NI − (CapEx − Depr) − Δ non-cash WC + (New debt − Principal repaid)   (valuation.md, "נוסחאות מרכזיות")
לקס: FV = EPS × (1+g)^5 × PE ÷ (1+r)^5 ;  מרווח = FV ÷ מחיר − 1   (method.md, "א.4")
g גלום (r = 10%): g = (מחיר × 1.10^5 ÷ (EPS × PE))^(1/5) − 1      (blog.md, "17. Uncertainty...")
```

## מה זה אומר ל־TTT
- **research:** בכל דוח, להציג את ה־g הגלום במחיר מול ה־g של האנליסטים. מידע בלבד (vs-lax.md, "א.2", הצעה 1; blog.md, "תובנות: חלק ג'", 5).
- **site:** טבלת break-even או "הכנסות break-even בשנה 5" כתצוגה נוספת. מידע בלבד (little-book.md, "פרק 3"; blog.md, "Trillion Dollar Market Caps").
- **research:** בחברות פיננסיות, מחזוריות ובדעיכה המחשבון לא מתאים כמו שהוא (vs-lax.md, "סוגי חברות שהמסננים של לקס לא מתאימים להן").
- **איפה באתר:** החישוב ב־`apps/web/src/lib/ltValue.ts`, והתצוגה ב־`components/longterm/ValueCard.tsx`. חיפוש ב־`apps/web/src` (15.12.2026) לא מצא חישוב g גלום.

## מלכודות נפוצות
- להוון FCFE ב־WACC, או FCFF ב־cost of equity (valuation.md, "שיעור 2").
- להתייחס לשווי כמספר מדויק. "כל הערכה מוטה" (valuation.md, "נקודות רלוונטיות...", סעיף 4).
- לחשוב שאם הערך הסופי הוא רוב השווי, ה־DCF חשוד. זו תכונה, אבל אז הנחות שנים 1–5 קובעות הכל (blog.md, "Terminal Value Myth 5").

## מספרים עדכניים
- תרגיל NVDA מהשיעור של לקס: EPS ‏11.93, ‏g ‏35.14%, ‏PE ‏45, ‏r ‏10.17%, מחיר 762. ‏FV ‏1,490.92. ה־g הגלום במחיר: 18.2% (vs-lax.md, "א.2"; חושב שוב ב־15.12.2026: 18.16%). זה תרגיל, לא הערכת שווי.
- Kraft Heinz (הערכה מאמצע 2023): ‏$20.60 למניה מול מחיר של כ־$30. נדרשים 6–8% צמיחה ומרווח של כ־20% (little-book.md, "פרק 3").

## להרחבה
- [valuation.md](../damodaran/valuation.md)
- [little-book.md](../damodaran/little-book.md)
- [blog.md](../damodaran/blog.md)
- [vs-lax.md](../damodaran/vs-lax.md)
- [method.md](../lax/method.md)

## מקורות
- valuation.md: "שיעור 2", "שיעור 7", "שיעור 9", "שיעור 14", "נוסחאות מרכזיות", "נקודות רלוונטיות למודול הטווח הארוך של TTT" (נכתב 14.12.2026).
- little-book.md: "פרק 3". ‏blog.md: "11. Free Cash Flow", "Terminal Value Myth 5", "17. Uncertainty in Investing and Valuation", "Trillion Dollar Market Caps", "תובנות: חלק ג'".
- foundations.md: "מה הקורס מוסיף ל־TTT, בקצרה". ‏vs-lax.md: "א.2", "סוגי חברות...". ‏method.md: "א.4".
- קוד, קריאה בלבד ב־15.12.2026: `apps/web/src/lib/ltValue.ts`, ‏`apps/web/src/components/longterm/ValueCard.tsx`.
