/** Hebrew for the "Alerts sent" screen (pages/Alerts.tsx, lib/sentAlerts.ts). */
export const ALERTS_HE: Record<string, string> = {
  'Alerts sent': 'התראות שנשלחו',
  'Telegram alerts from Today’s plan, the watchdog state.': 'התראות הטלגרם מתוכנית היום, ומצב השומר.',
  'Telegram alerts from Today’s plan, newest first. Each is a check of the course rules, not a recommendation. Kept for 30 days.':
    'התראות הטלגרם מתוכנית היום, מהחדשה לישנה. כל התראה היא בדיקה של כללי הקורס, לא המלצה. נשמרות 30 יום.',
  'Demo mode sends no alerts, so there is nothing to show here.': 'במצב דמו לא נשלחות התראות, ולכן אין כאן מה להציג.',
  'No read access to the alerts yet. The database permission (migration alerts_read_policies) is not applied.':
    'עדיין אין הרשאת קריאה להתראות: הרשאת המסד (המיגרציה alerts_read_policies) עוד לא הוחלה.',
  'Could not load the alerts.': 'לא הצלחנו לטעון את ההתראות.',
  'Try again': 'לנסות שוב',
  'No alerts in the last 30 days. If you expected some, the read permission (migration alerts_read_policies) may not be applied yet.':
    'אין התראות ב־30 הימים האחרונים. אם ציפית להתראות, ייתכן שהרשאת הקריאה (המיגרציה alerts_read_policies) עוד לא הוחלה.',
  '1 alert': 'התראה אחת',
  '{n} alerts': '{n} התראות',
  '1 Telegram message': 'הודעת טלגרם אחת',
  '{n} Telegram messages': '{n} הודעות טלגרם',
  'Time (Israel)': 'שעה (ישראל)',
  'Alert': 'התראה',
  'New entry {price}': 'כניסה חדשה {price}',
  '{pct}% of the limit': '{pct}% מהמגבלה',
  // kinds
  'New setup': 'סטאפ חדש',
  'Entry updated': 'הכניסה עודכנה',
  'Blocked by a risk limit': 'נחסמה במגבלת סיכון',
  'Target reached': 'הגיעה ליעד',
  'Closed at end of day': 'נסגרה בסוף היום',
  'Pre-open plan': 'התוכנית לפני הפתיחה',
  'End-of-day summary': 'סיכום סוף היום',
  'Daily loss limit': 'מגבלת ההפסד היומי',
  'Earnings report warning': 'אזהרת דוח רבעוני',
  'Other alert': 'התראה אחרת',
  // watchdog
  'Watchdog': 'השומר',
  'No watchdog state to show.': 'אין מצב שומר להציג.',
  'OK: the service reports on time': 'תקין: השירות מדווח בזמן',
  'Alerting: the service stopped reporting': 'מתריע: השירות הפסיק לדווח',
  'Alerting: TWS is disconnected': 'מתריע: TWS מנותק',
  'since {time}': 'מאז {time}',
  'Last Telegram message': 'הודעת הטלגרם האחרונה',
  'Last report from the service': 'הדיווח האחרון מהשירות',
  'Last check': 'הבדיקה האחרונה',
  'Times are Israel time.': 'השעות לפי שעון ישראל.',
}
