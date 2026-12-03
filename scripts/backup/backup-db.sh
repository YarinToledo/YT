#!/usr/bin/env bash
# Weekly data backup of the user-owned TradePilot tables (the Supabase free tier has no downloadable backups).
# Writes <BACKUP_DIR>/YYYY-MM-DD.sql.gz (data only: restore after the migrations have created the schema)
# and keeps the newest BACKUP_KEEP files. Reads SUPABASE_DB_URL from scripts/backup/.env.
set -euo pipefail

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

# launchd starts with a bare PATH; add the Homebrew locations (libpq is keg-only).
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:/opt/homebrew/opt/libpq/bin:/usr/local/opt/libpq/bin"

if ! command -v pg_dump >/dev/null 2>&1; then
  echo "backup-db: pg_dump not found. Install it with:  brew install libpq   (or: brew install postgresql@17)" >&2
  exit 127
fi
if [[ -z "${SUPABASE_DB_URL:-}" ]]; then
  echo "backup-db: SUPABASE_DB_URL is not set. Copy $HERE/.env.example to $ENV_FILE and fill it in." >&2
  exit 2
fi
if ! [[ "$BACKUP_KEEP" =~ ^[1-9][0-9]*$ ]]; then
  echo "backup-db: BACKUP_KEEP must be a positive integer (got '$BACKUP_KEEP')." >&2
  exit 2
fi

# User-owned tables (RLS by user_id) plus the day-plan tables. Shared market data that the jobs can rebuild
# (lt_companies, lt_facts, lt_metrics, lt_prices, lt_reference, lt_jobs) is left out.
TABLES=(
  account_settings trades watchlist cash_flows
  research_drafts research_policies research_decisions research_reviews
  lt_criteria lt_inputs lt_sector_medians
  market_signals plan_alerts
)
TABLE_ARGS=()
for t in "${TABLES[@]}"; do TABLE_ARGS+=(--table "public.$t"); done

mkdir -p "$BACKUP_DIR"
OUT="$BACKUP_DIR/$(date +%F).sql.gz"
TMP="$OUT.partial"
trap 'rm -f "$TMP"' EXIT

pg_dump "$SUPABASE_DB_URL" --data-only --no-owner --no-privileges "${TABLE_ARGS[@]}" | gzip -9 > "$TMP"
# An empty or truncated dump must not replace a good one.
if [[ ! -s "$TMP" ]] || ! gzip -t "$TMP"; then
  echo "backup-db: dump is empty or corrupt; nothing kept." >&2
  exit 1
fi
mv "$TMP" "$OUT"
echo "backup-db: wrote $OUT ($(du -h "$OUT" | cut -f1))"

# Keep the newest BACKUP_KEEP dumps (names sort by date).
ls -1 "$BACKUP_DIR"/????-??-??.sql.gz 2>/dev/null | sort -r | tail -n +"$((BACKUP_KEEP + 1))" | while read -r old; do
  rm -f -- "$old"
  echo "backup-db: removed old $old"
done
