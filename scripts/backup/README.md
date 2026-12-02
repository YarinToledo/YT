# Database backup

The Supabase free tier keeps no backups you can download, and the trade journal cannot be rebuilt from anywhere
else. Two independent copies:

## 1. In the app (any time)

Settings → Data → **Download full backup (JSON)**. One file `tradepilot-backup-YYYY-MM-DD.json`:
`{ version, exportedAt, tables: { trades: [...], cash_flows: [...], ... } }` with every row of your account in
account_settings (incl. prefs), trades, watchlist, cash_flows, research_*, lt_criteria, lt_inputs and
lt_sector_medians. Shared market data is not included.

## 2. Weekly dump on the Mac (Sunday 10:00)

`backup-db.sh` runs `pg_dump --data-only` of the user-owned tables above plus the day-plan tables
(market_signals, plan_alerts) into `~/TradePilot-backups/YYYY-MM-DD.sql.gz` and keeps the newest 12.

Setup, once:

1. `brew install libpq` (gives `pg_dump`; use a version at least as new as the project's Postgres, or
   `brew install postgresql@17`).
2. `cp scripts/backup/.env.example scripts/backup/.env` and set `SUPABASE_DB_URL` to the connection string from
   Supabase → Project Settings → Database (Session pooler URI, with the database password). Optional:
   `BACKUP_DIR`, `BACKUP_KEEP`. The file is gitignored; keep it that way.
3. Try it: `scripts/backup/backup-db.sh`.
4. Schedule it: `scripts/backup/install.sh` (installs `~/Library/LaunchAgents/com.tradepilot.backup.plist`;
   log in `~/Library/Logs/tradepilot-backup.log`). A run missed while the Mac sleeps runs on wake.

The `.env` is read as plain `KEY=value` lines, never run as shell, so a password with `$`, `&`, `!`, `#` or a space
works as is (surrounding quotes are optional and removed).

**Repo under ~/Downloads, ~/Documents or ~/Desktop** (install.sh warns): macOS privacy protection may stop launchd's
`/bin/bash` from reading the script and `.env` there, so the Sunday run fails with `Operation not permitted` in the
log while a run from Terminal works. Add `/bin/bash` under System Settings → Privacy & Security → Full Disk Access, or
move the repo (e.g. to `~/code`) and run `install.sh` again. Check the log after the first Sunday.

Remove the schedule: `launchctl bootout gui/$(id -u)/com.tradepilot.backup && rm ~/Library/LaunchAgents/com.tradepilot.backup.plist`.

### Restore

The dump is data only, and every user-owned row carries `user_id`, which references `auth.users`. A user signed up
again gets a **new** id, so restoring old rows under it fails on the foreign key and nothing is restored.

**Same project** (the user still exists, same id): truncate the tables you restore, then
`gunzip -c ~/TradePilot-backups/2026-12-06.sql.gz | psql "$SUPABASE_DB_URL"`.

**New project**: apply the migrations, sign up the user, then rewrite the old id to the new one before restoring:

1. Old id: `gunzip -c <dump>.sql.gz | grep -m1 -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'` gives a
   candidate; confirm it is the user_id (Settings → Data JSON backup, or the old project's Authentication → Users).
2. New id: the new project's Authentication → Users.
3. `gunzip -c <dump>.sql.gz | sed "s/OLD-UUID/NEW-UUID/g" | psql "$NEW_SUPABASE_DB_URL"`.

The JSON backup has the same `user_id` field: replace the old id the same way before importing its rows.
Identity columns are restored with their values; the dump resets their sequences.
