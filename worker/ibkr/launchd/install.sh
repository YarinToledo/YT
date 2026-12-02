#!/bin/bash
# Install the worker as a LaunchAgent: it starts at login and restarts if it stops. Run it yourself:
#   worker/ibkr/launchd/install.sh
# Stop and remove with launchd/uninstall.sh. Stop a copy running in a terminal (Ctrl+C) first: only one can connect.
set -euo pipefail

LABEL="com.tradepilot.worker"
HERE="$(cd "$(dirname "$0")" && pwd -P)"
WORKER_DIR="$(cd "$HERE/.." && pwd -P)"
SRC="$HERE/$LABEL.plist"
DEST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"

case "$WORKER_DIR" in
  *"&"*|*"<"*|*">"*|*"|"*)
    echo "The worker path contains a character the plist cannot hold as is (& < > |): move the repo and try again." >&2
    exit 1 ;;
esac
if [ ! -f "$WORKER_DIR/.env" ]; then
  echo "Missing $WORKER_DIR/.env: run  cp .env.example .env  in worker/ibkr and fill it in first." >&2
  exit 1
fi
case "$WORKER_DIR" in
  "$HOME/Downloads"*|"$HOME/Documents"*|"$HOME/Desktop"*)
    echo "Note: the repo is under ~/Downloads, ~/Documents or ~/Desktop. macOS may block launchd from reading it" >&2
    echo "('Operation not permitted' in $WORKER_DIR/launchd.err.log). If so, add /bin/bash under System Settings ->" >&2
    echo "Privacy & Security -> Full Disk Access, or move the repo to e.g. ~/code and run install.sh again." >&2 ;;
esac

chmod +x "$WORKER_DIR/run-local.sh"
mkdir -p "$HOME/Library/LaunchAgents"
sed "s|__WORKER_DIR__|$WORKER_DIR|g" "$SRC" > "$DEST.tmp"
plutil -lint "$DEST.tmp" >/dev/null
mv "$DEST.tmp" "$DEST"

# Replace a copy loaded earlier, then load (RunAtLoad starts it now).
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
launchctl bootstrap "$DOMAIN" "$DEST"
echo "Installed $DEST"
echo "Status:  launchctl print $DOMAIN/$LABEL | grep -E 'state|pid|last exit'"
echo "Log:     tail -f \"$WORKER_DIR/worker.log\""
