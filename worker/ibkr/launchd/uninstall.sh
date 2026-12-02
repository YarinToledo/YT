#!/bin/bash
# Stop the worker LaunchAgent and remove it (the worker stops with it). Run it yourself:
#   worker/ibkr/launchd/uninstall.sh
set -euo pipefail

LABEL="com.tradepilot.worker"
DEST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"

if launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null; then
  echo "Stopped $LABEL"
else
  echo "$LABEL was not loaded"
fi
rm -f "$DEST"
echo "Removed $DEST (the worker can still be run by hand with ./run-local.sh)"
