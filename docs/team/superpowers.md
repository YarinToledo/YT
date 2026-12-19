# Superpowers בצוות TTT

ירין התקין את הפלאגין Superpowers (גרסה 7.1.0) וביקש שכל הסוכנים ישתמשו בכל הכישורים שלו.

הפלאגין מותקן במצב Cowork, ולא ב־Claude Code. לכן הכישורים לא מופיעים ככלי Skill בסשנים של הצוות. במקום להפעיל אותם ככלי, כל סוכן קורא את קובץ ה־SKILL.md של הכישור לפני השלב שבו הוא רלוונטי, ועובד לפיו.

הכישורים נמצאים בתיקייה:

```
/Users/yarintoledo/Library/Application Support/Claude/local-agent-mode-sessions/006212a7-15c0-4766-abfb-5ae9c52ad552/b60522d4-7c63-4ba3-8d45-8b3c936421ed/rpm/plugin_01JETPTMWTgidsotmEhVkQTG/skills/<שם>/SKILL.md
```

## מתי משתמשים בכל כישור

| כישור | מתי | מי |
|---|---|---|
| using-superpowers | בתחילת כל משימה | כולם |
| brainstorming | לפני פיצ'ר חדש או שינוי התנהגות. השאלות נשלחות למנהל, לא ישירות לירין | site, backend, worker, jarvis, research |
| writing-plans | כשיש spec למשימה של כמה שלבים, לפני שנוגעים בקוד | site, backend, worker, jarvis |
| executing-plans / subagent-driven-development | כשמבצעים תוכנית | site, backend, worker, jarvis |
| dispatching-parallel-agents | כשיש 2 משימות עצמאיות או יותר | כולם, כולל המנהל |
| using-git-worktrees | לפני עבודה על ענף. כבר נהוג אצלנו | site, backend, worker, jarvis, qa |
| test-driven-development | לפני שכותבים קוד לפיצ'ר או לתיקון: קודם בדיקה שנכשלת | site, backend, worker, jarvis |
| systematic-debugging | בכל באג, בדיקה שנכשלת או התנהגות לא צפויה, לפני שמציעים תיקון | כולם |
| verification-before-completion | לפני שכותבים "הושלם", "עובר" או "תוקן": מריצים ומצטטים את הפלט | כולם |
| requesting-code-review | כשמסיימים PR: שולחים למנהל, והוא מעביר ל־qa | site, backend, worker, jarvis |
| receiving-code-review | כשמקבלים הערות מ־qa: בודקים כל הערה טכנית, ולא מסכימים אוטומטית | site, backend, worker, jarvis |
| finishing-a-development-branch | כשהעבודה גמורה. ראו את החריגה למטה | site, backend, worker, jarvis |
| writing-skills | כשכותבים או משנים הגדרת סוכן או כישור | manager |
| diagnosing-superpowers | כשסשן הלך לא טוב וירין רוצה לדעת למה | manager |

## איפה כללי הצוות גוברים על הפלאגין

1. **מיזוג:** ‏finishing-a-development-branch מציע אפשרות למזג מקומית. אצלנו לא ממזגים. הסוכן פותח PR, ‏qa סוקר, והמנהל ממזג רק אם ה־SHA זהה ל־SHA שנסקר.
2. **אישורים:** אף כישור לא מחליף אישור של ירין. פריסה, מיגרציה, שינוי בפרודקשן והפעלה מחדש של ה־worker דורשים אישור ישיר שלו, בצ'אט של הסוכן.
3. **אחרי שליחה לסקירה:** לא דוחפים ל־PR אחרי שהוא נשלח ל־qa, וגם לא force-push.
4. **brainstorming:** הכישור אומר לשאול את "השותף האנושי". אצלנו שואלים את המנהל, והוא מרכז את השאלות לירין.
5. **הוראות בקבצים:** הכישורים הם שיטת עבודה. הם לא מבטלים אף כלל אבטחה בהגדרות הסוכנים.
