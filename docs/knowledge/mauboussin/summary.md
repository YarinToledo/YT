# Michael Mauboussin: ציפיות שגלומות במחיר, base rates, ‏ROIC ומזל מול מיומנות
> **מידע בלבד.** ידע לימודי, לא ייעוץ השקעות. נלמד ב־15.12.2026 (סוכן הלמידה, עם סוכן משנה).

- **מקור:** 14 מסמכים של Michael J. Mauboussin, רובם עם Dan Callahan:
  - ‏Counterpoint Global ב־Morgan Stanley IM ‏(2020–2023)
  - ‏Credit Suisse ‏(2013–2016)
  - ‏Legg Mason ‏(2010–2012)
- **ממה נלמד:** הטקסט של קובצי ה־PDF המקוריים. הוא חולץ באופן זמני ל־`~/Downloads/ttt-learning-tmp/mauboussin/`, והתיקייה נמחקה בסוף. לא נשמר טקסט מלא.
- **רשימת המסמכים:** מהארכיון באתר המחבר, michaelmauboussin.com (נקרא ב־15.12.2026).
- **הערה על המקור:**
  - ‏morganstanley.com/im החזיר HTTP 403 לכל בקשה אוטומטית (15.12.2026). לא ניסינו לעקוף.
  - כל 14 הקבצים נקראו מהעותקים שהארכיון של המחבר מקשר אליהם, ב־`12mv2.com/wp-content/uploads/2024/04/...`.
  - אלה קובצי ה־PDF המקוריים, עם שורת הזכויות של המוציא לאור, אבל הם מאוחסנים באתר מראה.
  - **ההחלטה:** ב־15.12.2026 ירין השיב "כן" לשאלה אם אתר המראה מקובל כמקור. התשובה הגיעה דרך המנהל, ולא ישירות בצ'אט של סוכן הלמידה.
- **המספרים:** כולם מהמסמכים, עם התקופה שהם מתארים. אלה נתונים היסטוריים. חישובים שלנו מסומנים "(חישוב שלנו)", ונבדקו ב־python3.

## מה זה אומר ל־TTT, בקצרה
1. **"?what's priced in"** היא השאלה הראשונה. מתחילים מהמחיר ופותרים אילו תוצאות הוא מניח (reverse DCF). המחשבון של לקס הולך בכיוון ההפוך (The Importance of Expectations, ‏21.8.2012; ‏Measuring the Moat, ‏1.11.2016).
2. **base rates ל־g:** ב־1950–2015, רק 3.5% מהתצפיות הראו צמיחה ריאלית בהכנסות של יותר מ־30% לשנה ב־5 שנים, ורק 7.5% הראו צמיחה כזו ברווח הנקי. ה־g של NVDA בתרגיל של לקס: ‏35.14% (The Base Rate Book, ‏26.9.2016; חישוב שלנו מטבלאות 2 ו־4).
3. **התחזיות צרות מדי:** סטיית התקן של תחזיות צמיחת ההכנסות ל־3 שנים: 8.3%, מול 18.7% בפועל. ברווח הנקי: 19.2% מול 34.6% (The Base Rate Book; הקונצנזוס נכון ל־19.9.2016).
4. **צמיחת רווח לא מתמידה:** המתאם שנה לשנה: ‎−0.05 (1950–2015). ב־2012–2022: ‏‎−0.10 לשנה, ‏‎−0.20 ל־3 שנים, ‏‎−0.28 ל־5 שנים (The Base Rate Book; ‏Total Shareholder Return, ‏24.10.2023).
5. **ROIC דועך בקצב שתלוי בסקטור:** מתאם ה־CFROI ל־4 שנים: מוצרי צריכה בסיסיים 0.78, טכנולוגיה 0.50, אנרגיה 0.35 (1983–2015; The Base Rate Book).
6. **PE יציאה = PE "סחורה" (1/r) + franchise:** ב־r של 10.17%, ה־PE "סחורה" הוא כ־9.8. ‏PE יציאה של 45 אומר שכ־78% מהשווי בשנה 5 עדיין תלויים ביצירת ערך (What Does a P/E Mean, ‏29.1.2014; ‏Math of Value and Growth, ‏9.6.2020; חישוב שלנו).
7. **PE ו־ROIC חוזרים לממוצע:** פער ה־PE בין החמישונים ירד מ־17.3 ל־12.5 נקודות (2012–2022). ה־CAP הגלום בשוק: כ־8 שנים (1975–2015) (Total Shareholder Return).
8. **MOS ביחס לתוחלת של כמה תרחישים,** ולא ביחס לנקודה אחת (The Importance of Expectations).
9. **ביומי:** אחוז הצלחה הוא מדד עם הרבה מזל. צריך מדגם גדול ובדיקה אם הוא מתמיד בין תקופות (Untangling Skill and Luck, ‏15.7.2010). ‏Probabilities and Payoffs (2025): לא נלמד, כי האתר החזיר 403.
10. **רעש פוגע יותר מהטיה.** כללים כתובים ורשימות בדיקה מורידים אותו (BIN There, Done That, ‏19.3.2020).

---

## סיכום לפי מסמך

### 1. The Importance of Expectations: What's Priced in?
- **פרסום:** ‏21.8.2012, ‏Legg Mason. [PDF](https://12mv2.com/wp-content/uploads/2024/04/12-08-21-the-importance-of-expectations__the-question-that-bears-repeating__whats-priced-in.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.
- **רעיונות:**
  - מפרידים בין fundamentals לבין expectations. בדוגמת מרוצי הסוסים לא מנחשים מי ינצח, אלא מחפשים יחס שלא תואם את הסיכוי.
  - חמישה value drivers: צמיחה, מרווח תפעולי, מס במזומן, ושיעורי ההשקעה בהון חוזר ובהון קבוע.
  - פותרים את ה־CAP הגלום. אחר כך מעריכים כמה תרחישים ומחשבים expected value. על מניה שנסחרת בהנחה גדולה ממנו הוא כותב: "generally carry a sufficient margin of safety".
- **מספרים (קמעונאי, 74$, אוגוסט 2012):**
  - ‏WACC ‏4.5%. ה־ERP של Damodaran: ‏5.9% (1.8.2012).
  - ‏CAP גלום של כ־7 שנים. ה־ROI שהשוק מניח: 7.3%, מול ROIC היסטורי של כ־14%.
- **ל־TTT:** פותרים את ה־CAP ולא רק את g. ה־MOS מחושב ביחס לתוחלת. מידע בלבד.

### 2. The Base Rate Book
- **פרסום:** ‏26.9.2016, ‏Credit Suisse. [PDF](https://12mv2.com/wp-content/uploads/2024/04/16-09-26-the-base-rate-book__integrating-the-past-to-better-anticipate-the-future.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.
- **רעיונות:**
  - inside view מול outside view.
  - `צפוי = ממוצע + r × (נוכחי − ממוצע)`.
  - בוחרים reference class לפי גודל ההכנסות. בתחזית של 3 שנים ומעלה, רוב המשקל על החציון: "start with the base rate and seek reasons to move away from it".
- **מספרים (1,000 הגדולות בעולם, 1950–2015, ריאלי, כולל חברות שנעלמו):**
  - **צמיחת הכנסות:** חציון 5.4% ל־3 שנים ו־5.2% ל־5 שנים. סטיית תקן 18.7% ו־12.3%.
  - **צמיחת הכנסות ב־5 שנים:** יותר מ־20% לשנה ב־8.5% מהתצפיות, יותר מ־30% ב־3.5%, יותר מ־45% ב־1.3% (חישוב שלנו).
  - **הכנסות מעל 50 מיליארד דולר:** חציון של 1.5% ל־5 שנים. יותר מ־20% לשנה: כ־1.0%.
  - **Tesla (פברואר 2015):** יעד של 50% לשנה ל־10 שנים, מבסיס של כ־6 מיליארד. בקבוצה של 4.5–7 מיליארד, אף חברה לא עשתה יותר מ־45% ב־10 שנים.
  - **צמיחת רווח נקי ב־5 שנים:** חציון 5.9%, סטיית תקן 20.2%. יותר מ־30% ב־7.5% מהתצפיות, יותר מ־20% ב־16.3% (חישוב שלנו).
  - **מתאם שנה לשנה:** הכנסות 0.30, רווח נקי ‎−0.05.
  - **מתאם עם TSR:** הכנסות 0.20 / 0.25 / 0.28, רווח נקי 0.20 / 0.39 / 0.40 (שנה, 3 ו־5 שנים).
  - **CFROI:** ‏r של 0.78 לשנה ו־0.56 ל־4 שנים.
  - **CFROI ל־4 שנים לפי סקטור:** ‏Staples 0.78, ‏Discretionary 0.67, ‏Health Care 0.64, ‏Industrials 0.62, ‏IT 0.50, ‏Materials 0.41, ‏Energy 0.35.
  - **Microsoft:** ‎9.0 + 0.5 × (16.1 − 9.0) = 12.6%.
  - **שולי רווח תפעולי:** ‏r של 0.79 ל־3 שנים ו־0.72 ל־5 שנים.
- **ל־TTT:** בדיקת סבירות ל־g. **ה־base rates ריאליים, ו־g של אנליסטים נומינלי.** מידע בלבד.
- **לא נקרא:** ‏gross profitability, ‏operating leverage, ירידות ועליות חדות (עמ' 34–58, ‏95–151).

### 3. Measuring the Moat
- **פרסום:** ‏1.11.2016, ‏Credit Suisse. [PDF](https://12mv2.com/wp-content/uploads/2024/04/16-11-01-measuring-the-moat__assessing-the-magnitude-and-sustainability-of-value-creation.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.. גרסת 2024 לא נלמדה (403).
- **רעיונות:**
  - ליצירת ערך יש שני ממדים: גודל (ROIC − WACC, וכמה אפשר להשקיע) ומשך (CAP).
  - מחזור החיים התחרותי: חדשנות, דעיכה, בגרות, ואז תשואה מתחת למחיר ההון. "Success sows the seeds of competition".
  - המשקיע מרוויח רק אם החברה יוצרת ערך יותר זמן ממה שהשוק מצפה.
  - מתוך 699 חברות "מצטיינות" ב־19 ספרים, רק 12% עברו מבחן שמוציא את המזל.
- **מספרים:**
  - ‏40% משווי ה־S&P 500 הם יצירת ערך צפויה (1.11.2016).
  - מתאם CFROI משנה לשנה: מזון ומשקאות 0.95, מוליכים למחצה 0.77 (HOLT, אוקטובר 2016).
- **ל־TTT:** להוסיף שאלת CAP לתזה (S14). מידע בלבד.
- **לא נקרא:** עמ' 11–47.

### 4. Market-Expected Return on Investment
- **פרסום:** ‏14.4.2021, ‏Counterpoint Global. [PDF](https://12mv2.com/wp-content/uploads/2024/04/21-04-14-market-expected-return-on-investment__bridging-accounting-and-valuation.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.
- **רעיונות:**
  - `שווי = steady state (NOPAT/WACC) + PVGO`.
  - **MEROI:** שיעור ה־breakeven שבו הערך הנוכחי של תוספות ה־NOPAT שווה לערך הנוכחי של ההשקעות.
  - ‏ROIIC מגזים כשהוא מעל מחיר ההון, וכדאי לחשב אותו על 3–5 שנים.
  - ‏ROE "massively distorted". דוגמה: ההון של Home Depot היה ‎−3.1 מיליארד בסוף 2020.
  - ‏IRR של 20% יורד ל־14% כשתזרימי הביניים מושקעים ב־7%.
- **מספרים:**
  - **דוגמה:** צמיחה 8%, ‏ROIIC ‏25%, מחיר הון 7%: שווי 2,230.8, ‏PVGO ‏802.2, ‏MEROI ‏16.2%.
  - **Microsoft (FY2004):** ‏MEROI של 27.1%, ואחרי היוון 18.1%. ‏ROIC ב־2020: ‏52%, ואחרי היוון 33%.
  - השקעה בנכסים לא מוחשיים: כ־1.8 טריליון, מול capex של כ־0.8 טריליון (2020).
- **ל־TTT:** "great businesses are not always great stocks". מידע בלבד.

### 5. ROIC and the Investment Process
- **פרסום:** ‏6.6.2023, ‏Counterpoint Global. [PDF](https://12mv2.com/wp-content/uploads/2024/04/23-06-06-roic-and-the-investment-process__roics-how-they-change-and-shareholder-returns.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.
- **רעיונות:**
  - ‏`ROIC = NOPAT margin × capital turnover`.
  - השינוי ב־ROIC משנה למניה יותר מהרמה שלו.
- **מספרים (Russell 3000, 1990–2022):**
  - ‏ROIC ממוצע 9.5%, ואחרי היוון 9.2%.
  - ‏r בין ROIC − WACC ל־EV/IC: ‏0.58, ועם צמיחה צפויה 0.78 (2022).
  - **TSR ל־3 שנים:** מהחמישון התחתון לעליון ‎+33% לשנה, מהעליון לתחתון ‎−11%.
  - נשארים באותו חמישון: 48% מהעליון ו־41% מהתחתון. ‏15% מהעליון יורדים לתחתון.
- **ל־TTT:** להציג את מגמת ה־ROIC, לא רק את הרמה. מידע בלבד.
- **לא נקרא:** עמ' 12–31.

### 6. ROIC and Intangible Assets
- **פרסום:** ‏9.11.2022, ‏Counterpoint Global. [PDF](https://12mv2.com/wp-content/uploads/2024/04/22-11-09-roic-and-intangible-assets__a-look-at-how-adjustments-for-intangibles-affect-roic.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.
- **רעיונות:** היוון של נכסים לא מוחשיים "makes the highs lower and the lows higher".
- **מספרים:**
  - ‏ROIC חציוני ב־2021: ‏8.84%, ואחרי היוון 8.96%.
  - נתח החברות בקצוות: הנמוך ירד מ־8% ל־4%, והגבוה מ־11% ל־8%.
- **ל־TTT:** ה־ROIC המקורב ב־`ltLifeCycle.ts` יוצא קיצוני בחברות עתירות R&D. מידע בלבד.
- **לא נקרא:** עמ' 7–13.

### 7. Intangibles and Earnings
- **פרסום:** ‏12.4.2022, ‏Counterpoint Global. [PDF](https://12mv2.com/wp-content/uploads/2024/04/22-04-12-intangibles-and-earnings__improving-the-usefulness-of-financial-statements.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.
- **רעיונות:**
  - הרווח החשבונאי מערבב הוצאה עם השקעה, ולכן PE ו־EV/EBITDA מטעים.
  - ‏value factor ‏(P/B) נחלש.
- **מספרים:**
  - הרווח של S&P 500 גבוה בכ־12% אחרי ההתאמות.
  - **Amazon ‏2021:** הרווח הנקי עולה מ־33.4 ל־61.5 מיליארד.
  - בממוצע, 54% מה־Main SG&A ו־76% מה־R&D הם השקעה.
  - 93% מהמשקיעים המקצועיים משתמשים במכפילים.
- **ל־TTT:** ‏EPS ‏GAAP מוטה כלפי מטה בחברות עתירות השקעה לא מוחשית. זו לא הצדקה לעבור ל־non-GAAP. מידע בלבד.
- **לא נקרא:** עמ' 6–14.

### 8. Total Shareholder Return
- **פרסום:** ‏24.10.2023, ‏Counterpoint Global. [PDF](https://12mv2.com/wp-content/uploads/2024/04/23-10-24-total-shareholder-return__linking-the-drivers-of-total-returns-to-fundamentals.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.
- **רעיונות:**
  - ‏`TSR = price appreciation + (1 + price appreciation) × yield`.
  - ‏buyback מעלה EPS רק כש־E/P גבוה מהעלות אחרי מס. ואין לזה ראיה ("There is no evidence") שזה יוצר ערך.
  - ‏`PVGO ≈ (ROIC − WACC) × Investment × CAP`.
  - ‏PE גבוה נע לכיוון ה־PE "סחורה".
- **מספרים:**
  - **S&P 500, ‏2012–2021:** ‏TSR של 16.6% לשנה. החלוקה: ‏EPS ‏7.4% (44%), מכפיל 6.9 נקודות (42%), דיבידנד 2.3 נקודות (14%).
  - **מתאם בצמיחת רווח נקי:** ‎−0.10, ‏‎−0.20, ‏‎−0.28.
  - **רגרסיה של PE:** פער החמישונים ירד מ־17.3 ל־12.5 נקודות. ‏PE חציוני 14.3 (2022).
  - **רגרסיה של ROIC:** הפער ירד מ־35 ל־15 נקודות (2017–2022).
  - ‏ROIC של 12.4% מול WACC של 8.7% (2022).
  - ‏CAP גלום של כ־8 שנים (1975–2015).
  - ‏PVGO כאחוז מהשווי: ממוצע 35%, בטווח 10–60% (1963–2023).
  - 37% מה־buybacks רק קיזזו את הדילול מ־SBC.
- **לא נקרא:** עמ' 18–32.

### 9. Capital Allocation: Results, Analysis, and Assessment
- **פרסום:** ‏15.12.2022, ‏Counterpoint Global. [PDF](https://12mv2.com/wp-content/uploads/2024/04/22-12-15-capital-allocation__results-analysis-and-assessment.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.. העדכון מ־2025 לא נלמד (403).
- **רעיונות:**
  - golden rule של buyback: רק מתחת לשווי הצפוי, ורק כשאין השקעה טובה יותר.
  - ‏ROIIC על 3 שנים מתגלגלות.
  - ‏ROIC הוא כלי גרוע להערכת M&A.
- **מספרים:**
  - ‏valuation quotient של 14% (1985–2021).
  - פחות מ־1% מהחברות הקצו הון מחדש ברמה האופטימלית.
  - ‏ROIC מעל 5% בכ־70% מהתצפיות (1990–2021).
- **לא נקרא:** עמ' 5–29, ‏54–85.

### 10. The Math of Value and Growth
- **פרסום:** ‏9.6.2020, ‏Counterpoint Global. [PDF](https://12mv2.com/wp-content/uploads/2024/04/20-06-09-the-math-of-value-and-growth__growth-return-on-capital-and-the-discount-rate.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.
- **רעיונות:**
  - "Multiples are not valuation" (Mauboussin ו־Callahan, ‏2020). מכפיל הוא קיצור דרך לתהליך ההערכה.
  - ‏PE "סחורה" = ‏1/k_e.
  - הקשר בין PE לצמיחה קמור.
  - מניות long duration רגישות יותר לריבית.
- **מספרים:**
  - **PE "סחורה":** ממוצע 10.7 (1961–2020), ‏5.1 ב־1981, ו־16.7 ב־1.6.2020. ה־PE בפועל גבוה ממנו בכ־35%.
  - **המודל** (ROIIC ‏20%, ‏k_e ‏6.7%):
    - צמיחה 10% נותנת PE ‏32.3, וצמיחה 15% נותנת 52.2.
    - ירידה מ־10% ל־7%: הרווח של השנה הבאה יורד ב־2.7%, וה־PE יורד ב־22.9%.
    - ירידה מ־15% ל־12%: ה־PE יורד ב־25.3%.
- **לא נקרא:** עמ' 8–13.

### 11. What Does a Price-Earnings Multiple Mean?
- **פרסום:** ‏29.1.2014, ‏Credit Suisse. [PDF](https://12mv2.com/wp-content/uploads/2024/04/14-01-29-what-does-a-price-earnings-multiple-mean__an-analytical-bridge-between-p-es-and-solid-economics.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.
- **רעיונות:**
  - ‏`Value = NOPAT/WACC + I × (ROIC − WACC) × CAP ÷ [WACC(1+WACC)]`.
  - במכפיל, ההנחות קבורות.
- **מספרים:**
  - Apple ו־Edison: שתיהן ב־PE של 12.8 (סוף 2013). ‏CFROI ‏25% מול 5%.
  - יותר מ־99% מהאנליסטים משתמשים במכפילים, ופחות מ־13% ב־DCF.
- **לא נקרא:** עמ' 5–22.

### 12. Economic Returns, Reversion to the Mean, and TSR
- **פרסום:** ‏6.12.2013, ‏Credit Suisse. [PDF](https://12mv2.com/wp-content/uploads/2024/04/13-12-06-economic-returns-reversion-to-the-mean-and-total-shareholder-returns__anticipating-change-is-hard-but-profitable.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.
- **רעיונות:** השוק מתגמל שיפור ב־CFROI ומעניש הידרדרות.
- **מספרים (1,355 חברות, 2003–2012):**
  - ‏Sharpe: החמישון העליון 0.45, התחתון 0.29.
  - שיפור: ‏TSR של 26.2%. הידרדרות: 6.1%.
  - נשארו כל שנה בחמישון העליון (כ־6%): ‏TSR ‏20.6%, ‏Sharpe ‏0.70.
- **לא נקרא:** עמ' 5–15.

### 13. Untangling Skill and Luck
- **פרסום:** ‏15.7.2010, ‏Legg Mason. [PDF](https://12mv2.com/wp-content/uploads/2024/04/10-07-15-untangling-skill-and-luck__how-to-think-about-outcomes-past-present-and-future.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.
- **רעיונות:**
  - רצף בין מיומנות למזל. מבחן: האם אפשר להפסיד בכוונה?
  - ‏`var(skill) = var(observed) − var(luck)` (Tom Tango).
  - מדד שמתמיד מתקופה לתקופה משקף מיומנות.
  - כלים: הסתברויות, base rates ויומן החלטות.
- **מספרים:**
  - ב־100 חבטות, המזל קובע כ־80% מה־batting average.
  - ‏R² שנה לשנה: ‏batting average ‏12%, ‏strikeouts כ־70% (2008–2009).
- **ממה נלמד:** חיפוש לפי נושאים, ועמ' 1–3. חלקי.

### 14. BIN There, Done That
- **פרסום:** ‏19.3.2020, ‏Counterpoint Global. [PDF](https://12mv2.com/wp-content/uploads/2024/04/20-03-19-bin-there-done-that__how-to-reduce-the-sources-of-forecasting-error.pdf) · **מקור:** עותק באתר המראה 12mv2.com, שהארכיון של המחבר מקשר אליו. נקרא ב־15.12.2026.
- **רעיונות:**
  - הורדת רעש יעילה בערך פי 2 מהורדת הטיה או מהוספת מידע (מצוטט אצל Mauboussin ו־Callahan, ‏2020).
  - מורידים רעש בשלוש דרכים: מיצוע, אלגוריתם או רשימת בדיקה, ו־MAP.
  - גודל פוזיציה יכול להיות אלגוריתמי.
- **מספרים:**
  - אנשים בטוחים ב־70% וצודקים ב־60%.
  - הפער של ה־superforecasters: ‏50% רעש, ‏25% הטיה, ‏25% מידע.
  - ‏50 רואי חשבון על אותו תיק מס: מדד רעש של 20%.
- **לא נקרא:** עמ' 10–19.

## טבלת סטטוס
| מסמך | תאריך | סטטוס | ממה |
|---|---|---|---|
| The Importance of Expectations | 21.8.2012 | נלמד | PDF, עמ' 1–14 |
| The Base Rate Book | 26.9.2016 | חלקי | עמ' 1–30, ‏68–79, ‏82–89 |
| Measuring the Moat (Credit Suisse) | 1.11.2016 | חלקי | עמ' 1–9, ‏48–52 |
| Market-Expected Return on Investment | 14.4.2021 | נלמד | עמ' 1–16 |
| ROIC and the Investment Process | 6.6.2023 | חלקי | עמ' 1–11 |
| ROIC and Intangible Assets | 9.11.2022 | חלקי | עמ' 1–6 |
| Intangibles and Earnings | 12.4.2022 | חלקי | עמ' 1–5 |
| Total Shareholder Return | 24.10.2023 | חלקי | עמ' 1–17 |
| Capital Allocation | 15.12.2022 | חלקי | עמ' 1–4, ‏30–45 |
| The Math of Value and Growth | 9.6.2020 | חלקי | עמ' 1–7 |
| What Does a P/E Multiple Mean? | 29.1.2014 | חלקי | עמ' 1–4 |
| Economic Returns, Reversion to the Mean, and TSR | 6.12.2013 | חלקי | עמ' 1–4 |
| Untangling Skill and Luck | 15.7.2010 | חלקי | חיפוש לפי נושאים, עמ' 1–3 |
| BIN There, Done That | 19.3.2020 | חלקי | עמ' 1–9 |
| Probabilities and Payoffs | 2025 | לא נלמד | 403, ואין עותק בארכיון |
| Bayes and Base Rates (ו־2.0) | 2026 | לא נלמד | 403 |
| Measuring the Moat (Counterpoint Global) | 2024 | לא נלמד | 403 |
| Capital Allocation (Updated) | 2025 | לא נלמד | 403 |
| Opportunities and Expectations | 2026 | לא נלמד | 403 |
| Competitive Advantage Period | 2026 | לא נלמד | 403 |
| Drawdowns and Recoveries | 2025 | לא נלמד | 403 |
| Expectations Investing (ספר) | 2021 | לא נלמד | בתשלום |
