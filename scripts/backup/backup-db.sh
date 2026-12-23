#!/usr/bin/env bash
# Data backup of the user-owned TradePilot tables (the Supabase free tier has no downloadable backups).
# launchd runs it every day at 10:00; it skips while the newest dump is under 7 days old (BACKUP_FORCE=1 runs anyway),
# so a missed or failed Sunday is retried the next day instead of a week later.
# Writes <BACKUP_DIR>/YYYY-MM-DD.sql.gz (data only: restore after the migrations have created the schema)
# and keeps the newest BACKUP_KEEP files. Reads SUPABASE_DB_URL from scripts/backup/.env.
# A DNS or connection error (the Mac just woke, no network yet) is retried for about 15 minutes; any other error fails
# at once. When a run fails and no dump is newer than 8 days, a macOS notification says so. Every log line is stamped.
# pg_dump's own error text is never logged (it can hold the password), only its class: network, auth or other.
set -euo pipefail
# Dumps, temp files and the log are readable by this user only.
umask 077
LOG_FILE="${BACKUP_LOG:-$HOME/Library/Logs/tradepilot-backup.log}"
# launchd creates the log before the script runs, with its own permissions; make it private.
[[ -f "$LOG_FILE" ]] && chmod 600 "$LOG_FILE" 2>/dev/null || true

log() { printf '[%s] backup-db: %s\n' "$(date '+%F %T %Z')" "$*"; }

HERE="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="${BACKUP_ENV_FILE:-$HERE/.env}"
# Read KEY=value lines without evaluating them (no `source`): a password with $ & ! # or a space must reach pg_dump
# as is and never run as shell. One pair of surrounding quotes is removed; `export ` in front is allowed.
env_value() {
  local line val
  line="$(grep -E "^[[:space:]]*(export[[:space:]]+)?$1=" "$ENV_FILE" | tail -n 1)" || return 1
  val="${line#*=}"
  val="${val%$'\r'}"
  # Trim surrounding whitespace: "KEY= value" pasted with a space must still work (pg_dump reads " postgresql://…"
  # as a database name and falls back to the local socket).
  val="${val#"${val%%[![:space:]]*}"}"
  val="${val%"${val##*[![:space:]]}"}"
  if [[ ${#val} -ge 2 && ( ( "${val:0:1}" == "'" && "${val: -1}" == "'" ) || ( "${val:0:1}" == '"' && "${val: -1}" == '"' ) ) ]]; then
    val="${val:1:${#val}-2}"
  fi
  printf '%s' "$val"
}
if [[ -f "$ENV_FILE" ]]; then
  for key in SUPABASE_DB_URL BACKUP_DIR BACKUP_KEEP; do
    if val="$(env_value "$key")" && [[ -n "$val" ]]; then
      [[ "$key" == BACKUP_DIR && "$val" == "~/"* ]] && val="$HOME/${val:2}"
      printf -v "$key" '%s' "$val"
    fi
  done
fi

BACKUP_DIR="${BACKUP_DIR:-$HOME/TradePilot-backups}"
BACKUP_KEEP="${BACKUP_KEEP:-12}"
# Seconds to wait before each retry (5 retries, 6 attempts, ~15.5 minutes in all).
read -r -a RETRY_DELAYS <<< "${BACKUP_RETRY_DELAYS:-30 60 120 240 480}"
SKIP_DAYS=7      # a dump younger than this: nothing to do today
STALE_DAYS=8     # no dump younger than this after a failed run: alert

# The newest dump modified within the last N days, if any (find -mtime: whole 24-hour periods, BSD and GNU alike).
recent_dump() { find "$BACKUP_DIR" -maxdepth 1 -name '????-??-??.sql.gz' -mtime "-$1" 2>/dev/null | sort | tail -n 1; }

notify_stale() {
  local msg="No database backup in the last $STALE_DAYS days. See the backup log in ~/Library/Logs"
  log "ALERT: $msg"
  # The message is fixed text: never the connection string or pg_dump's output.
  if command -v osascript >/dev/null 2>&1; then
    osascript -e "display notification \"$msg\" with title \"TradePilot backup\"" >/dev/null 2>&1 || true
  fi
}

on_exit() {
  local code=$?
  rm -f "${TMP:-}" "${ERR:-}"
  if [[ $code -ne 0 && -z "$(recent_dump "$STALE_DAYS")" ]]; then notify_stale; fi
  log "end (exit $code)"
}
trap on_exit EXIT
log "start"

if [[ "${BACKUP_FORCE:-0}" != 1 ]] && [[ -n "$(recent_dump "$SKIP_DAYS")" ]]; then
  log "newest dump $(basename "$(recent_dump "$SKIP_DAYS")") is under $SKIP_DAYS days old; skipping (BACKUP_FORCE=1 to run anyway)."
  exit 0
fi

# launchd starts with a bare PATH; add the Homebrew locations (libpq is keg-only).
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:/opt/homebrew/opt/libpq/bin:/usr/local/opt/libpq/bin"

if ! command -v pg_dump >/dev/null 2>&1; then
  log "pg_dump not found. Install it with:  brew install libpq   (or: brew install postgresql@17)" >&2
  exit 127
fi
if [[ -z "${SUPABASE_DB_URL:-}" ]]; then
  log "SUPABASE_DB_URL is not set. Copy $HERE/.env.example to $ENV_FILE and fill it in." >&2
  exit 2
fi
if ! [[ "$BACKUP_KEEP" =~ ^[1-9][0-9]*$ ]]; then
  log "BACKUP_KEEP must be a positive integer (got '$BACKUP_KEEP')." >&2
  exit 2
fi

# User-owned tables (RLS by user_id; apps/web/src/lib/backupCoverage.test.ts checks every user_id table of the
# migrations is here) plus the day-plan tables and worker_data_gaps (the worker's daily minutes without data). Shared market data that the jobs can rebuild
# (lt_companies, lt_facts, lt_metrics, lt_prices, lt_reference, lt_jobs) is left out.
TABLES=(
  account_settings account_changes_v5 trades watchlist cash_flows decision_records
  research_drafts research_policies research_decisions research_reviews research_theses
  lt_criteria lt_inputs lt_sector_medians lt_saved_scans lt_scan_runs
  market_signals plan_alerts plan_results worker_data_gaps
)
TABLE_ARGS=()
for t in "${TABLES[@]}"; do TABLE_ARGS+=(--table "public.$t"); done

mkdir -p "$BACKUP_DIR"
OUT="$BACKUP_DIR/$(date +%F).sql.gz"
TMP="$OUT.partial"
ERR="$(mktemp)"

# A network error the first minutes after wake (DNS not ready, no route, refused, timeout) is worth another try;
# authentication, permission or a missing table is not.
AUTH_ERROR='password authentication failed|authentication failed|permission denied|no pg_hba.conf entry|role .* does not exist|SSL'
NETWORK_ERROR='could not translate host name|could not connect|connection refused|connection timed out|timeout expired|network is unreachable|no route to host|server closed the connection unexpectedly|temporary failure in name resolution|nodename nor servname'
attempts=$(( ${#RETRY_DELAYS[@]} + 1 ))
for (( i = 1; i <= attempts; i++ )); do
  if pg_dump "$SUPABASE_DB_URL" --data-only --no-owner --no-privileges "${TABLE_ARGS[@]}" 2>"$ERR" | gzip -9 > "$TMP"; then
    break
  fi
  # Only the class of the error: pg_dump's text can hold the password (a URL, or an invalid percent-encoded token).
  if grep -qiE "$NETWORK_ERROR" "$ERR"; then kind=network
  elif grep -qiE "$AUTH_ERROR" "$ERR"; then kind=auth
  else kind=other; fi
  log "pg_dump failed ($kind); its message is not logged because it can contain the password." >&2
  if [[ $kind != network ]]; then
    log "attempt $i failed: not a network error; not retrying." >&2
    exit 1
  fi
  if (( i == attempts )); then
    log "attempt $i of $attempts failed (network); giving up." >&2
    exit 1
  fi
  wait_s="${RETRY_DELAYS[$((i - 1))]}"
  log "attempt $i of $attempts failed (network); retrying in ${wait_s}s." >&2
  sleep "$wait_s"
done
# An empty or truncated dump must not replace a good one. gzip of no input is still a valid, non-empty file, so
# check that the uncompressed dump has data.
if [[ ! -s "$TMP" ]] || ! gzip -t "$TMP" || [[ "$(gzip -cd "$TMP" | head -c 1 | wc -c | tr -d ' ')" != 1 ]]; then
  log "dump is empty or corrupt; nothing kept." >&2
  exit 1
fi
mv "$TMP" "$OUT"
log "wrote $OUT ($(du -h "$OUT" | cut -f1))"

# Keep the newest BACKUP_KEEP dumps (names sort by date).
ls -1 "$BACKUP_DIR"/????-??-??.sql.gz 2>/dev/null | sort -r | tail -n +"$((BACKUP_KEEP + 1))" | while read -r old; do
  rm -f -- "$old"
  log "removed old $old"
done
