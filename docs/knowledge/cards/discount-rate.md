# שיעור ההיוון (Discount Rate: Cost of Equity, WACC, ERP)
> מידע בלבד, לא ייעוץ השקעות. עודכן: 15.12.2026. המקורות בסוף הכרטיס.

## בשורה אחת
שיעור ההיוון הוא התשואה שמשקיע דורש על סיכון דומה. אצל לקס הוא 10% קבוע. אצל Damodaran הוא מחושב לכל חברה, ותלוי בסוג התזרים.

## העיקר
- Cost of equity = Rf + β × ERP. ה־ERP צריך להיות גלום (implied), לא היסטורי (valuation.md, "שיעור 3", "שיעור 4").
- תזרים לבעלי מניות (EPS, ‏FCFE) מהוונים ב־cost of equity. תזרים לחברה (FCFF) ב־WACC. המחשבון של לקס מהוון EPS, ולכן לפי Damodaran ההשוואה הנכונה היא ל־cost of equity (vs-lax.md, "א.2"; corporate-finance.md, "Session 13").
- WACC בשווי שוק, וחכירות נכללות בחוב (corporate-finance.md, "Session 13").
- ההתפלגות של r בין חברות צרה. הטעות הגדולה במחשבון היא ב־g וב־PE, לא ב־r (blog.md, "Discount Rate Myth 2"; blog.md, DU5).
- r נושא רק סיכון מאקרו של עסק חי. סיכון בדיד (פשיטת רגל, רגולציה) נכנס כהסתברות, לא ב־r (blog.md, "Discount Rate Myth 4").
- hurdle rate "etched in stone" הוא טעות: אותו מספר משנה משמעות כשהריבית זזה (blog.md, DU5, ו"סיכום: ריבית, ERP ועלות הון מול ה־10% הקבוע").
- ה־10% נומינלי, ולכן g צריך להיות נומינלי. באינפלציה של 2% הוא 7.8% ריאלי, ובאינפלציה של 5% רק 4.8% (foundations.md, "תובנות מחלק ב'", 2).

## נוסחאות
```
Cost of Equity = Rf + β × ERP                              (valuation.md, "שיעור 3")
Levered β = β_u × (1 + (1 − t) × D/E)                       (valuation.md, "שיעור 5")
WACC = Ke × E/(D+E) + Kd × (1 − t) × D/(D+E)   (שווי שוק)   (valuation.md, "שיעור 6")
Implied ERP: פותרים r ממחיר המדד ומהתזרים הצפוי; ERP = r − Rf   (valuation.md, "שיעור 4")
```

## מה זה אומר ל־TTT
- **סתירה, ההחלטה של ירין:** לקס: ‏r קבוע של 10%, שנקרא WACC (method.md, "א.4"; `fallbackWaccPct: 10` ב־`ltCriteria.ts`). ‏Damodaran: ‏cost of equity לכל חברה (vs-lax.md, "סתירות עיקריות", 3).
- **backend, site:** להציג ליד המחשבון את התשואה הגלומה של השוק לחודש הנוכחי, כדי לראות אם 10% מחמיר או מקל. מידע בלבד (blog.md, "סיכום: ריבית, ERP...").
- **site:** רגישות של ±1 נקודה ב־r כבר מוצגת (`apps/web/src/lib/ltSensitivity.ts`, ‏`ValueCard.tsx`, נקרא 15.12.2026). לפי blog.md היא רגישות מכנית בלבד, לא תחזית (blog.md, "Discount Rate Myth 5").
- **research:** לציין בדוח איפה ה־10% נמצא בהתפלגות של השנה (blog.md, "Discount Rate Myth 2").

## מלכודות נפוצות
- ERP היסטורי במקום גלום (valuation.md, "שיעור 4").
- לספור סיכון פעמיים: ב־r, ב־MOS ובהנחות שמרניות (blog.md, "Discount Rate Myth 4").
- להניח שירידת ריבית מעלה את השווי "כשכל השאר קבוע". בפועל g ו־ERP זזים יחד איתה. בין 2007 ל־2016 ה־Rf ירד מכ־4% לכ־2%, וה־cost of equity של השוק נשאר כ־8% (blog.md, "Discount Rate Myth 5").

## מספרים עדכניים
| נתון | 1.1.2026 | 1.12.2026 |
|---|---|---|
| T-bond ל־10 שנים | 4.18% | 4.96% |
| ERP גלום | 4.23% | 4.62% |
| תשואה צפויה ל־S&P 500 | 8.41% | 9.58% (חושב) |

מקור: blog.md, "סיכום: ריבית, ERP ועלות הון מול ה־10% הקבוע".
- ינואר 2026, ארה"ב: ‏WACC ברמת החברה: עשירון 1 ‏5.26%, חציון 7.79%, עשירון 9 ‏9.88%. רק 2 מ־94 תעשיות עם WACC ≥ 10% (Semiconductor ‏10.55%, ‏Software (Internet) ‏10.66%) (blog.md, DU5).
- המשמעות לפי blog.md: בינואר 2026 ה־10% היו מחמירים מאוד. בדצמבר 2026 הם רק כ־0.4 נקודה מעל התשואה הצפויה לשוק.

## להרחבה
- [valuation.md](../damodaran/valuation.md)
- [corporate-finance.md](../damodaran/corporate-finance.md)
- [blog.md](../damodaran/blog.md)
- [foundations.md](../damodaran/foundations.md)
- [vs-lax.md](../damodaran/vs-lax.md)
- [method.md](../lax/method.md)

## מקורות
- valuation.md: "שיעור 3" עד "שיעור 6" (נכתב 14.12.2026).
- corporate-finance.md: "Session 13". ‏foundations.md: "תובנות מחלק ב'".
- blog.md: "Discount Rate Myth 2", "Discount Rate Myth 4", "Discount Rate Myth 5", "DU5", "סיכום: ריבית, ERP ועלות הון מול ה־10% הקבוע".
- vs-lax.md: "א.2", "סתירות עיקריות". ‏method.md: "א.4".
- קוד, קריאה בלבד ב־15.12.2026: `apps/web/src/lib/ltCriteria.ts`, ‏`ltSensitivity.ts`, ‏`components/longterm/ValueCard.tsx`.
