#!/bin/bash
# Run the worker on this Mac against TWS / IB Gateway that is already logged in to the PAPER account.
# Works from a terminal (stop with Ctrl+C) and from launchd (launchd/install.sh): no TTY needed, absolute paths only.
# Keeps the Mac awake while the worker runs (caffeinate -ims: no idle sleep, no system sleep on AC power, no disk sleep).
# Only one copy may run: TWS accepts one client per client id (17), so a second copy exits at once.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd -P)"
cd "$HERE"
# launchd starts with PATH=/usr/bin:/bin:/usr/sbin:/sbin; add the usual places python.org and Homebrew install to.
export PATH="/Library/Frameworks/Python.framework/Versions/Current/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

LOCK="$HERE/.worker.pid"
VENV_PY="$HERE/.venv/bin/python"

if [ ! -f "$HERE/.env" ]; then
  echo "Missing .env: run  cp .env.example .env  and fill it in." >&2
  exit 1
fi

# Single copy: the lock file holds the worker's pid (the same pid after exec below). shlock is atomic and treats a
# lock whose pid is gone as stale. The pgrep check also catches a copy started some other way.
already_running() {
  echo "The worker is already running (pid $1). Only one copy can connect to TWS; stop the other one first" \
       "(Ctrl+C in its terminal, or launchd/uninstall.sh if launchd runs it)." >&2
  exit 1
}
# The lock stays behind when the worker exits (crash, kill, reboot), and after a reboot its pid may belong to some other
# process, which shlock would take as alive. Drop a lock whose pid is not a running worker.py.
if [ -f "$LOCK" ]; then
  LOCK_PID="$(tr -cd '0-9' < "$LOCK" 2>/dev/null || true)"
  if [ -z "$LOCK_PID" ] || ! ps -p "$LOCK_PID" -o command= 2>/dev/null | grep -q 'python -u worker.py'; then
    rm -f "$LOCK"
  fi
fi
if ! /usr/bin/shlock -f "$LOCK" -p $$; then
  already_running "$(cat "$LOCK" 2>/dev/null || echo '?')"
fi
OTHER="$(pgrep -f "python -u worker.py" | grep -vx "$$" | head -1 || true)"
if [ -n "$OTHER" ]; then
  rm -f "$LOCK"
  already_running "$OTHER"
fi
trap 'rm -f "$LOCK"' EXIT  # only until exec: from then on shlock sees a dead pid as stale

if [ ! -x "$VENV_PY" ]; then
  PY=""
  for p in python3.13 python3.12 python3.11 python3.10; do
    if command -v "$p" >/dev/null 2>&1; then PY="$(command -v "$p")"; break; fi
  done
  if [ -z "$PY" ]; then
    echo "Python 3.10 or newer is required (install it from python.org)." >&2
    exit 1
  fi
  "$PY" -m venv "$HERE/.venv"
fi
# Install the requirements only when they changed (at login the network may not be up yet).
STAMP="$HERE/.venv/.requirements.stamp"
if [ ! -f "$STAMP" ] || [ "$HERE/requirements.txt" -nt "$STAMP" ]; then
  "$VENV_PY" -m pip install -q --disable-pip-version-check -r "$HERE/requirements.txt"
  touch "$STAMP"
fi

# Under launchd stdout/stderr go to launchd.*.log (worker.log is the rotating copy): keep those from growing forever.
if [ ! -t 1 ]; then
  for f in "$HERE/launchd.out.log" "$HERE/launchd.err.log"; do
    if [ -f "$f" ] && [ "$(stat -f %z "$f")" -gt 5000000 ]; then : > "$f"; fi
  done
fi

trap - EXIT
# caffeinate watches this pid (-w) and exits with it; exec makes the worker that pid, so Ctrl+C, launchd's SIGTERM
# and kill reach Python directly.
/usr/bin/caffeinate -ims -w $$ &
exec "$VENV_PY" -u worker.py
