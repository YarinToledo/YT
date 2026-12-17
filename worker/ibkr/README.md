# IBKR worker

Runs next to TWS or IB Gateway (paper account, read-only API) and pushes market data to Supabase: a hot-stocks snapshot,
the after-close scan with daily bars, the first 30 minutes of the session, and (with `DAY_PLAN=1`) 5-minute session bars
for **Today's trading plan**. It never places, changes or cancels orders, and it connects with `readonly=True`.
It also checks the account: when TWS is logged in to a live account (ids not starting with D) that is not listed in
`WORKER_ALLOWED_ACCOUNTS`, it disconnects, logs an error and tries again every minute. With the list empty (the
default) it never reads a live session. To run it on the real account, read-only, see
[חשבון אמיתי בקריאה בלבד](#חשבון-אמיתי-בקריאה-בלבד).

## One-time setup

1. **Supabase**
   - SQL Editor → run `supabase/migrations/20261120000000_market_signals.sql`.
   - Edge Functions → Secrets → add `INGEST_SECRET` (generate: `openssl rand -hex 32`).
   - Edge Functions → Deploy a new function → Via Editor, name `ingest`, paste `supabase/functions/ingest/index.ts`.
2. **IBKR (Client Portal on the web)**
   - Settings → Paper Trading Account → enable sharing real-time market data with the paper account.
   - Make sure the live account has US stock market data subscriptions (scanners and historical bars need them).
3. **Server** (Ubuntu 24.04, 2 GB RAM, e.g. Hetzner / DigitalOcean):
   ```bash
   curl -fsSL https://get.docker.com | sh
   git clone https://github.com/YarinToledo/YT.git && cd YT/worker/ibkr
   cp .env.example .env && nano .env      # paper login, Supabase URL + anon key, INGEST_SECRET
   chmod 600 .env
   docker compose up -d --build
   docker compose logs -f worker          # expect "connected to IB Gateway" and "pushed 1 rows (heartbeat)"
   ```

### Updating the IB Gateway image

`docker-compose.yml` pins `ghcr.io/gnzsnz/ib-gateway` to a version tag and its digest. The image runs with the IBKR
login, so a moved tag must not change it silently. To update it:

1. Pick a tag from the [releases](https://github.com/gnzsnz/ib-gateway-docker/releases) (`stable` follows IBKR's
   stable Gateway, `latest` the newest one) and read its notes.
2. Read the tag's digest. Either `docker buildx imagetools inspect ghcr.io/gnzsnz/ib-gateway:<tag>` (the top `Digest:`),
   or with no Docker:
   ```bash
   T=$(curl -s "https://ghcr.io/token?scope=repository:gnzsnz/ib-gateway:pull" | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])')
   curl -sI -H "Authorization: Bearer $T" -H 'Accept: application/vnd.oci.image.index.v1+json' \
     https://ghcr.io/v2/gnzsnz/ib-gateway/manifests/<tag> | grep -i docker-content-digest
   ```
3. Put `<tag>@sha256:<digest>` in `docker-compose.yml`, update the comment's date, and open a PR (qa reviews it).
   `test_docker.py` fails when the image is not pinned to a digest.
4. On the server: `docker compose pull ib-gateway && docker compose up -d ib-gateway`, then check the worker log for
   "connected to IB Gateway".

## Running on a Mac instead (no server)

1. Install Python 3.12 from python.org.
2. Open TWS (or IB Gateway) and log in with the **paper** username. In TWS: File → Global Configuration → API → Settings:
   tick *Enable ActiveX and Socket Clients* and *Read-Only API*, socket port **7497**, *Allow connections from localhost only*.
3. `cp .env.example .env`, fill in the Supabase values and `INGEST_SECRET`, and uncomment `IB_HOST=127.0.0.1`, `IB_PORT=7497`.
   The TWS login itself is not needed in `.env` when you log in to TWS by hand.
4. `./run-local.sh`: keep it running during US market hours. It keeps the Mac awake while it runs
   (`caffeinate -ims`: no idle sleep, no system sleep while on power; closing the lid still sleeps a MacBook unless an
   external display is attached). Only one copy can run (TWS accepts one connection per client id): a second start
   exits with "already running" (`.worker.pid` lock).

### Start at login (launchd)

Instead of a terminal, macOS can run the worker in the background: it starts at login and restarts within a minute if
it stops. Stop any copy running in a terminal first (Ctrl+C), then:

```bash
worker/ibkr/launchd/install.sh     # copies com.tradepilot.worker.plist to ~/Library/LaunchAgents with this folder's path, then launchctl bootstrap
launchctl print gui/$(id -u)/com.tradepilot.worker | grep -E 'state|pid|last exit'
tail -f worker/ibkr/worker.log
worker/ibkr/launchd/uninstall.sh   # launchctl bootout and remove the plist
```

- TWS still has to be open and logged in; until it is, the worker retries the connection on its own.
- Output also goes to `launchd.out.log` / `launchd.err.log` here (cut when over 5 MB at a start); `worker.log` is the
  rotating log.
- With the repo under ~/Downloads, ~/Documents or ~/Desktop, macOS may refuse launchd access ("Operation not
  permitted" in `launchd.err.log`): add `/bin/bash` under System Settings → Privacy & Security → Full Disk Access, or move
  the repo elsewhere and run `install.sh` again.
- After editing `worker.py`, restart it: `launchctl kickstart -k gui/$(id -u)/com.tradepilot.worker`.

### Wake the Mac before the session (optional)

`caffeinate` keeps an awake Mac awake but does not wake a sleeping one. To have it wake (or power on) every weekday
before the gap job (09:35 New York = 16:35 Israel), run once yourself:

```bash
sudo pmset repeat wakeorpoweron MTWRF 15:15:00   # Mac local (Israel) time; check with: pmset -g sched
sudo pmset repeat cancel                          # to remove it
```

The worker only runs after you log in (it is a LaunchAgent) and TWS needs a logged-in session, so this helps when the
Mac sleeps with you logged in. 15:15 also covers the weeks when the two countries' clock changes differ and the session
opens at 15:30 Israel time.

### Restarts during the day

The once-a-day jobs that finished (after-close scan, opening bars, gap job, ORB, final sweep with `day-plan eod`, long-term
closes) are kept in `.done_jobs.json` for the current New York day, so a restart does not run them again (no second
round of requests or duplicate Telegram message). A file from another day, or one that cannot be read, is ignored (the
latter with a warning in the log). To run a job again on purpose, delete the file before restarting.

## Settings (.env)

| Variable | Default | What it does |
|---|---|---|
| `DAY_PLAN` | `0` | `1` turns on the day-plan jobs: the gap job, the cycle (`CYCLE_MIN`), discovery, the final sweep, `session_bars` rows and the calls to the `day-plan` Edge Function. Keep `0` until the day-plan migration and function are deployed: the `ingest` function rejects `session_bars` before that. |
| `ORB` | `0` | `1` turns the Opening Range Breakout back on (9:36). It is not a course strategy and its ~40 requests compete with the gap job. |
| `CYCLE_MIN` | `15` | Minutes between plan cycles: `5`, `10` or `15` (anything else is 15). Hot and discovery follow it, but never more often than every 10 minutes. The data is 15–20 minutes late, so a faster cycle adds little and costs request slots: at 15 a quiet stretch takes ≈23 requests per 10 minutes instead of ≈34. |
| `HIST_CAP_10M` | `54` | Historical-data requests per 10 minutes. IBKR allows 60; after a pacing error (162) the worker halves the cap for 10 minutes. |
| `LT_PRICES` | `0` | `1` turns on the evening daily closes for the long-term planner (see "Long-term closes"). Keep `0` until the long_term migration and the `long-term` function are deployed. |
| `LT_PRICE_BUDGET` | `300` | Symbols the job asks `price_plan` for each evening (at most 2000). |
| `LT_PACE_PER_10MIN` | `60` | The long-term job's own historical requests per 10 minutes (A), on top of `HIST_CAP_10M`. |
| `ALERTS` | `1` | `0` turns the Telegram messages off (scan-alert, and day-plan's `send`). |
| `DAILY_EXTRA` | – | Comma-separated symbols always in the after-close scan. |
| `DAILY_CANDIDATES`, `HOT_ROWS`, `ORB_CANDIDATES` | 40, 15, 40 | Scanner sizes. |
| `BACKUP_SOURCE` | – | A backup source of 5-minute bars (`backup.py`) for the session hours when IBKR gives no data (another login holds it, TWS lost IBKR, or TWS is down): once per cycle SPY and the plan symbols are fetched from it and pushed as `session_bars` with `source: "backup"`, and the heartbeat gains a `backup` field. Needs `DAY_PLAN=1`. **No provider is registered yet**, so any value only logs a warning and changes nothing. |
| `IB_HOST`, `IB_PORT`, `IB_CLIENT_ID` | `ib-gateway`, `4004`, `17` | Where TWS / IB Gateway listens. Only one process can use a client id. TWS defaults: **7497** paper login, **7496** live login; IB Gateway 4002 / 4001; the Docker image 4004 / 4003. |
| `WORKER_ALLOWED_ACCOUNTS` | – | Comma-separated **live** account ids (e.g. `U1234567`) the worker may connect to, read-only. Empty: paper only. Every live account of the session must be listed; ids are never logged in full. |

## Data delay

Without a real-time **API** market-data subscription, IBKR serves historical bars to the API about **15 minutes late**
(the 14:45 bar is the newest at 15:00), `keepUpToDate` sends no updates, real-time bars fail with error 420 and quotes
come back empty. The worker therefore:

- waits for bars by asking SPY first: the gap job needs the 09:30 bar complete (≈09:50), the opening bars need the 09:55
  bar complete (≈10:16), and the after-close scan runs at 16:30 so the day's daily bar is final;
- treats the newest bar of each request as still forming (`m5_live`) and labels every `session_bars` row with `as_of`,
  `lag_s` and `delayed`; the heartbeat carries the same lag and a `stale` flag when bars stop coming.

Real-time data needs a US real-time market-data subscription with API access on the **live** IBKR account, shared to
the paper account (Client Portal → Settings → Paper Trading Account). Once it is active the lag drops to seconds and
the "delayed" labels go away; no code change is needed.

## Schedule

New York time. Israel is New York + 7 hours (+6 in the weeks when the two countries' daylight-saving dates differ, in
March and around the end of October). The worker follows the NYSE calendar: no jobs on weekends and holidays, and on
half days (13:00 close) the jobs tied to the close move with it.

| New York | Israel (Dec) | Job | Half day (NY) |
|---|---|---|---|
| every 15 min, any day | | heartbeat (v2: phase, lag, stale, request budget, focus, recent errors) | same |
| 9:35:20, then every 60 s until the 9:30 bar is complete (≈9:50), up to 10:30 | 16:35 | **gap job** (`DAY_PLAN=1`): gap scanners, 5-min bars of the gap candidates (3 days), plan symbols and SPY → `session_bars` → `day-plan live` | same |
| 9:36–10:30, every 3 min | 16:36 | ORB (`ORB=1` only) | same |
| every 5 min (boundary + 20 s) after the gap job, to 16:15 | 16:55–23:15 | **cycle** (`DAY_PLAN=1`): 5-min bars of the symbols in focus → `session_bars` → `day-plan live` → heartbeat | to 13:15 |
| 9:45–15:30, every 10 min | 16:45–22:30 | **discovery** (`DAY_PLAN=1`): gainers/losers scan, ±8% movers join the focus for an hour | to 12:30 |
| 9:50–16:05, every `CYCLE_MIN` (at least 10 min) | 16:50–23:05 | hot-stocks snapshot (requests never wait; with `DAY_PLAN=1` bars the last cycle fetched (`CYCLE_MIN` + 2 minutes) are reused; it and discovery skip one run while the opening bars are due) | to 13:05 |
| from 10:01, every 5 min until 11:30, once the 9:55 bar is complete (≈10:16) | ≈17:16 | `opening_bars` → scan-alert "open". Symbols without a request slot are fetched on the next try; "open" waits for them until the last try | same |
| 16:20:20 (missing symbols retried every 5 min, up to 2 h) | 23:20 | **final sweep** (`DAY_PLAN=1`) → `day-plan eod` | 13:20:20 |
| 16:30 (retries every 10 min until 20:00; missing symbols are fetched again first) | 23:30 | after-close scan → `daily_scan` → scan-alert "close" (with `DAY_PLAN=1`: `day-plan preopen`, falling back to "close" only when that call fails) | 13:30 |

The **focus** is the list the cycle polls: the plan symbols from the last `preopen` reply (or, without one, QQQ, SPY,
IWM, `DAILY_EXTRA` and the recent big movers; at most 14), SPY, the gap candidates, `day-plan`'s watch hints
(every 5 or 10 minutes, 0 = drop) and discovered movers. Hints lapse after 30 minutes (movers after an hour) unless
renewed; if `day-plan` cannot be reached the worker keeps the plan symbols and SPY.

**Request budget** (`pacer.py`): at most `HIST_CAP_10M` historical requests in any 10 minutes, no identical request
within 15 s, at most 5 per contract in 2 s. Priorities: the gap job and final sweep wait up to 60 s for a slot, plan
symbols up to 30 s, candidates never wait (they move to the next cycle) and discovery pauses after a pacing error.
Requests that wait stand in one line, by priority and then arrival, so a batch is served in its own order and later
requests cannot take the slots it waits for. The opening bars and ORB are an intraday batch (PB): it leaves the gap
job and the plan cycle a share of 20 requests in every 10 minutes (their requests already in the window count toward
it, so the batch still gets the other 34), and the plan symbols go ahead of it in line (the cycle lines up SPY and the
plan symbols first). So the cycle keeps fetching the plan while ~100 opening symbols load in about 30 minutes
(until this, the cycle got no slot for about 15 minutes after 10:16). An opening request may wait 15 minutes; an ORB
request 4 (40 candidates, 34 slots: the rest are skipped, so the job ends inside its 8 minutes). While the batch waits,
candidates and discovery leave the share free too. The after-close scan (P1, no cycle runs then) lets each request
wait 35 minutes (four windows, ~200 symbols) and fetches the index ETFs, `KEEP` and `WATCH` first.
A symbol that still gets no slot is logged and fetched on the job's next try.

**After-close scan symbols:** the four TWS scanners from $1 (TOP_PERC_GAIN, HOT_BY_VOLUME, MOST_ACTIVE,
TOP_OPEN_PERC_GAIN), the lesson-3 gainers and losers (price > $10, volume > 500K, kept when the day moved at least 7%:
`TOP_PERC_GAIN_10`, `TOP_PERC_LOSE`), QQQ, SPY and IWM (`INDEX`), `DAILY_EXTRA` (`WATCH`), big movers of the last 5
days (`RECENT_MOVER`, at most 30 not already in the scan, newest first) and the day plan's open multi-day plans (`KEEP`).

**Reconnects:** while TWS is unreachable the worker tries again after 30 s, then every minute, and logs the first
failure of a streak (or a new error) only.

**Data held by another login:** the paper login shares the live login's market data. When the live account is opened on
another device, IBKR gives the data to it and refuses the worker's requests (error 162 "Trading TWS session is connected
from a different IP address") while TWS stays connected. The worker then stops its jobs, asks for SPY once a minute three times, then after 2, 4 and every 5 minutes (every
15 minutes outside the session), and goes on as soon as bars arrive. When the data comes back during the session, one catch-up cycle runs at once (the plan symbols), and the
opening bars wait for it. Meanwhile the heartbeat says `connected: false,
blocked: true`, so the watchdog sends its Telegram message once this has lasted 10 minutes of the session. To avoid it:
trade on this Mac (live and paper on one machine share the data) or use a second IBKR username for trading.
If no other device is logged in, check the Mac's network: on an iPhone hotspot (an address like 172.20.10.x) or a VPN,
TWS's connections to IBKR's servers may leave from different public addresses, which can look like a second login.
Unconfirmed (15.12.2026: 162 on the hotspot with no other device, per Yarin); try a home network first.

**Catching up:** each cycle fetches the whole day's 5-minute bars, so the first one after an outage fills the gap. Opening
bars whose window (to 11:30) passed without data are fetched later, up to the final sweep, without the "open" message.
The gap job is not repeated after 10:30. A change between "data arrives" and "no data" is reported at once.

**Connection state (`conn` in the heartbeat):** one word for what is wrong and who has to act; the first match wins:
`live_account` (TWS is logged in to a non-paper account, refused: log in to paper), `tws_down` (no TWS session: open TWS
and log in), `ibkr_link` (TWS lost IBKR, 1100: usually the internet), `other_ip` (162: log out of IBKR on the phone, the
website or another computer; check the Mac is not on a hotspot or VPN), `no_slot` (fine, symbols wait for a request slot: nothing to do), `ok`. `conn_since` is
when it last changed. A change sends a beat at once, except between `ok` and `no_slot`, which rides on the regular beat.

## חשבון אמיתי בקריאה בלבד

ברירת המחדל: ה־worker עובד רק מול paper, ומתנתק מכל חשבון אמיתי. כדי שיעבוד מול TWS שמחובר למשתמש האמיתי (live), צריך
לרשום את מספר החשבון ב־`WORKER_ALLOWED_ACCOUNTS`. גם אז הוא **קריאה בלבד**:

- הוא מתחבר עם `readonly=True` (בדיקה ב־`test_worker.py`).
- `test_readonly.py` נכשל אם הקוד של ה־worker עצמו (כל קובץ ב־`worker/ibkr`) קורא לשליחה או ביטול של הוראות (`placeOrder`, `cancelOrder`,
  `reqGlobalCancel`, `bracketOrder`, `exerciseOptions` ועוד) או לנתוני החשבון (`reqPositions`, `reqAccountUpdates`,
  `reqAccountSummary`, `reqPnL`, `reqExecutions`, `reqCompletedOrders` ועוד).
- מספר החשבון לא נכתב ללוג ולא נשלח ל־Supabase במלואו, רק מוסתר (`U1***67`).
- **מה בכל זאת קורה בחיבור:** הספרייה ib_async ‏(2.1.0) מבקשת מ־TWS את רשימת הפוזיציות בכל חיבור, ואי אפשר לכבות
  את זה. הקוד של ה־worker לא קורא אותן, והן לא נשלחות לשום מקום. השאר כבוי: ה־worker מתחבר עם
  `fetchFields=StartupFetch(0)`, כך שאין מנוי לעדכוני חשבון, אין executions ואין הוראות. הלוגרים של ib_async
  מוגדרים ל־WARNING, כי ברמת INFO הם כותבים כל פוזיציה עם מספר החשבון המלא. כך זה לא מגיע ל־`worker.log`
  (בדיקה ב־`test_worker.py`). זה נכון גם ל־paper וגם לחשבון שנדחה, כי הבדיקה של החשבון מגיעה אחרי החיבור.
- חשבון אמיתי שלא ברשימה נדחה בדיוק כמו היום: התנתקות, שגיאה בלוג, ו־`conn: "live_account"` ב־heartbeat.

ההגנה השלישית היא **Read-Only API** בתוך TWS עצמו: TWS חוסם כל הוראה שמגיעה דרך ה־API, גם אם הקוד ישתנה. ה־API של
TWS לא מאפשר לבדוק מהקוד אם הסימון פעיל (אין קריאה שמחזירה את ההגדרה; הדרך היחידה לראות אותה מבחוץ היא לנסות לשלוח
הוראה, וזה בדיוק מה שאסור). לכן זה **צעד ידני**, והוא חובה לפני המעבר.

### לסמן Read-Only API ב־TWS (פעם אחת, במשתמש האמיתי)

1. פתח את TWS והתחבר עם המשתמש **האמיתי**.
2. **File → Global Configuration** (ב־Mac לפעמים **Edit → Global Configuration**) → בצד שמאל **API → Settings**.
3. סמן **Read-Only API**.
4. באותו מסך: **Enable ActiveX and Socket Clients** מסומן, **Allow connections from localhost only** מסומן,
   ו־**Socket port** הוא **7496** (ברירת המחדל של המשתמש האמיתי. אפשר גם להשאיר 7497, ואז `IB_PORT` נשאר 7497).
5. **Apply** ואז **OK**.
6. בדיקה: סגור את TWS, פתח מחדש, התחבר, וודא שהסימון עדיין שם. ההגדרות נשמרות לכל משתמש בנפרד, אז הסימון במשתמש
   ה־paper לא מכסה את המשתמש האמיתי.

### להגדיר את ה־worker

ב־`worker/ibkr/.env` (לא נכנס ל־git):

```bash
IB_HOST=127.0.0.1
IB_PORT=7496                         # הפורט שמופיע ב־TWS של המשתמש האמיתי (7496 כברירת מחדל)
WORKER_ALLOWED_ACCOUNTS=U1234567     # מספר החשבון האמיתי, מלא. כמה חשבונות: מופרדים בפסיק
```

את מספר החשבון רואים בפינה העליונה של TWS או ב־Client Portal. אם ב־TWS יש יותר מחשבון אחד, צריך לרשום את כולם, אחרת
ה־worker יתנתק.

### רשימת מעבר (רק אחרי אישור של ירין ואחרי qa)

1. ה־PR הזה ממוזג, ו־`git pull` בתיקייה הראשית `/Users/yarintoledo/code/TradePilot`.
2. Read-Only API מסומן במשתמש האמיתי, ושרד הפעלה מחדש של TWS (למעלה).
3. גיבוי: `cp worker/ibkr/.env worker/ibkr/.env.paper-backup`.
4. ב־`.env`: `IB_PORT=7496` ו־`WORKER_ALLOWED_ACCOUNTS=<מספר החשבון>`.
5. לצאת מ־TWS של paper, ולהתחבר ל־TWS עם המשתמש האמיתי.
6. להפעיל מחדש את ה־worker (`launchctl kickstart -k gui/$(id -u)/com.tradepilot.worker`).
7. בלוג (`worker/ibkr/worker.log`) צריכה להופיע שורה
   `connected to IB Gateway at 127.0.0.1:7496 (live account U1***67, allowed by WORKER_ALLOWED_ACCOUNTS; read-only)`.
   אם מופיע `not in WORKER_ALLOWED_ACCOUNTS`, מספר החשבון ב־`.env` לא תואם.
8. בתוך 5 דקות: דף מצב המערכת באתר מראה TWS **מחובר**, וזמן הנתונים מתקדם.
9. לא לשלוח הוראה כדי "לבדוק" את החסימה.

**מסחר במקביל:** משתמש אחד ב־IBKR מחזיק סשן מסחר אחד. אם תתחבר עם אותו משתמש ב־IBKR Mobile, באתר או ב־TWS אחר,
IBKR ישאל אם לסגור את הסשן הקודם, וזה ינתק את ה־TWS שה־worker יושב עליו. אפשר לסחור מאותו TWS על ה־Mac (ה־worker
רק קורא). לסחור מהטלפון בלי לנתק: צריך משתמש שני, עם מנויי נתונים משלו.

### חזרה ל־paper (rollback)

1. ב־`.env`: למחוק את `WORKER_ALLOWED_ACCOUNTS` (או להשאיר ריק) ולהחזיר `IB_PORT=7497`.
   (או: `cp worker/ibkr/.env.paper-backup worker/ibkr/.env`.)
2. לצאת מ־TWS האמיתי ולהתחבר עם משתמש ה־paper.
3. להפעיל מחדש את ה־worker, ולוודא בלוג `connected to IB Gateway at 127.0.0.1:7497` בלי "live account".

עם רשימה ריקה הקוד מתנהג בדיוק כמו לפני השינוי: כל חשבון אמיתי נדחה.

## Long-term closes (`LT_PRICES=1`)

Daily closes for **Long-term plan** (`/long-term`), in `ltprices.py`. Off by default; with `LT_PRICES` unset nothing
changes.

- **When:** weekdays, 16:45–22:00 New York (23:45–05:00 Israel in December), once the after-close scan is done, or from
  17:15 without it; once a day. A run that got no plan or whose post failed is tried again 30 minutes later inside the
  window; a closed session (holiday) answers an empty plan and counts as done.
- **What:** `long-term` `{mode:"price_plan", budget}` → for each symbol daily regular-hours TRADES bars
  (`reqHistoricalDataAsync` only: `5 Y` when the server holds fewer than 250 closes, else `10 D`) →
  `long-term` `{mode:"prices", rows:[{s, bars:[[day, close]], err?}]}`, at most 25 rows per request, with the same
  `x-ingest-secret` header as `ingest`. Today's bar is sent only once it is final (close + 15 minutes).
- **Symbols:** the server sends both the app symbol and the IBKR one; share classes use a space (`BRK.B` → `BRK B`).
- **Pacing:** the job has its own limit (`LT_PACE_PER_10MIN`) and also goes through the worker's shared pacer at the
  candidates' priority, so the day jobs' requests go first. A pacing error (162/366) pauses the job for 10 minutes and
  the symbol is tried once more. 300 symbols take about 50–60 minutes. A symbol IBKR does not know (error 200) is sent
  with `err: "no_contract"` and the server skips it for 7 days; other errors are sent as their code.
- **By hand:** `python worker.py --lt-prices` runs it once now (`--all`: budget 2000, the whole universe). It connects
  with the same `IB_CLIENT_ID` as the running worker, so stop the worker first or run it with another
  `IB_CLIENT_ID`; its requests count against IBKR's limit together with the worker's.
- **Setup:** the long_term migrations and the `long-term` function (root README), `INGEST_SECRET` set there too, then
  `LT_PRICES=1` in `.env` and restart the worker.

## NYSE calendar

`nyse.py` reads `nyse_calendar.json`, which `npm run sync:shared` in apps/web writes from `marketClock.ts`, so the app
and the worker use the same holidays and early closes. Without the file, or for a year it does not cover, every weekday
counts as a full session and the worker logs one warning.

## Local files (gitignored)

`.daily_symbols.json` (the scan's symbols for the opening bars), `.daily_movers.json` (big movers, 5 days),
`.daily_context.json` (70 daily bars per scanned symbol, for `session_bars`), `.next_symbols.json` (the `preopen`
reply), `.done_jobs.json` (today's finished once-a-day jobs), `.worker.pid` (the single-copy lock), `worker.log` and,
under launchd, `launchd.out.log` / `launchd.err.log`.

## Tests

`python3 -m unittest discover -p 'test_*.py'` in this folder (no TWS or network): the pacer, session bars, the calendar,
the schedule, the `DAY_PLAN=0` default, the gainers/losers filter, ORB, the long-term closes (`test_ltprices.py`), and a check that no source file calls an order
function.

## Deploy the day plan

`DAY_PLAN=1` needs the database and the functions first (details in the root README, "Deploy the day plan"):

1. Supabase SQL Editor → run `supabase/migrations/20261202020000_day_plan.sql` (before deploying `ingest`).
2. `npm run sync:shared` in apps/web, then deploy the Edge Functions `ingest`, `scan-alert` and `day-plan`.
   Secrets (names only): `INGEST_SECRET`; `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (scan-alert, day-plan);
   optional `APP_URL`. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` come with Supabase.
3. Set `DAY_PLAN=1` in `.env` and restart the worker (`./run-local.sh`, or `docker compose up -d`).
4. Test: `python worker.py --day-plan-test` should print "day-plan test: sent" and a test message arrives in Telegram.
   The worker log shows `day-plan live: {"ok":true,…}` after each cycle and `day-plan preopen` after the
   after-close scan.

The worker reads `nextDay`, `symbols` (`every` 5 or 10) and `keep` from the `preopen` reply (saved to
`.next_symbols.json`) and `watch` (`every` 0, 5 or 10) from the `live` reply. If `day-plan` fails, `preopen` falls back to
the scan-alert "close" message and the cycle keeps the plan symbols and SPY. Assumed (A): at most 30 Telegram messages
a day; share counts only with a dollar risk unit in the app's settings.

## Telegram alerts

After the after-close scan (16:30 ET) and once the first 30 minutes of the session are complete (≈10:16 ET with
delayed data) the worker asks the `scan-alert` Edge Function to send a Telegram message: setups that meet every daily
rule, and the day-after entry levels from the first 30-minute candle. The function runs the app's own scanner code
(`npm run sync:shared` in apps/web copies it into `supabase/functions/_shared/scan`).

Setup: create a bot with @BotFather, send it any message, then set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in
Supabase → Edge Functions → Secrets, deploy `scan-alert`, and run `python worker.py --alert-test`.
`ALERTS=0` in .env turns the alerts off. With `DAY_PLAN=1`, `python worker.py --day-plan-test` asks the `day-plan`
function for its test message.
