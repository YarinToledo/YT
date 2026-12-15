/** Hebrew for the Today screen (pages/Today.tsx). */
export const TODAY_HE: Record<string, string> = {
  'Open risk': 'סיכון פתוח',
  'Alerts today': 'התראות היום',
  'No alerts today.': 'אין התראות היום.',
  'Open the full plan': 'לתוכנית המלאה',
  'Open risk management': 'לניהול הסיכונים',
  'All alerts': 'לכל ההתראות',
  '1 more row in the full plan': 'עוד שורה אחת בתוכנית המלאה',
  '{n} more rows in the full plan': 'עוד {n} שורות בתוכנית המלאה',
  'Not checked: the account data did not load.': 'לא נבדק: נתוני החשבון לא נטענו.',
}

/** The keys the Today screen adds (the test checks each has Hebrew). */
export const TODAY_KEYS: readonly string[] = Object.freeze(Object.keys(TODAY_HE))
