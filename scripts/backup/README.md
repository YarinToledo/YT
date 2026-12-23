# Database backup

The Supabase free tier keeps no backups you can download, and the trade journal cannot be rebuilt from anywhere
else. Two independent copies:

## 1. In the app (any time)

Settings → Data → **Download full backup (JSON)**. One file `tradepilot-backup-YYYY-MM-DD.json`:
`{ version, exportedAt, tables: { trades: [...], cash_flows: [...], ... } }` with every row of your account in
account_settings (incl. prefs), trades, watchlist, cash_flows, research_*, lt_criteria, lt_inputs and
lt_sector_medians, lt_saved_scans and lt_scan_runs. Shared market data is not included.

## 2. Dump on the Mac (about weekly; checked daily at 10:00)

`backup-db.sh` runs `pg_dump --data-only` of the user-owned tables above (and research_theses) plus the day-plan
tables (market_signals, plan_alerts, plan_results, the permanent record of final plans, and worker_data_gaps, the
worker's minutes without data per session) into `~/TradePilot-backups/YYYY-MM-DD.sql.gz` and keeps the newest 12.
`apps/web/src/lib/backupCoverage.test.ts` fails when a migration adds a table with `user_id` that is not in its list.

- **Daily, skip when fresh:** launchd starts it every day at 10:00. It exits at once while the newest dump is under 7
  days old, so a failed or missed run is retried the next day instead of a week later. `BACKUP_FORCE=1` runs anyway.
- **Network retry:** right after the Mac wakes, DNS may not be ready (`could not translate host name`). A DNS or
  connection error is retried after 30s, 60s, 120s, 240s and 480s (6 attempts, about 15 minutes). Any other error
  (wrong password, permission) fails at once.
- **Alert:** when a run fails and no dump is newer than 8 days, a macOS notification says so. The text is fixed; it
  never holds the connection string. The log also says `ALERT`.
- **Log:** every line is stamped `[YYYY-MM-DD HH:MM:SS TZ]`, with a `start` and an `end (exit N)` line per run.

Setup, once:

1. `brew install libpq` (gives `pg_dump`; use a version at least as new as the project's Postgres, or
   `brew install postgresql@17`).
2. `cp scripts/backup/.env.example scripts/backup/.env` and set `SUPABASE_DB_URL` to the connection string from
   Supabase → Project Settings → Database (Session pooler URI, with the database password). Optional:
   `BACKUP_DIR`, `BACKUP_KEEP`. The file is gitignored; keep it that way.
3. Try it: `BACKUP_FORCE=1 scripts/backup/backup-db.sh` (without it, a dump under 7 days old means nothing to do).
4. Schedule it: `scripts/backup/install.sh` (installs `~/Library/LaunchAgents/com.tradepilot.backup.plist`;
   log in `~/Library/Logs/tradepilot-backup.log`). A run missed while the Mac sleeps runs on wake. After an update to
   these scripts (for example the move from weekly to daily), run `install.sh` again.

The `.env` is read as plain `KEY=value` lines, never run as shell, so `$`, `&`, `!` or a space in the line is not
expanded by the shell (surrounding quotes are optional and removed). The value is still a URI, though: inside the
password, percent-encode the characters that have a meaning in a URI, at least `%` → `%25`, `#` → `%23`, `@` → `%40`,
`/` → `%2F`, `?` → `%3F` and `:` → `%3A`. Otherwise pg_dump reads the URI wrongly (a `#` cuts it short, a bare `%`
is an invalid percent-encoded token).

The log (`~/Library/Logs/tradepilot-backup.log`) is private (600) and never holds pg_dump's error text, only its class
(`network`, `auth` or `other`): that text can contain the password. To see the full error, run `pg_dump` by hand in
Terminal with the same URL (the output stays on your screen).

**Repo under ~/Downloads, ~/Documents or ~/Desktop** (install.sh warns): macOS privacy protection may stop launchd's
`/bin/bash` from reading the script and `.env` there, so the scheduled run fails with `Operation not permitted` in the
log while a run from Terminal works. Add `/bin/bash` under System Settings → Privacy & Security → Full Disk Access, or
move the repo (e.g. to `~/code`) and run `install.sh` again. Check the log after the first scheduled run.

Remove the schedule: `launchctl bootout gui/$(id -u)/com.tradepilot.backup && rm ~/Library/LaunchAgents/com.tradepilot.backup.plist`.

### Restore

The dump is data only, and every user-owned row carries `user_id`, which references `auth.users`. A user signed up
again gets a **new** id, so restoring old rows under it fails on the foreign key and nothing is restored.

Always restore with `psql -v ON_ERROR_STOP=1 --single-transaction`: the first error stops the restore and rolls all
of it back. Without it psql reports the error and goes on with the next table, so a table can be silently missing.
Check the host and project ref in the URL before you press Enter: it must be the project you restore into.

**Same project** (the user still exists, same id): truncate the tables you restore, then
`gunzip -c ~/TradePilot-backups/2026-12-06.sql.gz | psql -v ON_ERROR_STOP=1 --single-transaction "$SUPABASE_DB_URL"`.
Truncate `account_changes_v5` too: every change to trades, cash_flows, account_settings or watchlist writes a row there,
so it is never empty, and the dump's row for the same user would stop the restore on its primary key.

Truncate `lt_saved_scans` and `lt_scan_runs` in **one** command, `truncate public.lt_saved_scans, public.lt_scan_runs;`:
runs reference their scan, so Postgres refuses to truncate `lt_saved_scans` on its own.

A restore writes `lt_scan_runs.results` as they were dumped: it does not go through the long-term function's size cut
(`fitScanResults`). Each stored run already passed the table's 256 KiB results check, so a dump restores unchanged; a
run edited by hand to be larger is refused by that check and stops the whole restore (`ON_ERROR_STOP`).

`plan_results` and `worker_data_gaps` are append-only: a trigger refuses `truncate` (and update and delete), even to the
owner, so a plain `truncate` fails. Turn the trigger off and back on around the truncate and the restore, in the same transaction, so it
can never stay off (an error rolls everything back, the trigger state included):

```bash
{ echo 'alter table public.plan_results disable trigger plan_results_no_truncate;'
  echo 'alter table public.worker_data_gaps disable trigger worker_data_gaps_no_truncate;'
  echo 'truncate public.plan_results, public.worker_data_gaps;'
  echo 'truncate public.lt_saved_scans, public.lt_scan_runs;'   # plus the other tables you restore
  gunzip -c ~/TradePilot-backups/2026-12-06.sql.gz
  echo 'alter table public.plan_results enable trigger plan_results_no_truncate;'
  echo 'alter table public.worker_data_gaps enable trigger worker_data_gaps_no_truncate;'
} | psql -v ON_ERROR_STOP=1 --single-transaction "$SUPABASE_DB_URL"
```

Afterwards, `select tgname, tgenabled from pg_trigger where tgname in ('plan_results_no_truncate',
'worker_data_gaps_no_truncate')` must return `O` (on) for both.
A restore into a new project needs none of this: both tables are empty there.

**New project**: apply the migrations, sign up the user, then rewrite the old id to the new one before restoring:

1. Old id: `gunzip -c <dump>.sql.gz | grep -m1 -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'` gives a
   candidate; confirm it is the user_id (Settings → Data JSON backup, or the old project's Authentication → Users).
2. New id: the new project's Authentication → Users.
3. Remove the settings row the sign-up created: the `handle_new_user` trigger inserts an `account_settings` row for
   every new user, and the dump has one for the same id, so the restore would stop on its primary key.
   `delete from public.account_settings where user_id = 'NEW-UUID';`
   Then, in this order (the delete above writes a row there as well):
   `delete from public.account_changes_v5 where user_id = 'NEW-UUID';`
4. `gunzip -c <dump>.sql.gz | sed "s/OLD-UUID/NEW-UUID/g" | psql -v ON_ERROR_STOP=1 --single-transaction "$NEW_SUPABASE_DB_URL"`.
5. Compare the row count of each table with the rows of its `COPY` block in the dump.

The JSON backup has the same `user_id` field: replace the old id the same way before importing its rows.
Identity columns are restored with their values; the dump resets their sequences.
