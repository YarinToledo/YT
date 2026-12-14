#!/usr/bin/env bash
# Run this yourself once: installs the backup as a launchd agent for your user. It runs daily at 10:00 and dumps
# when the newest dump is 7 days old or more (so about weekly, and the day after a failed run).
# Re-running it reinstalls. To remove: launchctl bootout gui/$(id -u)/com.tradepilot.backup && rm ~/Library/LaunchAgents/com.tradepilot.backup.plist
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
LABEL=com.tradepilot.backup
DEST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/tradepilot-backup.log"

[[ -f "$HERE/.env" ]] || { echo "Create $HERE/.env first (copy .env.example and set SUPABASE_DB_URL)." >&2; exit 2; }
chmod 600 "$HERE/.env"
case "$HERE" in
  "$HOME/Downloads"*|"$HOME/Documents"*|"$HOME/Desktop"*)
    echo "Note: the repo is under ~/Downloads, ~/Documents or ~/Desktop. macOS may block launchd from reading it" >&2
    echo "('Operation not permitted' in $LOG), even though running backup-db.sh from Terminal works. If so, add" >&2
    echo "/bin/bash under System Settings -> Privacy & Security -> Full Disk Access, or move the repo to e.g. ~/code" >&2
    echo "and run install.sh again." >&2 ;;
esac
chmod +x "$HERE/backup-db.sh"

mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
# The log is private: readable by this user only (backup-db.sh keeps it 600 too).
touch "$LOG" && chmod 600 "$LOG"
sed -e "s#__SCRIPT__#$HERE/backup-db.sh#" -e "s#__LOG__#$LOG#" "$HERE/$LABEL.plist" > "$DEST"
plutil -lint "$DEST" >/dev/null

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$DEST"
echo "Installed $DEST (daily 10:00; dumps once the newest is 7 days old). Log: $LOG"
echo "Test it now with: BACKUP_FORCE=1 $HERE/backup-db.sh"
