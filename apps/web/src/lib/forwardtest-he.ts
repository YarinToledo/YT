/** Hebrew for the forward-test screen (pages/ForwardTest.tsx). */
export const FT_HE: Record<string, string> = {
  'Forward test': 'סיכום forward test',
  'Last 30 days': '30 ימים אחרונים',
  'Plans from {first} to {last}': 'תוכניות מ־{first} עד {last}',
  'Demo · sample plans of one day, not saved data': 'הדגמה · תוכניות לדוגמה של יום אחד, לא נתונים שמורים',
  'What the course rules would have done on market data, as the daily plan saved it. It is not a recommendation and not your fills. A win is a net R above 0, after costs.':
    'מה היו עושים כללי הקורס על נתוני השוק, כפי שתוכנית היום שמרה. זו לא המלצה ולא הביצועים שלך. הצלחה היא R נטו מעל 0, אחרי עלויות.',
  'Costs at a risk of {usd} a trade: {r} a round trip': 'עלויות בסיכון של {usd} לעסקה: {r} לכניסה ויציאה',
  'Costs not checked: no risk unit': 'עלויות לא נבדקו: אין יחידת סיכון',
  'Win rate {p}': 'הצלחה {p}',
  'Average R: gross {g} · net {n}': 'R ממוצע: ברוטו {g} · נטו {n}',
  'Net total: {r}': 'סה"כ נטו: {r}',
  'Break-even win rate by the target: {p}': 'אחוז הצלחה לאיזון לפי היעד: {p}',
  'Break-even win rate by the actual results: {p}': 'אחוז הצלחה לאיזון לפי התוצאות בפועל: {p}',
  'No quality: n={n}, {p}': 'ללא איכות: n={n}, {p}',
  'Not triggered: {a} · Open: {b}': 'לא הופעלו: {a} · פתוחות: {b}',
  'Closed without an R: {n}': 'נסגרו בלי R: {n}',
  'R above {max}R, not checked: {n}': 'R מעל {max}R, לא נבדק: {n}',
  '{q}: n={n}, {p}': '{q}: n={n}, {p}',
  'No trades yet: {list}': 'עדיין אין עסקאות: {list}',
  'Could not load the saved plans.': 'לא הצלחנו לטעון את התוכניות השמורות.',
}

/** The keys the screen adds (the test checks each has Hebrew; '{q}: n={n}, {p}' is the same in both). */
export const FT_KEYS: readonly string[] = Object.freeze(Object.keys(FT_HE).filter(k => k !== '{q}: n={n}, {p}'))
