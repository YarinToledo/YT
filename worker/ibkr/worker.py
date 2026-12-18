"""TradePilot IBKR worker: runs next to TWS / IB Gateway (paper account, read-only API) and pushes market data to the
Supabase `ingest` Edge Function. It never places, changes or cancels orders.

The schedule follows the NYSE calendar (nyse.py, nyse_calendar.json): no jobs on weekends and holidays, and on half days
(13:00 close) the jobs tied to the close move with it. Times below are New York time on a full day.

Always:
  - every 15 minutes, any day: a heartbeat (v2: phase, data lag, stale flag, request budget, focus, recent errors).
  - 09:50–16:05, every 10 minutes: a "hot stocks" snapshot from IBKR's scanners (plus today's ORB signals if ORB=1).
    It waits (at most one extra interval) while the opening bars are due, so their requests go first.
  - from 10:01 (retrying every 5 minutes until 11:30), once the 09:55 bar is complete (IBKR data without a real-time
    API subscription is about 15 minutes late, so ≈10:16): the first 30 minutes (six 5-minute bars) of the last
    after-close scan's symbols ("opening_bars"), then the `scan-alert` "open" Telegram message. Symbols that got no
    request slot are fetched on the next try; the message waits for them (until the last try before 11:30).
  - 16:30 (moved from 16:15 for the delay): the after-close scan. The TWS scanners from $1, the lesson-3 gainers and
    losers (price > $10, volume > 500K, |change| ≥ 7%), QQQ/SPY/IWM, DAILY_EXTRA, recent big movers (at most
    MOVERS_CAP new ones) and the day plan's `keep` symbols, each with a year of daily bars ("daily_scan"), then the
    "close" Telegram message. The index ETFs go first; symbols without a request slot are fetched on the next try.
    `python worker.py --daily-scan` runs that step once and exits.
  - while TWS is unreachable: a reconnect 30 s after the first failure, then every minute.
  - while IBKR gives the data to another login ("connected from a different IP address": the live account is open on
    another device): no jobs; one SPY request a minute checks whether the data is back, then the jobs go on. The
    heartbeat says connected=false, blocked=true, so the watchdog sends its Telegram message.
  - opening bars whose window (to 11:30) passed while there was no data are fetched later, up to the final sweep,
    without the "open" message.
ORB=1 (default 0): the Opening Range Breakout at 09:36 (orb.py). It is not a course strategy.
DAY_PLAN=1 (default 0, until the `day-plan` function and its migration are deployed):
  - 09:35:20 gap job: gap scanners, then every 60 s until the 09:30 bar is complete (≈09:50 with delayed data; gives up
    at 10:30), 5-minute bars of the gap candidates, the plan symbols and SPY → "session_bars" → `day-plan live`.
  - every CYCLE_MIN minutes, 15 by default (boundary + 20 s) to 16:15: 5-minute bars of the symbols in focus (plan symbols, SPY, gap
    candidates, day-plan's watch hints, discovered movers) → "session_bars" → `day-plan live`, then a heartbeat.
  - every 10 minutes 09:45–15:30: discovery with the gainers/losers scan; movers of ±8% join the focus (Spring).
  - 16:20:20 final sweep → `day-plan eod` (symbols without a request slot are fetched again every 5 minutes first);
    after the 16:30 scan `day-plan preopen` replaces the "close" message (which is sent only when the preopen call
    fails) and its reply (next-session symbols, `keep`) is saved to .next_symbols.json.
Every historical request goes through the pacer (pacer.py: HIST_CAP_10M requests per 10 minutes; requests that wait
are served by priority, then in arrival order). The intraday batches (opening bars, ORB) are PB: they leave P0/P1 a share
of 20 requests per 10 minutes (the cycle's own requests count toward it), so the plan symbols (P1) still get their bars
every cycle while ~100 opening symbols are fetched, and the batch still gets the other 34.
Stock types (stocktype.py): each daily_scan and session_bars payload carries "stock_type", IBKR's ContractDetails
  stockType ("COMMON", "ETF", ...) or null when unknown, for the day plan's "Not an ETF" check. Looked up with
  reqContractDetails (read-only, outside the historical pacer, one at a time, paced) and cached 30 days in
  .stock_types.json; no job waits for a lookup longer than a few seconds.
LT_PRICES=1 (default 0): weekdays 16:45–22:00, after the after-close scan (or from 17:15), once a day: daily closes for
  the long-term planner (ltprices.py): `long-term` price_plan → daily bars → `long-term` prices.
  `python worker.py --lt-prices [--all]` runs it once now (`--all`: budget 2000).
`python worker.py --alert-test` sends a Telegram test message; `--day-plan-test` asks day-plan for one (DAY_PLAN=1).
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import ssl
import sys
import urllib.error
import urllib.request
from collections import deque
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import Awaitable, Callable, Iterable, Mapping
from zoneinfo import ZoneInfo

import certifi
from ib_async import IB, ScannerSubscription, Stock, TagValue
from ib_async.ib import StartupFetch

from backup import BarSource, make_source
from ltprices import Got, LtSettings, Pause, lt_due, lt_settings, run_deadline, run_lt_prices, run_timeout
from nyse import JobTimes, NyseCalendar, Session, cycle_slot, job_times, phase_at
from orb import OrbFilters, evaluate_orb, top_signals, track
from pacer import P0, P1, P2, P3, PB, Pacer
from stocktype import StockTypes, ib_fetch
from session import (BAR, GL_MIN_PRICE, GL_MIN_VOLUME, GL_SIDES, Bar, DataClock, Focus, daily_context, day_bar_row,
                     day_stats, is_delayed, is_mover, keep_scanned, passes_gainers_losers, previous_sessions,
                     session_payload, split_forming, todays)

ET = ZoneInfo("America/New_York")
log = logging.getLogger("worker")
HERE = os.path.dirname(os.path.abspath(__file__))


def _load_dotenv(path: str = os.path.join(HERE, ".env")) -> None:
    """Local runs: read KEY=VALUE lines from .env (Docker passes the variables itself)."""
    if not os.path.exists(path):
        return
    with open(path) as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_dotenv()


# --------------------------------------------------------------------------- settings


@dataclass(frozen=True)
class Settings:
    orb: bool = False           # ORB=1: the Opening Range Breakout job (not a course strategy; off by default)
    day_plan: bool = False      # DAY_PLAN=1: session_bars, the gap job, the cycle and the day-plan function calls
    hist_cap_10m: int = 54      # HIST_CAP_10M: historical requests per 10 minutes (A: IBKR's limit is 60)
    alerts: bool = True         # ALERTS=0: no Telegram messages
    cycle_min: int = 15         # CYCLE_MIN: minutes between cycles (5, 10 or 15); hot and discovery follow it
    backup_source: str = ""     # BACKUP_SOURCE: backup bars while IBKR gives none (backup.py; no provider registered yet)


def _flag(env: Mapping[str, str], name: str, default: bool) -> bool:
    raw = env.get(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _int(env: Mapping[str, str], name: str, default: int, low: int = 1) -> int:
    try:
        return max(low, int(env.get(name, "") or default))
    except ValueError:
        return default


def settings_from_env(env: Mapping[str, str]) -> Settings:
    return Settings(orb=_flag(env, "ORB", False), day_plan=_flag(env, "DAY_PLAN", False),
                    hist_cap_10m=_int(env, "HIST_CAP_10M", 54), alerts=env.get("ALERTS", "1").strip() != "0",
                    backup_source=env.get("BACKUP_SOURCE", "").strip(), cycle_min=_cycle_min(env))


def _cycle_min(env: Mapping[str, str]) -> int:
    """CYCLE_MIN: 5, 10 or 15; anything else is 15. The data is 15–20 minutes late, so a faster cycle buys little."""
    raw = env.get("CYCLE_MIN", "").strip()
    return int(raw) if raw in ("5", "10", "15") else 15


CFG = settings_from_env(os.environ)
LT: LtSettings = lt_settings(os.environ)

IB_HOST = os.environ.get("IB_HOST", "ib-gateway")
# 4004 = paper via the gnzsnz/ib-gateway image, 4003 = live; TWS on the Mac: 7497 = paper login, 7496 = live login
# (TWS defaults; the port is whatever TWS's API settings say, so the account check below decides, not the port).
IB_PORT = int(os.environ.get("IB_PORT", "4004"))
CLIENT_ID = int(os.environ.get("IB_CLIENT_ID", "17"))
SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.environ.get("SUPABASE_ANON_KEY", "")
INGEST_SECRET = os.environ.get("INGEST_SECRET", "")

ORB_CANDIDATES = int(os.environ.get("ORB_CANDIDATES", "40"))
HOT_ROWS = int(os.environ.get("HOT_ROWS", "15"))
HIST_CONCURRENCY = 3  # requests in flight at once; the pacer limits how many per 10 minutes
HIST_TIMEOUT = 60     # seconds for one historical request (ib_async cancels it and returns no bars)
SCAN_TIMEOUT = 45     # seconds for one TWS scanner answer
JOB_TIMEOUT = 8 * 60  # seconds for one job, so one stuck request cannot stop it for good
LONG_JOB_TIMEOUT = 40 * 60  # the after-close scan (SCAN_WAIT) and an opening try (BATCH_WAIT) (A)
BATCH_WAIT = 15 * 60  # the opening bars (PB) let each request wait this long for a pacer slot
ORB_WAIT = 4 * 60     # ORB (PB): 40 candidates, 34 slots per window; the rest are skipped, inside the 8-minute JOB_TIMEOUT
SCAN_WAIT = 35 * 60   # the after-close scan's requests wait up to this long: four windows of 54, inside LONG_JOB_TIMEOUT
TICK_S = 5
RECONNECT_FIRST_S = 30   # TWS unreachable: the next attempt after 30 s, then …
RECONNECT_MAX_S = 60     # … every minute: a local port check, and TWS opened by hand is picked up quickly
BLOCK_PROBE_S = 60       # data held by another login: one SPY request this often on a session day (A) …
BLOCK_PROBE_MAX_S = 300  # … backing off to this during a long block …
BLOCK_PROBE_IDLE_S = 900  # … and this often when no job is waiting for data (A)
OPENING_END = time(10, 0)  # the opening bars are 09:30–09:55: complete once the data clock passes 10:00
DAILY_CANDIDATES = int(os.environ.get("DAILY_CANDIDATES", "40"))
# Always included in the daily scan: the index ETFs (Bollinger lesson) plus any symbols you list.
DAILY_EXTRA = [s.strip().upper() for s in os.environ.get("DAILY_EXTRA", "").split(",") if s.strip()]
DAILY_ALWAYS = ["QQQ", "SPY", "IWM"]
# The after-close scan fetches these sources first, so a pool larger than the request budget loses recent movers
# rather than the index ETFs or the day plan's open plans.
FETCH_FIRST = ("INDEX", "KEEP", "WATCH")
MOVERS_CAP = 30  # recent big movers added to the after-close scan (newest first) beyond the symbols already in it (A)
MOVERS_FILE = os.path.join(HERE, ".daily_movers.json")
# Symbols of the last after-close scan: their first 30 minutes are fetched the next session.
DAILY_SYMBOLS_FILE = os.path.join(HERE, ".daily_symbols.json")
# 70 daily bars per symbol of the last after-close scan, for the session_bars rows (DAY_PLAN=1).
CONTEXT_FILE = os.path.join(HERE, ".daily_context.json")
# The day-plan preopen reply: next-session symbols to watch and the symbols to keep in the scan.
NEXT_FILE = os.path.join(HERE, ".next_symbols.json")
# The once-a-day jobs that finished today, so a restart does not run them again (duplicate requests and messages).
DONE_FILE = os.path.join(HERE, ".done_jobs.json")
ONCE_A_DAY = ("orb", "opening", "gap", "daily", "final", "lt_prices")
MOVER_DAYS = 5

# Day plan (DAY_PLAN=1)
GL_ROWS = 15          # rows per gainers/losers scanner (A)
GAP_MIN_PRICE = 5     # A (spec §1)
GAP_PER_SIDE = 8      # at most 8 gap-up and 8 gap-down candidates
PLAN_CAP = 14         # plan symbols polled every 10 minutes, SPY included (spec §1 budget table)
CYCLE_MAX = 24        # symbols fetched per cycle at most (A)
DISCOVERY_MAX = 3     # new names checked per discovery run
# Scanner filters (TWS scanner TagValue filters, names from reqScannerParameters on 18.12). Conservative: they drop only
# names no rule here can use, and a filter TWS refuses is dropped for that scan (scan()).
SCAN_MIN_CAP_M = 100  # marketCapAbove1e6 is in millions: below $100M (nano caps) thin, halt-prone names still pass the
                      # price and volume floor, and no rule here trades them
GAP_MIN_PCT = 2       # openGapPercAbove / openGapPercBelow (%): the gap job wants a real gap; 2% keeps every name its
                      # rules could take and drops the 0–1% noise that fills the gap scanners' rows
DISCOVERY_RVOL = 1.5  # volumeVsAvgAbove on the discovery gainers/losers: a 7% move on below-average volume is not the
                      # lesson's mover. TWS does not say if the value is a multiple or a percent: 1.5 is meant as a
                      # multiple; read as 1.5% it passes nearly everything, which only loosens the filter
PIN_TTL = timedelta(hours=24)       # plan symbols and SPY: the whole day
ENGINE_TTL = timedelta(minutes=30)  # day-plan watch hints and gap candidates lapse unless renewed (A)
MOVER_TTL = timedelta(minutes=60)   # discovered movers lapse unless the scanner or day-plan renews them (A)
RECHECK = timedelta(minutes=60)     # a discovered name is checked again after this, unless it became a mover (A)
CATCH_UP_START = timedelta(minutes=5)  # a cycle started this soon after a block cleared is the catch-up the opening waits for
HELD_SLACK = timedelta(minutes=2)  # hot snapshot: bars the last cycle fetched (cycle + this) need no new request
FINAL_WINDOW = timedelta(hours=2)   # the final sweep retries until close + 20 min + this
LIVE_SYMBOLS = 40                   # day-plan reads session_bars for up to 40 symbols (spec §2)
SOURCE_RANK = {"plan": 2, "gap": 3, "mover": 4, "engine": 5}  # after SPY (0) and the plan symbols (1)
DAY_PLAN_KINDS = frozenset({"session_bars", "day_plan"})
SYMBOL = re.compile(r"^[A-Z][A-Z0-9.\-]{0,11}$")

PACER = Pacer(CFG.hist_cap_10m)
# IBKR stock type per symbol (stocktype.py), for the day plan's "Not an ETF" check: cached in .stock_types.json.
STOCK_TYPES = StockTypes()
TYPE_GRACE_S = 5.0  # the after-close scan waits at most this long for stock types once its bars are in
HIST_SEM = asyncio.Semaphore(HIST_CONCURRENCY)
LT_PACER = Pacer(LT.pace_10m)  # the long-term job's own limit, on top of PACER (ltprices.py)
LT_SHARED_WAIT = 15 * 60       # an evening long-term request waits this long for a slot in the shared pacer (P2)
LINK = {"ok": True}  # False after TWS reports it lost its connection to IBKR (1100), until 1101/1102
# on: IBKR refuses data because the same user is logged in from another address (the paper login shares the live one's
# data). TWS itself stays connected, so nothing else tells. Cleared by a probe that brings bars, or by a new connection.
# tries: probes sent during this block (probe_every backs off); cleared: when the last block ended (naive ET), for the
# catch-up cycle that goes before the opening bars.
# in_busy: the last probe was in the busy hours (note_probe).
BLOCK: dict = {"on": False, "since": None, "tries": 0, "cleared": None, "in_busy": False}
LIVE = {"why": ""}  # set while the worker refuses the TWS session as not paper (not_paper), cleared on a paper connect
# The heartbeat's `conn` (conn_state) and when it last changed: the watchdog alerts on a state held for some minutes.
CONN: dict = {"state": "ok", "since": None}
# The backup bar source (BACKUP_SOURCE), set in main(); None = off. last_ok/symbols/failing feed the heartbeat.
BACKUP: dict = {"src": None, "last_ok": None, "symbols": 0, "failing": False}


def wall_et() -> datetime:
    """The current time in New York, timezone-aware (one place, so tests can set the clock)."""
    return datetime.now(ET)


def now_et() -> datetime:
    return wall_et().replace(tzinfo=None)


def require_config() -> None:
    missing = [k for k, v in (("SUPABASE_URL", SUPABASE_URL), ("SUPABASE_ANON_KEY", SUPABASE_ANON_KEY),
                              ("INGEST_SECRET", INGEST_SECRET)) if not v]
    if missing:
        sys.exit(f"Missing {', '.join(missing)}: set them in worker/ibkr/.env (see .env.example)")


# --------------------------------------------------------------------------- Supabase


def _post(rows: list[dict] | None = None, function: str = "ingest", body: dict | None = None) -> str:
    req = urllib.request.Request(
        f"{SUPABASE_URL}/functions/v1/{function}",
        data=json.dumps(body if body is not None else {"rows": rows}).encode(),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {SUPABASE_ANON_KEY}",
            "apikey": SUPABASE_ANON_KEY,
            "x-ingest-secret": INGEST_SECRET,
        },
    )
    # certifi's CA bundle: python.org builds on macOS ship without system certificates.
    ctx = ssl.create_default_context(cafile=certifi.where())
    with urllib.request.urlopen(req, timeout=60, context=ctx) as r:
        return r.read().decode(errors="replace")


async def push(rows: list[dict], chunk: int = 200) -> bool:
    if not CFG.day_plan:
        held_back = [r for r in rows if r.get("kind") in DAY_PLAN_KINDS]
        if held_back:  # the ingest function rejects these kinds until the day-plan migration is deployed
            log.warning("push: %d %s rows not sent (DAY_PLAN=0)", len(held_back), held_back[0]["kind"])
            rows = [r for r in rows if r.get("kind") not in DAY_PLAN_KINDS]
    if not rows:
        return True
    ok = True
    for i in range(0, len(rows), chunk):
        part = rows[i:i + chunk]
        try:
            await asyncio.to_thread(_post, part)
            log.info("pushed %d rows (%s)", len(part), part[0]["kind"])
        except Exception as e:  # keep running; the next cycle retries
            log.warning("push failed: %s", e)
            ok = False
    return ok


async def alert(mode: str) -> bool:
    """Ask the scan-alert function to send the Telegram message for `mode` ('close', 'open' or 'test')."""
    if not CFG.alerts and mode != "test":
        return False
    try:
        out = await asyncio.to_thread(_post, None, "scan-alert", {"mode": mode})
        log.info("alert %s: %s", mode, out[:200])
        return True
    except urllib.error.HTTPError as e:
        log.warning("alert %s failed: %s %s", mode, e.code, e.read().decode(errors="replace")[:200])
    except Exception as e:
        log.warning("alert %s failed: %s", mode, e)
    return False


async def day_plan(mode: str, symbols: list[str] | None = None, send: bool | None = None) -> dict | None:
    """Call the day-plan Edge Function ('preopen', 'live', 'eod' or 'test'). DAY_PLAN=1 only. The reply, or None."""
    if not CFG.day_plan:
        return None
    body: dict = {"mode": mode, "send": CFG.alerts if send is None else send}
    if symbols:
        body["symbols"] = symbols[:LIVE_SYMBOLS]  # callers rank them (ranked()), so the cut keeps the important ones
    try:
        out = await asyncio.to_thread(_post, None, "day-plan", body)
        reply = json.loads(out)
        if not isinstance(reply, dict) or reply.get("ok") is not True:
            raise ValueError(f"unexpected reply {out[:120]}")
        log.info("day-plan %s: %s", mode, out[:200])
        return reply
    except urllib.error.HTTPError as e:
        log.warning("day-plan %s failed: %s %s", mode, e.code, e.read().decode(errors="replace")[:200])
    except Exception as e:
        log.warning("day-plan %s failed: %s", mode, e)
    return None


# --------------------------------------------------------------------------- IBKR helpers


@dataclass(frozen=True)
class ScanSpec:
    code: str                    # IBKR scan code
    label: str                   # source tag stored with each symbol it finds
    min_price: float = 5
    min_volume: int = 200_000
    rows: int = 50
    filters: tuple[tuple[str, str], ...] = ()  # extra TWS filters (tag, value); dropped for the scan if TWS refuses them


def scan_tags(spec: ScanSpec, with_filters: bool = True) -> list[TagValue]:
    # "10", not "10.0": the same form as the tags verified against TWS (probe: priceAbove "1", volumeAbove "200000")
    tags = [TagValue("priceAbove", f"{spec.min_price:g}"), TagValue("volumeAbove", str(int(spec.min_volume)))]
    return tags + ([TagValue(t, v) for t, v in spec.filters] if with_filters else [])


def specs(codes: list[str], rows: int, min_price: float = 5,
          filters: tuple[tuple[str, str], ...] = ()) -> list[ScanSpec]:
    return [ScanSpec(c, c, min_price, 200_000, rows, filters) for c in codes]


# lesson3 §4.10: the gainers and losers scanners (price > $10, volume > 500K). The |change| ≥ 7% part is checked on the
# bars afterwards (session.passes_gainers_losers): scanner rows carry no values (probe), and the change-filter tags are
# not verified against TWS.
GL_SCANS = [ScanSpec("TOP_PERC_GAIN", "TOP_PERC_GAIN_10", GL_MIN_PRICE, GL_MIN_VOLUME, GL_ROWS),
            ScanSpec("TOP_PERC_LOSE", "TOP_PERC_LOSE", GL_MIN_PRICE, GL_MIN_VOLUME, GL_ROWS)]
# Gap job (spec §1): the open-gap scanners are not verified against TWS; the %-change ones are.
_CAP = ("marketCapAbove1e6", f"{SCAN_MIN_CAP_M:g}")
GAP_UP_SCANS = specs(["HIGH_OPEN_GAP", "TOP_PERC_GAIN"], 25, GAP_MIN_PRICE,
                     (_CAP, ("openGapPercAbove", f"{GAP_MIN_PCT:g}")))
GAP_DOWN_SCANS = specs(["LOW_OPEN_GAP", "TOP_PERC_LOSE"], 25, GAP_MIN_PRICE,
                       (_CAP, ("openGapPercBelow", f"{-GAP_MIN_PCT:g}")))
# Discovery (every 10 minutes): the gainers/losers on above-average volume, plus the most volume in the last 5 minutes
# (a move that starts before it shows ±7%). Same labels as GL_SCANS, so the ±7% side check reads them the same way;
# GL_SCANS itself stays unfiltered (after-close movers, lesson rule).
_RVOL = ("volumeVsAvgAbove", f"{DISCOVERY_RVOL:g}")
DISCOVERY_SCANS = [ScanSpec(s.code, s.label, s.min_price, s.min_volume, s.rows, (_CAP, _RVOL)) for s in GL_SCANS] + \
                  [ScanSpec("HIGH_STVOLUME_5MIN", "HIGH_STVOLUME_5MIN", GL_MIN_PRICE, GL_MIN_VOLUME, GL_ROWS, (_CAP,))]
# The after-close scan's $1+ scanners; TOP_OPEN_PERC_LOSE adds the day's biggest drops since the open (one cap for all).
DAILY_SCANS = ["TOP_PERC_GAIN", "HOT_BY_VOLUME", "MOST_ACTIVE", "TOP_OPEN_PERC_GAIN", "TOP_OPEN_PERC_LOSE"]


def scan_refused(code: int, msg: str) -> bool:
    """A TWS error on a scan's reqId that means TWS refused the request (not a data-farm notice or our cancel's echo)."""
    if 2100 <= code < 2200 or code == 165:
        return False
    return not (code == 162 and "scanner subscription cancelled" in (msg or "").lower())


async def scan_once(ib: IB, spec: ScanSpec, with_filters: bool) -> tuple[list, list[str]]:
    """One scanner answer, and the refusals TWS sent for it. ib_async ends a request on most errors, but not on 321
    (validation: on its warning list), so a refusal also ends the wait here."""
    sub = ScannerSubscription(instrument="STK", locationCode="STK.US.MAJOR", scanCode=spec.code, numberOfRows=spec.rows)
    # ib.reqScannerDataAsync has no timeout: a scan sent while TWS lost its link to IBKR never finished and froze
    # the whole loop (1 Dec 2026). Same request, with a timeout; the subscription is cancelled either way.
    data = ib.reqScannerSubscription(sub, [], scan_tags(spec, with_filters))
    req_id = data.reqId
    future = ib.wrapper.startReq(req_id, container=data)
    refused: list[str] = []

    def on_error(rid, code, msg, contract=None):
        if rid == req_id and scan_refused(code, msg):
            refused.append(f"{code} {msg}")
            if not future.done():
                ib.wrapper._endReq(req_id)

    ib.errorEvent += on_error
    try:
        data = await asyncio.wait_for(future, SCAN_TIMEOUT)
    except asyncio.TimeoutError:
        ib.wrapper._endReq(req_id)  # drop the pending entry; a late answer is then ignored
        raise TimeoutError(f"no answer in {SCAN_TIMEOUT}s")
    finally:
        ib.errorEvent -= on_error
        ib.cancelScannerSubscription(data)
    return list(data), refused


async def scan(ib: IB, spec: ScanSpec) -> list[Stock]:
    """A scanner's stocks. If TWS refuses a scan that carries extra filters, it runs once more with only the price and
    volume floor, and a warning names the scan and the refusal: a filter TWS does not take loses no names."""
    data, refused = await scan_once(ib, spec, True)
    if refused and spec.filters:
        log.warning("scanner %s (%s): TWS rejected the request with %s (%s); scanning again without them", spec.label,
                    spec.code, ", ".join(t for t, _ in spec.filters), "; ".join(refused))
        data, refused = await scan_once(ib, spec, False)
    if refused:
        log.warning("scanner %s (%s): TWS rejected the request (%s)", spec.label, spec.code, "; ".join(refused))
    out = []
    for d in data:
        c = d.contractDetails.contract
        if c.symbol and c.symbol.isalpha() and len(c.symbol) <= 5:
            out.append(Stock(c.symbol, "SMART", "USD", primaryExchange=c.primaryExchange or ""))
    return out


@dataclass
class ScanRound:
    """Scans of one round that share it (the up and down gaps; the after-close scanners and movers): after a timeout
    in one call, the next calls skip their scanners too."""
    timed_out: bool = False


async def scan_many(ib: IB, scans: list[ScanSpec], limit: int, failed: list[str] | None = None,
                    rnd: ScanRound | None = None) -> list[tuple[Stock, list[str]]]:
    """Symbols from several scanners (sources merged). The labels of scanners that failed go into `failed`."""
    seen: dict[str, tuple[Stock, list[str]]] = {}
    if rnd is not None and rnd.timed_out:
        log.warning("scanner: skipping %s this round (an earlier scan timed out)", ", ".join(s.label for s in scans))
        if failed is not None:
            failed += [s.label for s in scans]
        return []
    for i, spec in enumerate(scans):
        try:
            for s in await scan(ib, spec):
                srcs = seen.setdefault(s.symbol, (s, []))[1]
                if spec.label not in srcs:
                    srcs.append(spec.label)
        except TimeoutError as e:
            # No answer in SCAN_TIMEOUT means the data farm or the line is down (18.12: every timeout came with a
            # farm/connection drop): the next scanners would wait as long for nothing, so they wait for the next round.
            rest = [s.label for s in scans[i + 1:]]
            log.warning("scanner %s failed: %s%s", spec.label, e,
                        f"; skipping {', '.join(rest)} this round" if rest else "")
            if failed is not None:
                failed += [spec.label] + rest
            if rnd is not None:
                rnd.timed_out = True
            break
        except Exception as e:
            log.warning("scanner %s failed: %s", spec.label, e)
            if failed is not None:
                failed.append(spec.label)
    # Symbols that show up in several scanners first.
    return sorted(seen.values(), key=lambda x: -len(x[1]))[:limit]


def to_bars(raw) -> list[Bar]:
    out = []
    for b in raw:
        t = b.date if isinstance(b.date, datetime) else datetime.combine(b.date, time(9, 30))
        if t.tzinfo is not None:
            t = t.astimezone(ET).replace(tzinfo=None)
        out.append(Bar(t, float(b.open), float(b.high), float(b.low), float(b.close), float(b.volume)))
    return out


Fetched = tuple[list[Bar], datetime]  # bars and the fetch time (timezone-aware ET)


async def hist(ib: IB, contract: Stock, duration: str, bar_size: str = "5 mins", prio: int = P1,
               max_wait: float | None = None, probe: bool = False) -> Fetched | None:
    """One regular-hours TRADES request through the pacer. None when the pacer deferred it (window full), or when IBKR
    gives the data to another login (BLOCK): the caller fetches it again later. `probe`: ask in spite of BLOCK."""
    blocked = (lambda: False) if probe else (lambda: BLOCK["on"])
    key = f"{contract.symbol}|{duration}|{bar_size}"
    # Wait for the pacer before taking a concurrency slot, so a long wait never blocks other jobs' requests.
    if not await PACER.acquire(key, contract.symbol, prio, max_wait, stop=blocked):
        return None
    async with HIST_SEM:
        if blocked():
            return None
        fetched_at = wall_et()
        raw = await ib.reqHistoricalDataAsync(
            contract, endDateTime="", durationStr=duration, barSizeSetting=bar_size,
            whatToShow="TRADES", useRTH=True, formatDate=1 if bar_size == "1 day" else 2, timeout=HIST_TIMEOUT,
        )
        await asyncio.sleep(0.5)
    if not raw and blocked():  # refused, not "no bars"
        return None
    return to_bars(raw or []), fetched_at


async def bars_5m(ib: IB, contract: Stock, duration: str, prio: int = P1, max_wait: float | None = None) -> list[Bar]:
    got = await hist(ib, contract, duration, "5 mins", prio, max_wait)
    return got[0] if got else []


async def bars_daily(ib: IB, contract: Stock, prio: int = P1, max_wait: float | None = None,
                     duration: str = "1 Y") -> list[list] | None:
    """Regular-hours daily bars as [date, open, high, low, close, volume] rows (None when the pacer deferred it)."""
    got = await hist(ib, contract, duration, "1 day", prio, max_wait)
    return None if got is None else [day_bar_row(b) for b in got[0]]


def stock(symbol: str) -> Stock:
    return Stock(symbol, "SMART", "USD")


def want_types(ib: IB | None, contracts: Iterable[Stock]) -> asyncio.Task | None:
    """Look up the stock types the cache lacks, in the background (contract details: read-only, outside the
    historical-data pacer). No job waits for it; rows carry the type once it is cached. Never raises."""
    try:
        if ib is None or not ib.isConnected():
            return None
        return STOCK_TYPES.start(list(contracts), ib_fetch(ib))
    except Exception as e:
        log.warning("stock types: %s", e)
        return None


def big_move(bars: list[list], sessions: int = 3) -> bool:
    """A +25% close or a +70% high versus the previous close in the last `sessions` bars."""
    for k in range(len(bars) - 1, max(0, len(bars) - 1 - sessions), -1):
        prev = bars[k - 1][4] if k > 0 else 0
        if prev > 0 and (bars[k][4] / prev - 1 >= 0.25 or bars[k][2] / prev - 1 >= 0.7):
            return True
    return False


# --------------------------------------------------------------------------- local files


def _write_json(path: str, obj: object) -> None:
    tmp = path + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(obj, fh)
    os.replace(tmp, path)


def load_movers(today: date) -> list[str]:
    try:
        with open(MOVERS_FILE) as fh:
            data = json.load(fh)
        return [m["symbol"] for m in data if date.fromisoformat(m["day"]) >= today - timedelta(days=MOVER_DAYS)]
    except Exception:
        return []


def save_movers(today: date, symbols: list[str]) -> None:
    try:
        old = []
        if os.path.exists(MOVERS_FILE):
            with open(MOVERS_FILE) as fh:
                old = [m for m in json.load(fh) if m["symbol"] not in symbols
                       and date.fromisoformat(m["day"]) >= today - timedelta(days=MOVER_DAYS)]
        with open(MOVERS_FILE, "w") as fh:
            json.dump([{"symbol": s, "day": today.isoformat()} for s in symbols] + old, fh)
    except Exception as e:
        log.warning("movers file: %s", e)


def save_daily_symbols(day: str, symbols: list[str]) -> None:
    try:
        with open(DAILY_SYMBOLS_FILE, "w") as f:
            json.dump({"day": day, "symbols": symbols}, f)
    except OSError as e:
        log.warning("could not save daily symbols: %s", e)


def load_daily_symbols(today: date) -> list[str]:
    """Symbols of the last after-close scan from an earlier session (empty when missing or older than a week)."""
    try:
        with open(DAILY_SYMBOLS_FILE) as f:
            d = json.load(f)
        day = date.fromisoformat(d["day"])
        return [str(s) for s in d["symbols"]] if day < today and (today - day).days <= 7 else []
    except (OSError, ValueError, KeyError, TypeError):
        return []


def save_daily_context(day: str, results: list[tuple[str, list[str], list[list]]]) -> None:
    try:
        _write_json(CONTEXT_FILE, {"day": day, "at": wall_et().isoformat(),
                                   "symbols": {s: {"sources": src, "daily": bars[-70:]} for s, src, bars in results}})
    except OSError as e:
        log.warning("could not save the daily context: %s", e)


def load_daily_context(today: date) -> dict[str, dict]:
    """symbol → {"sources", "daily"} from the last after-close scan before `today` (at most a week old)."""
    try:
        with open(CONTEXT_FILE) as f:
            d = json.load(f)
        day = date.fromisoformat(d["day"])
        if not (day < today and (today - day).days <= 7) or not isinstance(d.get("symbols"), dict):
            return {}
        return {str(s): v for s, v in d["symbols"].items() if isinstance(v, dict)}
    except (OSError, ValueError, KeyError, TypeError):
        return {}


def save_next_symbols(reply: dict) -> bool:
    """Keep the preopen reply: {"nextDay", "symbols": [{"s", "every"}], "keep": [...]}. False when it is unusable."""
    try:
        day = date.fromisoformat(str(reply.get("nextDay"))).isoformat()
    except ValueError:
        return False
    syms = []
    for x in reply.get("symbols") or []:
        s = str(x.get("s", "")).upper() if isinstance(x, dict) else ""
        if SYMBOL.match(s):
            syms.append({"s": s, "every": 5 if x.get("every") == 5 else 10})
    keep = [str(s).upper() for s in reply.get("keep") or [] if SYMBOL.match(str(s).upper())]
    try:
        _write_json(NEXT_FILE, {"day": day, "symbols": syms, "keep": keep, "at": wall_et().isoformat()})
        return True
    except OSError as e:
        log.warning("could not save the next-session symbols: %s", e)
        return False


def load_next_symbols() -> dict:
    try:
        with open(NEXT_FILE) as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def load_keep(today: date) -> list[str]:
    """The day plan's `keep` symbols (open multi-day plans) from the last preopen reply, at most a week old."""
    d = load_next_symbols()
    try:
        fresh = abs((date.fromisoformat(str(d.get("day"))) - today).days) <= 7
    except ValueError:
        return []
    return [s for s in d.get("keep", []) if isinstance(s, str) and SYMBOL.match(s)] if fresh else []


def _read_done(today: date, path: str | None = None) -> dict:
    """The done-jobs file for `today` ({} for another day, a missing file or a corrupt one)."""
    path = path or DONE_FILE
    try:
        with open(path) as f:
            d = json.load(f)
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as e:
        log.warning("ignoring the done-jobs file %s: %s", os.path.basename(path), e)
        return {}
    if not isinstance(d, dict) or not isinstance(d.get("jobs"), list):
        log.warning("ignoring the done-jobs file %s: unexpected content", os.path.basename(path))
        return {}
    return d if d.get("day") == today.isoformat() else {}


def load_done(today: date, path: str | None = None) -> set[str]:
    """The once-a-day jobs already finished on `today` (empty for another day, a missing file or a corrupt one)."""
    return {j for j in _read_done(today, path).get("jobs", []) if j in ONCE_A_DAY}


def save_done(today: date, done: Iterable[str], path: str | None = None, orb_rows: list[dict] | None = None) -> bool:
    """Write today's finished once-a-day jobs (tmp file + rename, so a crash never leaves half a file), with the ORB
    signals, which run_hot keeps following for the rest of the day."""
    try:
        _write_json(path or DONE_FILE, {"day": today.isoformat(), "jobs": sorted(j for j in done if j in ONCE_A_DAY),
                                        "orb_rows": list(orb_rows or []), "at": wall_et().isoformat()})
        return True
    except OSError as e:
        log.warning("could not save the done jobs: %s", e)
        return False


def restore_done(d: Day, path: str | None = None, now: datetime | None = None) -> None:
    """On start (and at midnight ET): the jobs that already finished today stay done. 'orb' stays done only with its
    signals (else ORB runs again while its window is open). 'gap' builds its candidates, previous closes and focus in
    memory only, so inside its window (`now`, naive ET) it runs again; after the window nothing would use them."""
    state = _read_done(d.day, path)
    got = {j for j in state.get("jobs", []) if j in ONCE_A_DAY}
    if "orb" in got:
        rows = [r for r in state.get("orb_rows") or [] if isinstance(r, dict) and isinstance(r.get("payload"), dict)
                and isinstance(r.get("symbol"), str)]
        if rows:
            d.orb_rows = rows
        else:
            got.discard("orb")
    if "gap" in got and d.times is not None and now is not None and now < d.times.gap[1]:
        got.discard("gap")
    if got:
        d.done.update(got)
        log.info("%s: already done today (before the restart): %s", d.day.isoformat(), ", ".join(sorted(got)))


def plan_symbols(today: date) -> list[tuple[str, int]]:
    """Next-session symbols from the preopen reply for `today`; without one, the index ETFs, DAILY_EXTRA and the
    recent big movers (Day After candidates). SPY first; at most PLAN_CAP."""
    d = load_next_symbols()
    picked: list[tuple[str, int]] = []
    if d.get("day") == today.isoformat():
        picked = [(x["s"], int(x.get("every", 10))) for x in d.get("symbols", []) if isinstance(x, dict) and SYMBOL.match(str(x.get("s", "")))]
    if not picked:
        picked = [(s, 10) for s in DAILY_ALWAYS + DAILY_EXTRA + load_movers(today)]
    out: dict[str, int] = {"SPY": 10}
    for s, every in sorted(picked, key=lambda x: x[1]):
        out.setdefault(s, every)
    items = list(out.items())
    if len(items) > PLAN_CAP:
        # day-plan sends the symbols most-needed first, so the cut drops the least needed; say which.
        log.warning("plan symbols over the cap of %d: not polled intraday: %s", PLAN_CAP,
                    ", ".join(s for s, _ in items[PLAN_CAP:]))
    return items[:PLAN_CAP]


# --------------------------------------------------------------------------- one day's state


@dataclass
class DailyScan:
    """One after-close scan, kept across its retries: the symbols and their sources, the fetch order, and the daily
    bars fetched so far."""
    pool: dict[str, tuple[Stock, list[str]]]
    order: list[str]
    bars: dict[str, list[list]] = field(default_factory=dict)  # symbols with enough daily bars (25)
    answered: set[str] = field(default_factory=set)            # symbols fetched, with or without enough bars

    def missing(self) -> list[str]:
        """Symbols still to fetch: no request slot yet, or an index ETF without bars (the scan needs all three)."""
        return [s for s in self.order if s not in self.answered or (s in DAILY_ALWAYS and s not in self.bars)]


@dataclass
class Day:
    """What the worker keeps for one ET day (a new one at midnight ET)."""
    day: date
    session: Session
    times: JobTimes | None
    prev_session: date
    done: set[str] = field(default_factory=set)
    last_try: dict[str, datetime] = field(default_factory=dict)
    last_slot: int | None = None
    orb_rows: list[dict] = field(default_factory=list)
    jobs: dict[str, dict] = field(default_factory=dict)          # heartbeat: job → {"at", "n"}
    errors: deque = field(default_factory=lambda: deque(maxlen=5))
    clock: DataClock = field(default_factory=DataClock)
    # day plan
    focus: Focus = field(default_factory=Focus)
    plan: list[str] = field(default_factory=list)
    daily: dict[str, list[list]] = field(default_factory=dict)  # 70 daily rows per symbol
    prev_close: dict[str, tuple[float, str]] = field(default_factory=dict)  # symbol → (close, 'daily' | 'm5')
    prev_first5: dict[str, list[list]] = field(default_factory=dict)
    sources: dict[str, list[str]] = field(default_factory=dict)
    held: dict[str, tuple[list[Bar], datetime]] = field(default_factory=dict)  # today's 5m bars, fetch time (naive ET)
    gap: list[str] | None = None                                 # gap candidates once scanned
    checked: dict[str, datetime] = field(default_factory=dict)   # discovered names and when they were checked
    final_got: set[str] = field(default_factory=set)             # symbols the final sweep has fetched
    # opening bars and the after-close scan, kept across their retries
    opening_rows: dict[str, dict | None] = field(default_factory=dict)  # symbol → row (None: fetched, no bars yet)
    opening_pushed: set[str] = field(default_factory=set)
    opening_late: bool = False                                   # no data in the opening window: fetch until final_at
    scan: DailyScan | None = None
    backup_slot: int | None = None                               # the cycle slot of the last backup fetch


CURRENT: dict[str, Day] = {}


def new_day(today: date, cal: NyseCalendar, now: datetime, day_plan_on: bool | None = None) -> Day:
    s = cal.session(today)
    d = Day(today, s, job_times(s), cal.prev_session(today))
    if not s.open:
        log.info("%s: NYSE closed (%s): no jobs today", today.isoformat(), s.name or "weekend")
    elif s.early:
        log.info("%s: NYSE closes early at %s (%s): after-close jobs move with it", today.isoformat(),
                 s.close_at.strftime("%H:%M") if s.close_at else "?", s.name)
    if s.open and (CFG.day_plan if day_plan_on is None else day_plan_on):
        load_day_plan_context(d, now)
    return d


def load_day_plan_context(d: Day, now: datetime) -> None:
    for sym, v in load_daily_context(d.day).items():
        rows, prev = daily_context(v.get("daily") or [], d.day, d.prev_session)
        d.daily[sym] = rows
        d.sources[sym] = [str(x) for x in v.get("sources") or []]
        if prev is not None:
            d.prev_close[sym] = (prev, "daily")
    for sym, every in plan_symbols(d.day):
        d.plan.append(sym)
        d.focus.set(sym, every, now, PIN_TTL, "plan")
    log.info("day plan: %d plan symbols, daily context for %d symbols", len(d.plan), len(d.daily))


def note_error(d: Day | None, msg: str) -> None:
    if d is not None:
        d.errors.append(f"{now_et().strftime('%H:%M')} {msg}")


def is_block_error(code: int, message: str = "") -> bool:
    """IBKR gives the market data to another login: 162 "Trading TWS session is connected from a different IP address"
    for historical data, 10197 "No market data during competing live session" for quotes."""
    return code == 10197 or (code == 162 and "different ip address" in (message or "").lower())


def unblock(why: str) -> None:
    if BLOCK["on"]:
        log.info("market data is back (%s) after %d minutes", why, (wall_et() - BLOCK["since"]).total_seconds() // 60)
        BLOCK.update(cleared=wall_et().replace(tzinfo=None))
    BLOCK.update(on=False, since=None, tries=0)


def usable(ib: IB) -> bool:
    """Data can arrive: TWS answers, TWS reaches IBKR, and no other login holds the data."""
    return bool(ib.isConnected() and LINK["ok"] and not BLOCK["on"])


def on_ib_error(req_id: int, code: int, message: str, contract=None) -> None:
    """IBKR error events: pacing errors halve the request cap; 1100/1101/1102 track TWS's own link to IBKR;
    a data session held by another login sets BLOCK."""
    d = CURRENT.get("day")
    if is_block_error(code, message):
        if not BLOCK["on"]:
            BLOCK.update(on=True, since=wall_et(), tries=0, in_busy=False)
            log.warning("IBKR gives the market data to another login (%d): the account is open on another device. Jobs "
                        "wait; checking every %d s until the data is back", code, BLOCK_PROBE_S)
            note_error(d, "market data held by another IBKR login")
        return
    if PACER.note_error(code, message):
        log.warning("IBKR pacing error %d: historical requests capped at %d per 10 minutes for 10 minutes", code, PACER.cap())
        note_error(d, f"pacing error {code}")
    elif code == 1100:
        LINK["ok"] = False
        log.warning("TWS lost its connection to IBKR (1100)")
        note_error(d, "TWS lost its connection to IBKR (1100)")
    elif code in (1101, 1102):
        LINK["ok"] = True
        log.info("TWS connection to IBKR restored (%d)", code)


def conn_state(*, tws: bool, link_ok: bool, blocked: bool, live_why: str, deferred: list) -> str:
    """What is wrong with the connection, first match wins: live_account (the worker refused a non-paper session, so
    TWS also reads as down), tws_down (no TWS session: closed, restarting or not logged in), ibkr_link (TWS lost IBKR,
    1100), other_ip (162: the account is open on another device; BLOCK can outlive a TWS session, so it comes after
    tws_down), no_slot (fine, but symbols waited for a request slot in the last 10 minutes), ok."""
    if live_why:
        return "live_account"
    if not tws:
        return "tws_down"
    if not link_ok:
        return "ibkr_link"
    if blocked:
        return "other_ip"
    return "no_slot" if deferred else "ok"


def note_conn(state: str, at: str) -> bool:
    """Record `state` in CONN; True when it changed (then `since` moves to `at`)."""
    if CONN["since"] is not None and CONN["state"] == state:
        return False
    CONN.update(state=state, since=at)
    return True


def current_conn(tws: bool, budget: dict | None = None) -> str:
    budget = PACER.budget() if budget is None else budget
    return conn_state(tws=tws, link_ok=LINK["ok"], blocked=bool(BLOCK["on"]), live_why=LIVE["why"],
                      deferred=budget["deferred"])


def beat_state(ok: bool, tws: bool, conn: str) -> tuple:
    """What the main loop compares to send a heartbeat at once on a change. no_slot comes and goes with every cycle:
    it counts as ok here, so it rides on the regular beat and does not send one by itself."""
    return (ok, bool(BLOCK["on"] and tws), bool(LIVE["why"]), "ok" if conn == "no_slot" else conn)


def heartbeat_row(connected: bool, d: Day, now: datetime, tws: bool = True) -> dict:
    """`tws`: the worker is connected to TWS. `blocked` is reported only then: BLOCK clears on SPY bars or a new
    connection, so with TWS down it could still be set, and the screen would say "open on another device" instead of
    "TWS disconnected". `live_account`: the worker refused the TWS session because it is not paper. `conn`/`conn_since`:
    conn_state and when it last changed."""
    s, jt = d.session, d.times
    polling_until = None if jt is None else (jt.final_at if CFG.day_plan else jt.hot[1])
    stale = bool(connected and polling_until is not None and now <= polling_until
                 and d.clock.stale(now, s.open_at, s.close_at))
    budget = PACER.budget()
    conn = current_conn(tws, budget)
    note_conn(conn, wall_et().isoformat())
    payload = {
        "v": 2, "connected": connected, "conn": conn, "conn_since": CONN["since"], "blocked": bool(BLOCK["on"] and tws), "live_account": bool(LIVE["why"]), "at": wall_et().isoformat(), "phase": phase_at(now, s),
        "lag_s": d.clock.lag_s, "delayed": is_delayed(d.clock.lag_s),
        "as_of": d.clock.as_of.strftime("%H:%M") if d.clock.as_of else None, "stale": stale,
        # copies: the row is serialized in another thread while jobs keep running
        "focus": d.focus.active(now), "budget": budget, "jobs": dict(d.jobs), "errors": list(d.errors),
        "day_plan": CFG.day_plan, "orb": CFG.orb,
        "calendar": {"covered": s.covered, "open": s.open, "early": s.early, "name": s.name},
    }
    if BACKUP["src"] is not None:  # only with BACKUP_SOURCE set: the heartbeat is unchanged otherwise
        payload["backup"] = {"source": BACKUP["src"].name, "last_ok": BACKUP["last_ok"], "symbols": BACKUP["symbols"],
                             "failing": BACKUP["failing"]}
    return {"kind": "heartbeat", "trading_day": d.day.isoformat(), "symbol": None, "payload": payload}


def record(d: Day, job: str, n: int) -> None:
    d.jobs[job] = {"at": wall_et().isoformat(timespec="seconds"), "n": n}


# --------------------------------------------------------------------------- jobs (with or without the day plan)


async def run_orb(ib: IB, today: date) -> list[dict]:
    """Evaluate ORB on stocks in play once the first 5-minute bar has closed."""
    candidates = await scan_many(ib, specs(["TOP_OPEN_PERC_GAIN", "HOT_BY_VOLUME", "TOP_PERC_GAIN", "MOST_ACTIVE"], 50),
                                 ORB_CANDIDATES)
    log.info("ORB: %d candidates", len(candidates))

    late: list[str] = []

    async def one(c: Stock, sources: list[str]):
        try:
            got = await hist(ib, c, "15 D", "5 mins", PB, ORB_WAIT)
            if got is None:  # no request slot within ORB_WAIT
                late.append(c.symbol)
                return None
            bars = got[0]
            if len(todays(bars, today)) < 2:  # the first 5-minute bar is still forming (delayed data)
                return None
            r = evaluate_orb(c.symbol, bars, today, OrbFilters())
            return (r, sources) if r else None
        except Exception as e:
            log.warning("ORB %s: %s", c.symbol, e)
            return None

    results = [x for x in await asyncio.gather(*(one(c, s) for c, s in candidates)) if x]
    srcs = {r.symbol: s for r, s in results}
    picked = top_signals([r for r, _ in results], 20)
    rows = [{
        "kind": "orb", "trading_day": today.isoformat(), "symbol": r.symbol,
        "payload": {**r.payload(), "sources": srcs.get(r.symbol, []), "rank": i + 1, "evaluated": len(results),
                    "status": "waiting", "created": wall_et().isoformat()},
    } for i, r in enumerate(picked)]
    log.info("ORB: %d evaluated, %d signals%s", len(results), len(rows),
             f"; {len(late)} without a request slot, skipped" if late else "")
    return rows


def hot_item(today_bars: list[Bar], prev_close: float | None) -> dict:
    """A hot-snapshot item's numbers from the day's bars so far (the forming bar included)."""
    last = today_bars[-1].close
    return {
        "last": round(last, 4), "change_pct": None if not prev_close else round((last / prev_close - 1) * 100, 2),
        "high": round(max(b.high for b in today_bars), 4), "low": round(min(b.low for b in today_bars), 4),
        "volume": int(sum(b.volume for b in today_bars)),
    }


def every(cfg: Settings | None = None) -> timedelta:
    """The cycle's interval; hot and discovery run at the same pace."""
    return timedelta(minutes=(cfg or CFG).cycle_min)


def side_every(cfg: Settings | None = None) -> timedelta:
    """Hot and discovery: the cycle's pace, but never more often than every 10 minutes (as before CYCLE_MIN)."""
    return max(timedelta(minutes=10), every(cfg))


def slot_at(now: datetime, jt: JobTimes, cfg: Settings | None = None) -> int | None:
    return cycle_slot(now, jt, every(cfg))


def held_item(d: Day, sym: str, now: datetime) -> dict | None:
    """DAY_PLAN=1: the item from bars the last cycle fetched (one interval plus HELD_SLACK), when the previous close is
    known."""
    held, pc = d.held.get(sym), d.prev_close.get(sym)
    if held is None or pc is None or not held[0] or now - held[1] > every() + HELD_SLACK:
        return None
    return hot_item(held[0], pc[0])


async def run_hot(ib: IB, d: Day) -> list[dict]:
    """Snapshot of IBKR's hot stocks plus intraday status of today's ORB signals. Its requests are P2: they never wait
    and leave the request slots to the opening bars and the cycle; a name without a slot is left out this time."""
    today = d.day
    out: list[dict] = []
    deferred: list[str] = []
    reused = 0

    hot = await scan_many(ib, specs(["TOP_PERC_GAIN", "HOT_BY_VOLUME"], 25), HOT_ROWS)
    now = now_et()

    async def snap(c: Stock, sources: list[str]):
        nonlocal reused
        try:
            item = held_item(d, c.symbol, now)
            if item is not None:
                reused += 1
                return {"symbol": c.symbol, "sources": sources, **item}
            got = await hist(ib, c, "2 D", "5 mins", P2)
            if got is None:
                deferred.append(c.symbol)
                return None
            bars, at = got
            today_bars = todays(bars, today)
            prev = [b for b in bars if b.time.date() < today]
            if not today_bars:
                return None
            d.clock.observe(split_forming(today_bars, at.replace(tzinfo=None))[0], at.replace(tzinfo=None))
            return {"symbol": c.symbol, "sources": sources, **hot_item(today_bars, prev[-1].close if prev else None)}
        except Exception as e:
            log.warning("hot %s: %s", c.symbol, e)
            return None

    items = [x for x in await asyncio.gather(*(snap(c, s) for c, s in hot)) if x]
    items.sort(key=lambda x: x["change_pct"] or 0, reverse=True)
    log.info("hot snapshot: %d scanner candidates, %d with intraday data%s%s", len(hot), len(items),
             f" ({reused} from bars already held)" if reused else "",
             f"; {len(deferred)} without a request slot, left out this time" if deferred else "")
    out.append({"kind": "hot_snapshot", "trading_day": today.isoformat(), "symbol": None,
                "payload": {"items": items, "at": wall_et().isoformat()}})

    # Track today's ORB signals: waiting / triggered / stopped, and R so far.
    async def follow(row: dict):
        p = row["payload"]
        try:
            bars = await bars_5m(ib, stock(row["symbol"]), "1 D", P2)
            after_first = [b for b in bars if b.time.date() == today and b.time.time() >= time(9, 35)]
            p.update(track(p["entry"], p["stop"], after_first))
            p["updated"] = wall_et().isoformat()
            return row
        except Exception as e:
            log.warning("track %s: %s", row["symbol"], e)
            return None

    out += [x for x in await asyncio.gather(*(follow(r) for r in d.orb_rows)) if x]
    return out


async def spy_probe(ib: IB, d: Day, prio: int) -> Fetched | None:
    """SPY's 5-minute bars today: one request tells how far the (delayed) data clock is, for every symbol. The bars are
    kept with the held bars, so the opening bars reuse them instead of asking for SPY again."""
    got = await hist(ib, stock("SPY"), "1 D", "5 mins", prio)
    if got is not None:
        naive = got[1].replace(tzinfo=None)
        today_bars = todays(got[0], d.day)
        d.clock.observe(split_forming(today_bars, naive)[0], naive)
        if d.held.get("SPY", ([], datetime.min))[1] <= naive:
            d.held["SPY"] = (today_bars, naive)
    return got


def data_past(got: tuple[list[Bar], datetime] | None, today: date, t: time) -> bool:
    """The data clock of this fetch has passed `t`: every bar that starts before `t` is complete."""
    if not got:
        return False
    bars, at = got
    done, live = split_forming(todays(bars, today), at.replace(tzinfo=None))
    cut = datetime.combine(today, t)
    return bool(done) and (done[-1].time + BAR >= cut or (live is not None and live.time >= cut))


async def opening_ready(ib: IB, d: Day) -> bool:
    """IBKR bars on an account without real-time API data arrive about 15 minutes late: at 10:01 only the bars up to
    ~09:45 exist. Check SPY (one request, or the bars already held) until its 09:55 bar is complete."""
    if data_past(d.held.get("SPY"), d.day, OPENING_END):
        return True
    return data_past(await spy_probe(ib, d, P1), d.day, OPENING_END)


def opening_symbols(d: Day) -> list[str]:
    """The last after-close scan's symbols in fetch order: SPY (its probe bars are reused), the symbols the day plan
    watches (plan symbols first), then the rest in scan order."""
    syms = load_daily_symbols(d.day)
    first = ranked(d, (set(d.focus.hints) | {"SPY"}) & set(syms))
    return list(dict.fromkeys(first + syms))


def opening_row(today: date, sym: str, bars: list[Bar]) -> dict | None:
    """The opening_bars row (the 09:30–09:55 bars), or None when there are none yet."""
    first = [b for b in bars if b.time.date() == today and time(9, 30) <= b.time.time() < OPENING_END]
    if not first:
        return None
    return {"kind": "opening_bars", "trading_day": today.isoformat(), "symbol": sym,
            "payload": {"bars": [[b.time.strftime("%H:%M"), b.open, b.high, b.low, b.close, int(b.volume)] for b in first],
                        "at": wall_et().isoformat()}}


async def run_opening(ib: IB, d: Day, symbols: list[str]) -> list[str]:
    """After 10:00 ET: today's first six 5-minute bars (the first 30 minutes) into d.opening_rows, for the symbols
    without a row yet. Bars already held serve when their 09:55 bar is complete; the rest is one PB request each, in
    order, ahead of hot and discovery but behind the plan symbols (PB leaves the cycle's P0/P1 requests a share of 20
    per window). With DAY_PLAN=1 the fetched bars of focus symbols also become session_bars rows, so the cycle need not
    ask for them again (rows_from skips a symbol the cycle fetched more recently meanwhile). Returns the symbols that
    got no request slot."""
    today = d.day
    fresh: dict[str, Fetched] = {}
    deferred: list[str] = []

    async def one(sym: str) -> None:
        try:
            held = d.held.get(sym)
            if data_past(held, today, OPENING_END):
                d.opening_rows[sym] = opening_row(today, sym, held[0])
                return
            got = await hist(ib, stock(sym), "1 D", "5 mins", PB, BATCH_WAIT)
            if got is None:
                deferred.append(sym)
                return
            fresh[sym] = got
            d.opening_rows[sym] = opening_row(today, sym, got[0])
        except Exception as e:
            log.warning("opening %s: %s", sym, e)
            d.opening_rows[sym] = None

    await asyncio.gather(*(one(s) for s in symbols if d.opening_rows.get(s) is None))
    focus = {s: g for s, g in fresh.items() if s in d.focus.hints}
    if CFG.day_plan and focus:
        await push(rows_from(d, focus), chunk=10)
    return [s for s in symbols if s in deferred]


def fetch_rank(sources: list[str]) -> int:
    """Fetch order of an after-close scan symbol: INDEX, KEEP, WATCH, then the $1+ scanners' finds, the gainers/losers,
    and last the recent movers."""
    for i, tag in enumerate(FETCH_FIRST):
        if tag in sources:
            return i
    if any(s not in GL_SIDES and s != "RECENT_MOVER" for s in sources):
        return len(FETCH_FIRST)
    return len(FETCH_FIRST) + (1 if any(s in GL_SIDES for s in sources) else 2)


async def new_daily_scan(ib: IB, today: date, keep: list[str] | None = None) -> DailyScan:
    """After the close: the symbols to fetch. TWS scanners (stocks from $1), the lesson-3 gainers and losers, the index
    ETFs, your extra symbols, the day plan's `keep` symbols and recent big movers (at most MOVERS_CAP that no other
    source brought in, newest first)."""
    rnd = ScanRound()
    found = await scan_many(ib, specs(DAILY_SCANS, 50, 1), DAILY_CANDIDATES, rnd=rnd)
    movers = await scan_many(ib, GL_SCANS, 2 * GL_ROWS, rnd=rnd)
    pool: dict[str, tuple[Stock, list[str]]] = {}
    tagged = [(c, s) for c, src in found + movers for s in src]
    tagged += [(stock(s), "INDEX") for s in DAILY_ALWAYS] + [(stock(s), "WATCH") for s in DAILY_EXTRA]
    known = {c.symbol for c, _ in tagged} | set(keep or [])
    recent = load_movers(today)
    extra = set([s for s in recent if s not in known][:MOVERS_CAP])
    tagged += [(stock(s), "RECENT_MOVER") for s in recent if s in known or s in extra]
    tagged += [(stock(s), "KEEP") for s in keep or []]
    for c, tag in tagged:
        srcs = pool.setdefault(c.symbol, (c, []))[1]
        if tag not in srcs:
            srcs.append(tag)
    log.info("daily scan: %d symbols (%d from TWS scanners, %d from the gainers/losers scan, %d of %d recent movers "
             "added)", len(pool), len(found), len(movers), len(extra), len([s for s in recent if s not in known]))
    order = sorted(pool, key=lambda s: fetch_rank(pool[s][1]))  # stable: scanner order within each rank
    return DailyScan(pool, order)


async def fetch_daily_scan(ib: IB, scan: DailyScan) -> list[str]:
    """A year of daily bars for each symbol still missing, in fetch order (P1, waiting up to SCAN_WAIT: the pacer
    serves them in that order). Returns the symbols still missing afterwards. Meanwhile the stock types the cache lacks
    are looked up (not through the pacer); once the bars are in, it waits for them at most TYPE_GRACE_S, and a lookup
    still running then goes on in the background for the next scan."""
    types = want_types(ib, [scan.pool[s][0] for s in scan.order])
    async def one(sym: str) -> None:
        try:
            bars = await bars_daily(ib, scan.pool[sym][0], P1, SCAN_WAIT)
        except Exception as e:
            log.warning("daily %s: %s", sym, e)
            bars = []
        if bars is None:
            return  # no request slot: missing
        scan.answered.add(sym)
        if len(bars) >= 25:
            scan.bars[sym] = bars

    await asyncio.gather(*(one(s) for s in scan.missing()))
    if types is not None and not types.done():
        await asyncio.wait({types}, timeout=TYPE_GRACE_S)
    return scan.missing()


def daily_scan_rows(today: date, scan: DailyScan, stock_type: Callable[[str], str | None] | None = None) -> list[dict]:
    """One daily_scan row per symbol with enough bars (the app's strategy scanner evaluates them); also saves the big
    movers, the symbols for tomorrow's opening bars and the daily context. `stock_type` is IBKR's stockType ("COMMON",
    "ETF", ...) from the cache, or None when unknown."""
    type_of = STOCK_TYPES.get if stock_type is None else stock_type
    results = [(sym, src, scan.bars[sym]) for sym, (_, src) in scan.pool.items() if sym in scan.bars]
    dropped = [sym for sym, src, bars in results if not keep_scanned(src, bars)]
    results = [r for r in results if r[0] not in dropped]
    if dropped:
        log.info("daily scan: %d gainers/losers below the 7%% move dropped", len(dropped))
    save_movers(today, [sym for sym, _, bars in results if big_move(bars)])
    if results:
        last_day = max(bars[-1][0] for _, _, bars in results)
        save_daily_symbols(last_day, [sym for sym, _, _ in results])
        save_daily_context(last_day, results)
    at = wall_et().isoformat()
    rows = [{"kind": "daily_scan", "trading_day": bars[-1][0], "symbol": sym,
             "payload": {"sources": src, "stock_type": type_of(sym), "bars": bars, "at": at}}
            for sym, src, bars in results]
    log.info("daily scan: %d symbols with daily bars", len(rows))
    return rows


def log_missing(what: str, missing: list[str], total: int, then: str) -> None:
    log.warning("%s: %d of %d symbols missing (no request slot%s): %s%s; %s", what, len(missing), total,
                ", or an index ETF without bars" if what == "daily scan" else "", ", ".join(missing[:20]),
                " …" if len(missing) > 20 else "", then)


async def after_scan_message(send: bool = True) -> None:
    """DAY_PLAN=1: day-plan preopen (evening plan, next-session symbols), with the scan-alert close message as the
    fallback when that call fails. Otherwise the scan-alert close message, as before."""
    if CFG.day_plan:
        reply = await day_plan("preopen", send=send and CFG.alerts)
        if reply is not None:
            # preopen answered (and sent its message): a second, "close" message would repeat the evening plan
            if not save_next_symbols(reply):
                log.warning("day-plan preopen: no usable next-session symbols in the reply; tomorrow's plan symbols "
                            "fall back to the index ETFs, DAILY_EXTRA and recent movers")
            return
        log.warning("day-plan preopen failed%s", ": sending the scan-alert close message instead" if send else "")
    if send:
        await alert("close")


# --------------------------------------------------------------------------- day plan jobs (DAY_PLAN=1)


def clock_start(got: dict[str, Fetched], day: date) -> datetime | None:
    """The newest bar start any symbol showed in this batch: the forming bar at the data clock."""
    starts = [t[-1].time for t in (todays(b, day) for b, _ in got.values()) if t]
    return max(starts) if starts else None


def rows_from(d: Day, got: dict[str, Fetched], source: str = "ibkr") -> list[dict]:
    """session_bars rows for the fetched symbols; also updates the held bars, the focus fetch times and the clock.
    A symbol fetched again meanwhile (the cycle, while a long opening batch waited for its last slots) is skipped, so
    an older fetch never replaces newer bars."""
    got = {s: g for s, g in got.items() if s not in d.held or d.held[s][1] <= g[1].replace(tzinfo=None)}
    start = clock_start(got, d.day)
    rows = []
    for sym, (bars, at) in sorted(got.items()):
        naive = at.replace(tzinfo=None)
        today_bars = todays(bars, d.day)
        d.held[sym] = (today_bars, naive)
        d.focus.mark(sym, naive)
        d.clock.observe(split_forming(today_bars, naive, start)[0], naive)
        pc = d.prev_close.get(sym)
        payload = session_payload(d.day, at, today_bars, daily=d.daily.get(sym), prev_close=pc[0] if pc else None,
                                  prev_close_src=pc[1] if pc else None, prev_first5=d.prev_first5.get(sym),
                                  sources=d.sources.get(sym, ()), stock_type=STOCK_TYPES.get(sym), clock_start=start,
                                  lag_hint=d.clock.lag_s)
        if source != "ibkr":  # IBKR rows stay exactly as before
            payload["source"] = source
        rows.append({"kind": "session_bars", "trading_day": d.day.isoformat(), "symbol": sym, "payload": payload})
    return rows


async def fetch_many(ib: IB, wanted: list[tuple[str, int]], duration: str = "1 D") -> tuple[dict[str, Fetched], list[str]]:
    """5-minute bars for (symbol, priority) pairs: the fetched ones, and the symbols that got no request slot."""
    deferred: list[str] = []

    async def one(sym: str, prio: int):
        try:
            got = await hist(ib, stock(sym), duration, "5 mins", prio)
            if got is None:
                deferred.append(sym)
            return sym, got
        except Exception as e:
            log.warning("session bars %s: %s", sym, e)
            return sym, None

    got = {s: g for s, g in await asyncio.gather(*(one(s, p) for s, p in wanted)) if g is not None}
    return got, [s for s, _ in wanted if s in deferred]


def ranked(d: Day, symbols: Iterable[str]) -> list[str]:
    """Symbols by importance, so a cut keeps the right ones: SPY, the plan symbols (in plan order), then the gap
    candidates, movers and the engine's other hints (by name within each)."""
    def key(s: str) -> tuple[int, int, str]:
        if s == "SPY":
            return 0, 0, s
        if s in d.plan:
            return 1, d.plan.index(s), s
        return SOURCE_RANK.get(d.focus.source(s) or "engine", SOURCE_RANK["engine"]), 0, s
    return sorted(set(symbols), key=key)


def apply_watch(d: Day, watch: object, now: datetime) -> int:
    """day-plan's watch hints: poll every 5 or 10 minutes; 0 drops the symbol. Hints lapse after ENGINE_TTL."""
    n = 0
    for w in watch if isinstance(watch, list) else []:
        s = str(w.get("s", "")).upper() if isinstance(w, dict) else ""
        if not SYMBOL.match(s):
            continue
        every = w.get("every")
        every = every if every in (0, 5, 10) else 10
        src = "plan" if s in d.plan else "gap" if s in (d.gap or []) else "engine"
        d.focus.set(s, every, now, PIN_TTL if s == "SPY" else ENGINE_TTL, src)
        n += 1
    return n


def default_focus(d: Day, now: datetime) -> None:
    """day-plan unreachable: keep watching the plan symbols and SPY (spec §1 principle 4)."""
    for s in ["SPY"] + d.plan:
        if s not in d.focus.hints:
            d.focus.set(s, 10, now, ENGINE_TTL, "plan")


async def live_call(d: Day, mode: str, symbols: list[str], now: datetime) -> None:
    reply = await day_plan(mode, symbols)
    if reply is not None and mode == "live":
        apply_watch(d, reply.get("watch"), now)
    elif reply is None:
        note_error(d, f"day-plan {mode} failed")
        default_focus(d, now)


def priority(d: Day, sym: str) -> int:
    return P1 if sym == "SPY" or sym in d.plan or d.focus.source(sym) == "gap" else P2


async def gap_candidates(ib: IB, failed: list[str] | None = None) -> list[tuple[Stock, list[str]]]:
    rnd = ScanRound()
    up = await scan_many(ib, GAP_UP_SCANS, GAP_PER_SIDE, failed, rnd)
    down = await scan_many(ib, GAP_DOWN_SCANS, GAP_PER_SIDE, failed, rnd)
    seen: dict[str, tuple[Stock, list[str]]] = {}
    for c, src in up + down:
        seen.setdefault(c.symbol, (c, src))
    return list(seen.values())


async def scan_gaps(ib: IB, d: Day) -> None:
    """The gap scanners, into d.gap. The job calls this on every try while the list is empty: a scanner that failed
    or came back empty at 09:35 gets another chance before the 09:30 bar is complete."""
    failed: list[str] = []
    found = await gap_candidates(ib, failed)
    again = d.gap is not None
    d.gap = [c.symbol for c, _ in found]
    for c, src in found:
        d.sources[c.symbol] = list(dict.fromkeys(d.sources.get(c.symbol, []) + src))
    if d.gap:
        log.info("gap job: %d candidates%s (%s)", len(d.gap), " on a new scan" if again else "", ", ".join(d.gap))
    else:
        why = "every gap scanner failed" if len(failed) == len(GAP_UP_SCANS) + len(GAP_DOWN_SCANS) else "scanners empty"
        log.info("gap job: no candidates yet (%s); scanning again on the next try", why)


async def job_gap(ib: IB, d: Day, now: datetime) -> None:
    """From 09:35:20 ET: gap candidates, then every 60 s until SPY's 09:30 bar is complete (≈09:50 with delayed data),
    then the first bars of the candidates (3 days, for the previous openings), the plan symbols and SPY."""
    if not d.gap:  # not scanned yet, or nothing found so far: scan (again)
        await scan_gaps(ib, d)
    spy = await spy_probe(ib, d, P0)
    if spy is None:
        log.info("gap job: no request slot for SPY; checking again in 60 s")
        return
    if not data_past(spy, d.day, time(9, 35)):
        log.info("gap job: the 09:30 bar is not complete yet (IBKR data is about 15 minutes late); checking again in 60 s")
        return
    names = d.gap or []
    if not names:
        log.warning("gap job: no gap candidates today (the scanners found none by the time the 09:30 bar was complete)")
        note_error(d, "gap job: no gap candidates")
    rest = [s for s in d.plan if s != "SPY" and s not in names]
    got, deferred = await fetch_many(ib, [(s, P0) for s in names], "3 D")
    for sym, (b, _) in got.items():
        prev, first5 = previous_sessions(b, d.day)
        d.prev_first5[sym] = first5
        if prev is not None and sym not in d.prev_close:
            d.prev_close[sym] = (prev, "m5")
    more, deferred_plan = await fetch_many(ib, [(s, P0) for s in rest])
    got.update(more)
    got["SPY"] = spy
    rows = rows_from(d, got)
    await push(rows, chunk=10)
    want_types(ib, [stock(s) for s in got])
    for s in names:
        if s not in d.plan:
            d.focus.set(s, 10, now, ENGINE_TTL, "gap")
    await live_call(d, "live", ranked(d, got)[:LIVE_SYMBOLS], now)
    d.done.add("gap")
    if d.times is not None:  # these bars are fresh: the cycle starts at the next 5-minute boundary
        d.last_slot = slot_at(now_et(), d.times)
    record(d, "gap", len(names))
    late = deferred + deferred_plan
    log.info("gap job: %d rows (%d gap candidates)%s", len(rows), len(names),
             f"; {len(late)} without a request slot, left to the cycle: {', '.join(late)}" if late else "")


async def job_cycle(ib: IB, d: Day, now: datetime) -> None:
    """Every 5 minutes: the focus symbols that are due → session_bars → day-plan live."""
    d.focus.expire(now)
    if "SPY" not in d.focus.hints:
        d.focus.set("SPY", 10, now, PIN_TTL, "plan")
    due = ranked(d, d.focus.due(now))  # SPY, the plan symbols, then the rest: first in the pacer's line within a priority
    wanted = sorted(((s, priority(d, s)) for s in due), key=lambda x: x[1])[:CYCLE_MAX]
    got, deferred = await fetch_many(ib, wanted)
    rows = rows_from(d, got)
    await push(rows, chunk=10)
    want_types(ib, [stock(s) for s in got])
    await live_call(d, "live", ranked(d, set(got) | set(d.focus.active(now)))[:LIVE_SYMBOLS], now)
    record(d, "cycle", len(rows))
    log.info("cycle: %d of %d symbols fetched%s, data as of %s", len(rows), len(wanted),
             f" ({len(deferred)} without a request slot, next cycle)" if deferred else "",
             d.clock.as_of.strftime("%H:%M") if d.clock.as_of else "-")


def backup_due(now: datetime, d: Day, src: BarSource | None, *, usable_now: bool,
               busy: Callable[[str], bool] = lambda name: False) -> bool:
    """A backup fetch now: a source is configured, IBKR gives no data, DAY_PLAN=1, inside the cycle window of a session
    day, once per cycle slot, and not while one is running."""
    if src is None or usable_now or not CFG.day_plan or d.times is None or busy("backup"):
        return False
    slot = slot_at(now, d.times)
    return slot is not None and slot != d.backup_slot


async def job_backup(src: BarSource, d: Day, now: datetime) -> None:
    """IBKR gives no data: SPY and the plan symbols from the backup source → session_bars (source "backup") →
    `day-plan live`. A failure is logged once per streak; the next slot tries again."""
    symbols = ranked(d, {"SPY"} | set(d.plan))[:CYCLE_MAX]
    try:
        got = await src.bars_5m(symbols, d.day)
    except Exception as e:
        if not BACKUP["failing"]:
            log.warning("backup source %s failed: %s; trying again next cycle", src.name, str(e) or type(e).__name__)
        BACKUP["failing"] = True
        return
    if BACKUP["failing"]:
        log.info("backup source %s answers again", src.name)
    BACKUP["failing"] = False
    rows = rows_from(d, got, "backup")
    if rows:
        await push(rows, chunk=10)
        await live_call(d, "live", ranked(d, {r["symbol"] for r in rows})[:LIVE_SYMBOLS], now)
    BACKUP.update(last_ok=wall_et().isoformat(timespec="seconds"), symbols=len(rows))
    record(d, "backup", len(rows))
    log.info("backup: %d of %d symbols from %s, data as of %s", len(rows), len(symbols), src.name,
             d.clock.as_of.strftime("%H:%M") if d.clock.as_of else "-")


def eod_symbols(d: Day, now: datetime) -> list[str]:
    """day-plan eod: SPY, every plan symbol, then the rest of the focus and what the final sweep fetched."""
    return ranked(d, set(d.focus.active(now)) | d.final_got | set(d.plan) | {"SPY"})[:LIVE_SYMBOLS]


async def job_final(ib: IB, d: Day, now: datetime) -> None:
    """After the close: SPY, the plan symbols and the focus once more at P0 (the day's last bars) → session_bars →
    day-plan eod. A symbol that got no request slot is fetched on the next try (every 5 minutes); eod waits for it
    until the last try of the window."""
    d.focus.expire(now)
    wanted = [s for s in ranked(d, set(d.focus.active(now)) | set(d.plan) | {"SPY"}) if s not in d.final_got]
    got, deferred = await fetch_many(ib, [(s, P0) for s in wanted])
    rows = rows_from(d, got)
    if await push(rows, chunk=10):
        d.final_got.update(got)
    else:
        deferred = [s for s in wanted if s not in d.final_got]
    record(d, "final", len(d.final_got))
    last = d.times is None or now + timedelta(minutes=5) >= d.times.final_at + FINAL_WINDOW
    if deferred and not last:
        log_missing("final sweep", deferred, len(wanted), "trying them again in 5 minutes, then day-plan eod")
        return
    if deferred:
        log_missing("final sweep", deferred, len(wanted), "last try: day-plan eod without them")
    await live_call(d, "eod", eod_symbols(d, now), now)
    d.done.add("final")
    log.info("final sweep: %d symbols, data as of %s", len(d.final_got),
             d.clock.as_of.strftime("%H:%M") if d.clock.as_of else "-")


async def job_discovery(ib: IB, d: Day, now: datetime) -> None:
    """Every 10 minutes: the gainers/losers scan (lesson3 §4.10), on above-average volume, plus the 5-minute volume
    leaders (DISCOVERY_SCANS). New names get one row; movers of ±8% from the
    previous close (Spring, Reversal) join the focus for an hour, renewed while the scanner still lists them. Every
    checked name waits RECHECK before it is checked again, so names that pass 7% but not 8% do not take every run."""
    found = await scan_many(ib, DISCOVERY_SCANS, 3 * GL_ROWS)
    for c, _ in found:
        if d.focus.source(c.symbol) == "mover":
            d.focus.extend(c.symbol, now, MOVER_TTL)
    new = [(c, src) for c, src in found if c.symbol not in d.focus.hints
           and now - d.checked.get(c.symbol, datetime.min) >= RECHECK][:DISCOVERY_MAX]
    rows, added, deferred = [], 0, []
    for c, src in new:
        sym = c.symbol
        if sym not in d.daily:
            daily = await bars_daily(ib, c, P3, duration="4 M")
            if daily is None:
                deferred.append(sym)
                continue  # window full: checked on a later run
            d.daily[sym], prev = daily_context(daily, d.day, d.prev_session)
            if prev is not None:
                d.prev_close[sym] = (prev, "daily")
        got = await hist(ib, c, "1 D", "5 mins", P3)
        if got is None:
            deferred.append(sym)
            continue
        d.checked[sym] = now
        st = day_stats(todays(got[0], d.day))
        prev = d.prev_close.get(sym, (None, ""))[0]
        side = max((GL_SIDES.get(s, 0) for s in src), key=abs, default=0)
        if st is None or not passes_gainers_losers(prev, st[0], None, side):
            continue
        d.sources[sym] = list(dict.fromkeys(d.sources.get(sym, []) + src))
        rows += rows_from(d, {sym: got})
        if is_mover(prev, st[1], st[2]):
            d.focus.set(sym, 10, now, MOVER_TTL, "mover")
            added += 1
    await push(rows, chunk=10)
    want_types(ib, [c for c, _ in new])
    record(d, "discovery", added)
    log.info("discovery: %d listed, %d checked, %d without a request slot, %d movers added", len(found),
             len(new) - len(deferred), len(deferred), added)


# --------------------------------------------------------------------------- job wrappers and the schedule


async def job_orb(ib: IB, d: Day, now: datetime) -> None:
    if not data_past(await spy_probe(ib, d, P1), d.day, time(9, 35)):  # 40 requests only once the first bar is out
        log.info("ORB: the first 5-minute bar is not complete yet (delayed data); retrying in 3 minutes until 10:30")
        return
    rows = await run_orb(ib, d.day)
    if rows:
        d.orb_rows = rows
        await push(rows)
        d.done.add("orb")  # done for today
    else:
        log.info("ORB: no signals (scanner empty or blocked); retrying in 3 minutes until 10:30")


async def job_hot(ib: IB, d: Day, now: datetime) -> None:
    rows = await run_hot(ib, d)
    if BLOCK["on"]:  # an empty snapshot must not replace the last good one
        return
    await push(rows)
    record(d, "hot", len(rows[0]["payload"]["items"]) if rows else 0)


async def job_opening(ib: IB, d: Day, now: datetime) -> None:
    """The opening bars, pushed as they come. The "open" message goes once every symbol has had its request (or at
    the last try before 11:30), so it never reads a partial set while more is on the way."""
    symbols = opening_symbols(d)
    if not symbols:
        log.info("opening bars: no after-close scan from an earlier session; nothing to fetch today")
        d.done.add("opening")
        return
    if not await opening_ready(ib, d):
        log.info("opening bars: the 09:55 bar is not complete yet (delayed data); retrying in 5 minutes")
        return
    started = wall_et()
    late = d.times is not None and now >= d.times.opening[1]  # catching up after an outage
    deferred = await run_opening(ib, d, symbols)
    now += wall_et() - started  # a try can take up to BATCH_WAIT: judge "last" at its end
    rows = [r for s, r in d.opening_rows.items() if r is not None and s not in d.opening_pushed]
    if rows:
        if not await push(rows, chunk=20):
            log.warning("opening bars: push failed; retrying in 5 minutes until 11:30")
            return
        d.opening_pushed.update(r["symbol"] for r in rows)
    if BLOCK["on"]:
        log.info("opening bars: %d pushed; the rest once the market data is back", len(d.opening_pushed))
        return
    have = len(d.opening_pushed)
    last = d.times is None or now + timedelta(minutes=5) >= opening_until(d)
    if deferred and not last:
        log_missing("opening bars", deferred, len(symbols),
                    f"{have} pushed so far; the rest in 5 minutes, then the 'open' message")
        return
    if not have and not last:
        log.info("opening bars: no bars yet; retrying in 5 minutes until 11:30")
        return
    if deferred:
        log_missing("opening bars", deferred, len(symbols), "last try: the 'open' message goes without them")
    empty = [s for s in symbols if d.opening_rows.get(s) is None and s not in deferred]
    log.info("opening bars: %d of %d symbols%s", have, len(symbols),
             f" ({len(empty)} without bars from 09:30–10:00: {', '.join(empty[:10])})" if empty else "")
    d.done.add("opening")
    record(d, "opening", have)
    if have and late:
        log.info("opening bars: fetched after their window, so no 'open' message")
    elif have:
        await alert("open")


async def job_daily(ib: IB, d: Day, now: datetime) -> None:
    """The after-close scan. Symbols that got no request slot (or an index ETF without bars) are fetched on the next
    try, 10 minutes later; the rows and the evening message wait for them until the last try before the window ends."""
    if d.scan is None:
        d.scan = await new_daily_scan(ib, d.day, load_keep(d.day))
    missing = await fetch_daily_scan(ib, d.scan)
    last = d.times is None or now + timedelta(minutes=10) >= d.times.scan[1]
    if BLOCK["on"] and not d.scan.answered:
        d.scan = None  # the scanners answer empty while another login holds the data: build the list again
        return
    if missing and not last:
        log_missing("daily scan", missing, len(d.scan.order), "trying them again in 10 minutes")
        return
    if missing:
        log_missing("daily scan", missing, len(d.scan.order), "last try: pushing the rest")
    rows = daily_scan_rows(d.day, d.scan)
    if not rows:
        log.warning("daily scan: no symbol with daily bars; scanning again in 10 minutes")
        d.scan = None
        return
    if await push(rows, chunk=10):
        d.done.add("daily")
        record(d, "daily", len(rows))
        await after_scan_message()
    else:
        log.warning("daily scan: push failed; retrying in 10 minutes")


JOB_FUNCS: dict[str, Callable[[IB, Day, datetime], Awaitable[None]]] = {
    "orb": job_orb, "hot": job_hot, "opening": job_opening, "daily": job_daily,
    "gap": job_gap, "cycle": job_cycle, "discovery": job_discovery, "final": job_final,
}
JOB_TIMEOUTS = {"opening": LONG_JOB_TIMEOUT, "daily": LONG_JOB_TIMEOUT}


def opening_until(d: Day) -> datetime:
    """The end of the opening bars' window: 11:30, or the final sweep when there was no data in the window."""
    return d.times.final_at if d.opening_late else d.times.opening[1]


def note_outage(d: Day, now: datetime, ok: bool) -> None:
    """No data inside the opening window, or a window that passed without a single try (TWS closed, the Mac asleep, a
    late start): the opening bars may still be fetched until the final sweep."""
    jt = d.times
    if jt is None or "opening" in d.done:
        return
    if (not ok and jt.opening[0] <= now < jt.opening[1]) or (now >= jt.opening[1] and "opening" not in d.last_try):
        d.opening_late = True


def probe_busy(now: datetime, d: Day) -> bool:
    """From the open until the evening jobs end: jobs wait for the data, so probe often."""
    jt = d.times
    return jt is not None and jt.open <= now < jt.scan[1]


def note_probe(now: datetime, d: Day) -> None:
    """A probe goes out now. Only probes in the busy hours count toward the backoff, and they count from 1 again when
    the busy hours start, so a block left over from the evening still gets a probe every minute at the open."""
    busy = probe_busy(now, d)
    if busy and not BLOCK.get("in_busy"):
        BLOCK["tries"] = 0
    BLOCK["in_busy"] = busy
    if busy:
        BLOCK["tries"] = BLOCK.get("tries", 0) + 1


def probe_every(now: datetime, d: Day) -> timedelta:
    """How often to ask whether the data is back: often from the open until the evening jobs end, else rarely."""
    if not probe_busy(now, d):
        return timedelta(seconds=BLOCK_PROBE_IDLE_S)
    # 60 s three times, then 2, 4, 5 minutes: a long block costs few request slots. Until a probe in these busy hours
    # has gone out (in_busy), the count is the evening's, which note_probe resets: the first one waits 60 s.
    tries = BLOCK.get("tries", 0) if BLOCK.get("in_busy") else 0
    return timedelta(seconds=BLOCK_PROBE_S if tries < 3 else min(BLOCK_PROBE_MAX_S, BLOCK_PROBE_S * 2 ** (tries - 2)))


async def job_probe(ib: IB) -> None:
    """While another login holds the data: one SPY request; bars mean it is back."""
    got = await hist(ib, stock("SPY"), "1 D", "5 mins", P1, probe=True)
    if got and got[0]:
        unblock("SPY bars arrived")


def opening_first(d: Day, now: datetime, busy: Callable[[str], bool]) -> bool:
    """The opening bars are being fetched, or will be within one hot interval: the data clock is past 09:50 and their
    09:55 bar completes when it reaches 10:00. Hot and discovery wait meanwhile, so the request slots go to them."""
    jt = d.times
    if jt is None or "opening" in d.done or not jt.opening[0] <= now < jt.opening[1]:
        return False
    return busy("opening") or (d.clock.as_of is not None and d.clock.as_of >= jt.open + timedelta(minutes=20))


def due_jobs(now: datetime, d: Day, cfg: Settings, busy: Callable[[str], bool] = lambda name: False) -> list[str]:
    """The jobs to start now. None on days without a session; the day-plan jobs only with DAY_PLAN=1."""
    jt = d.times
    if jt is None:
        return []

    def since(name: str, gap: timedelta) -> bool:
        return now - d.last_try.get(name, datetime.min) >= gap

    def inside(w: tuple[datetime, datetime]) -> bool:
        return w[0] <= now < w[1]

    def waits(name: str, every: timedelta) -> bool:
        """Hot and discovery give way to the opening bars, but skip at most one run."""
        return opening_first(d, now, busy) and not since(name, 2 * every)

    out = []
    if cfg.orb and "orb" not in d.done and inside(jt.orb) and since("orb", timedelta(minutes=3)):
        out.append("orb")
    pace, side = every(cfg), side_every(cfg)
    if jt.hot[0] <= now <= jt.hot[1] and since("hot", side) and not waits("hot", side):
        out.append("hot")
    # data back after a block: one catch-up cycle at once, and the opening bars wait for it (the plan symbols first)
    cleared, last_cycle = BLOCK.get("cleared"), d.last_try.get("cycle", datetime.min)
    in_window = cleared is not None and jt.cycle[0] <= cleared <= jt.cycle[1]
    # a gap job that ran after the block cleared already fetched the plan symbols: no catch-up on top of it
    catch_up = (cfg.day_plan and in_window and last_cycle < cleared and "gap" in d.done
                and d.last_try.get("gap", datetime.min) < cleared)
    catching_up = catch_up or (in_window and busy("cycle") and timedelta(0) <= last_cycle - cleared < CATCH_UP_START)
    if ("opening" not in d.done and inside((jt.opening[0], opening_until(d))) and since("opening", timedelta(minutes=5))
            and not catching_up):
        out.append("opening")
    if "daily" not in d.done and inside(jt.scan) and since("daily", timedelta(minutes=10)):
        out.append("daily")
    if cfg.day_plan:
        gap_pending = "gap" not in d.done and now < jt.gap[1]
        if gap_pending and now >= jt.gap[0] and since("gap", timedelta(seconds=60)):
            out.append("gap")
        if not gap_pending and not busy("gap"):
            slot = cycle_slot(now, jt, pace)
            if (slot is not None and slot != d.last_slot) or (catch_up and jt.cycle[0] <= now <= jt.cycle[1]):
                out.append("cycle")
            if inside(jt.discovery) and since("discovery", side) and not waits("discovery", side):
                out.append("discovery")
        if ("final" not in d.done and inside((jt.final_at, jt.final_at + FINAL_WINDOW)) and not busy("cycle")
                and since("final", timedelta(minutes=5))):
            out.append("final")
    return [n for n in out if not busy(n)]


def give_up(d: Day, now: datetime, cfg: Settings | None = None) -> None:
    """Jobs whose window closed without success: log once and stop retrying for today."""
    jt = d.times
    if jt is None:
        return
    if "opening" not in d.done and now >= opening_until(d) and "opening" in d.last_try:
        log.warning("opening bars: gave up for today (see the warnings above)")
        d.done.add("opening")
    if (cfg or CFG).day_plan and "gap" not in d.done and now >= jt.gap[1] and "gap" in d.last_try:
        log.warning("gap job: gave up at %s without a complete 09:30 bar", jt.gap[1].strftime("%H:%M"))
        note_error(d, "gap job gave up")
        d.done.add("gap")


class Jobs:
    """Each job runs as its own task, so a slow job (waiting for the pacer) never stops the heartbeat or other jobs."""

    def __init__(self) -> None:
        self.tasks: dict[str, asyncio.Task] = {}

    def busy(self, name: str) -> bool:
        t = self.tasks.get(name)
        return t is not None and not t.done()

    def start(self, name: str, coro: Awaitable[None], timeout: float) -> None:
        self.tasks[name] = asyncio.create_task(self._run(name, coro, timeout))

    async def _run(self, name: str, coro: Awaitable[None], timeout: float) -> None:
        try:
            await asyncio.wait_for(coro, timeout)
        except asyncio.TimeoutError:
            log.warning("%s job stopped after %d minutes (timeout); it retries on schedule", name, timeout // 60)
            note_error(CURRENT.get("day"), f"{name} job timed out")
        except Exception as e:
            log.warning("%s job failed: %s", name, e)
            note_error(CURRENT.get("day"), f"{name} job failed")


# --------------------------------------------------------------------------- long-term closes (LT_PRICES=1)


async def call_long_term(body: dict) -> object:
    """POST to the long-term Edge Function (x-ingest-secret, like ingest) and parse the reply."""
    try:
        out = await asyncio.to_thread(_post, None, "long-term", body)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"{e.code} {e.read().decode(errors='replace')[:200]}") from None
    return json.loads(out)


def _bar_day(b) -> date:
    return b.date.date() if isinstance(b.date, datetime) else b.date


def lt_ready(ib: IB) -> bool:
    """Data can arrive (usable): only then is a long-term request worth a slot."""
    return ib is not None and usable(ib)


async def lt_fetch(ib: IB, ib_sym: str, duration: str) -> Got:
    """Daily regular-hours TRADES bars for one long-term symbol (reqHistoricalDataAsync only). Goes through the shared
    pacer at P2, so the day jobs' requests come first; deferred when no slot frees in LT_SHARED_WAIT. Transient (not
    posted, the day stays open) when TWS or its IBKR link is down. Errors are matched to this request's own contract
    object, not its symbol, so a day job's request for the same ticker never lends its error here."""
    if not lt_ready(ib):
        return Got(transient=True, message="not connected")
    if not await PACER.acquire(f"{ib_sym}|{duration}|1 day", ib_sym, P2, LT_SHARED_WAIT, stop=lambda: BLOCK["on"]):
        return Got(deferred=True)
    errors: list[tuple[int, str]] = []
    c = stock(ib_sym)

    def on_error(req_id: int, code: int, message: str, contract=None) -> None:
        # ib_async emits the Contract object stored for the reqId: the one passed in below.
        if contract is c:
            errors.append((code, message))

    ib.errorEvent += on_error
    try:
        async with HIST_SEM:
            raw = await ib.reqHistoricalDataAsync(
                c, endDateTime="", durationStr=duration, barSizeSetting="1 day",
                whatToShow="TRADES", useRTH=True, formatDate=1, timeout=HIST_TIMEOUT,
            )
            await asyncio.sleep(0.5)
    except (ConnectionError, OSError) as e:
        return Got(transient=True, message=str(e))
    finally:
        ib.errorEvent -= on_error
    if not raw and BLOCK["on"]:
        return Got(transient=True, message="market data held by another login")
    if not raw and not errors and not lt_ready(ib):
        # Empty after the link dropped mid-request (the request timed out): not a "no data" answer from IBKR.
        return Got(transient=True, message="link lost")
    bars = [(_bar_day(b), float(b.close)) for b in raw or []]
    code, message = errors[0] if errors else (None, "")
    return Got(bars, code, message)


LT_PAUSE = Pause(LT_PACER.clock)


async def run_lt(ib: IB, budget: int, deadline: datetime | None = None) -> dict:
    return await run_lt_prices(call_long_term, lambda s, dur: lt_fetch(ib, s, dur), budget=budget, pacer=LT_PACER,
                               pause=LT_PAUSE, now=now_et, deadline=deadline, ready=lambda: lt_ready(ib))


async def job_lt_prices(ib: IB, d: Day) -> None:
    """The evening long-term closes. Done for the day when it ran through (or the session was closed); a run without a
    plan or with a failed post is tried again RETRY later inside the window."""
    summary = await run_lt(ib, LT.budget, run_deadline(now_et()))
    if summary.get("ok"):
        d.done.add("lt_prices")
        record(d, "lt_prices", int(summary.get("posted", 0)))


def lt_prices_due(now: datetime, d: Day, busy: Callable[[str], bool]) -> bool:
    return LT.on and lt_due(now, "lt_prices" in d.done, "daily" in d.done, d.last_try.get("lt_prices"),
                            busy("lt_prices"))


# --------------------------------------------------------------------------- main loop


class Backoff:
    """Reconnecting while TWS is unreachable: the next attempt RECONNECT_FIRST_S after a failure, then twice as long
    after each further failure, up to RECONNECT_MAX_S. Only the first failure of a streak (or a new error) is logged."""

    def __init__(self, first_s: float = RECONNECT_FIRST_S, max_s: float = RECONNECT_MAX_S) -> None:
        self.first_s, self.max_s = first_s, max_s
        self.failures = 0
        self.next_at = float("-inf")
        self.delay_s = 0.0
        self.error = ""

    def due(self, now: float) -> bool:
        return now >= self.next_at

    def failed(self, now: float, error: str) -> bool:
        """Note a failed attempt. True when it is worth a log line: the first of a streak, or a different error."""
        self.failures += 1
        self.delay_s = min(self.max_s, self.first_s * 2 ** min(self.failures - 1, 20))
        self.next_at = now + self.delay_s
        worth = self.failures == 1 or error != self.error
        self.error = error
        return worth

    def succeeded(self) -> int:
        """Start over after a connect. Returns how many attempts had failed before it."""
        n, self.failures, self.next_at, self.error = self.failures, 0, float("-inf"), ""
        return n


def mask_account(acct: str) -> str:
    """An account id for the log: its first two characters and last two (U1234567 -> U1***67)."""
    a = acct.strip()
    return a[:2] + "***" + a[-2:] if len(a) > 4 else "***"


def allowed_accounts(env) -> frozenset[str]:
    """The live accounts the worker may sit on, from WORKER_ALLOWED_ACCOUNTS (a comma list of full ids, e.g. U1234567),
    upper-cased. Empty (the default) means paper only, as before."""
    return frozenset(a.strip().upper() for a in env.get("WORKER_ALLOWED_ACCOUNTS", "").split(",") if a.strip())


ALLOWED_ACCOUNTS = allowed_accounts(os.environ)  # live accounts the worker may read market data on (default: none)


def live_accounts(accounts: list[str]) -> list[str]:
    """The ids in `accounts` that are not paper. IBKR names paper accounts D… (DU for an individual, DF for an advisor
    master); live accounts start with another letter (U, F, I)."""
    accts = [a.strip() for a in accounts if a and a.strip()]
    return [a for a in accts if not a.upper().startswith("D")]


def not_paper(accounts: list[str], allowed: frozenset[str] = frozenset()) -> str:
    """Why the worker must not use the session TWS is logged in to, or "" when it may: every account is paper, or a
    live account listed in `allowed` (WORKER_ALLOWED_ACCOUNTS). The port alone does not tell: TWS uses one port setting
    for whichever login is open, and the live login answers on 7497 too if set so. The worker stays read-only either
    way (readonly=True, test_readonly.py); the list only lets it read market data on the live login."""
    if not [a for a in accounts if a and a.strip()]:
        return "TWS reported no account for this session, so it cannot be confirmed as paper"
    refused = [a for a in live_accounts(accounts) if a.upper() not in allowed]
    if refused:
        return ("TWS is logged in to a live account (%s), not paper and not in WORKER_ALLOWED_ACCOUNTS: the worker runs "
                "on paper only unless the account is listed" % ", ".join(mask_account(a) for a in refused))
    return ""


# What IB.connectAsync syncs at connect besides positions: nothing. ib_async 2.1.0 always asks for positions
# (held in its memory; the worker never reads, logs or pushes them); the flags stop the account updates,
# sub-account updates, executions and (already off with readonly) orders it would otherwise subscribe to.
NO_ACCOUNT_SYNC = StartupFetch(0)


async def ensure_connected(ib: IB, backoff: Backoff | None = None) -> bool:
    """Connected to TWS / IB Gateway (read-only), connecting when needed. With `backoff` (the main loop), attempts are
    spaced out while it stays unreachable."""
    if ib.isConnected():
        return True
    loop = asyncio.get_running_loop()
    if backoff is not None and not backoff.due(loop.time()):
        return False
    try:
        await ib.connectAsync(IB_HOST, IB_PORT, clientId=CLIENT_ID, timeout=20, readonly=True,
                              fetchFields=NO_ACCOUNT_SYNC)
    except Exception as e:
        err = str(e) or type(e).__name__
        if backoff is None:
            log.warning("connect failed: %s", err)
        elif backoff.failed(loop.time(), err):
            log.warning("connect failed: %s; trying again in %d s, then every %d s until it connects", err,
                        backoff.delay_s, backoff.max_s)
        return False
    accounts = ib.client.getAccounts()
    refused = not_paper(accounts, ALLOWED_ACCOUNTS)
    if refused:
        ib.disconnect()
        LIVE["why"] = refused
        if backoff is None or backoff.failed(loop.time(), refused):
            log.error("%s; disconnected. Log TWS in with the paper username (paper account ids start with D), or list "
                      "the live account in WORKER_ALLOWED_ACCOUNTS.", refused)
        return False
    LINK["ok"] = True
    LIVE["why"] = ""
    unblock("new connection")
    failures = backoff.succeeded() if backoff is not None else 0
    live = live_accounts(accounts)
    log.info("connected to IB Gateway at %s:%s%s%s", IB_HOST, IB_PORT,
             f" (live account {', '.join(mask_account(a) for a in live)}, allowed by WORKER_ALLOWED_ACCOUNTS; "
             f"read-only)" if live else "",
             f" after {failures} failed attempts" if failures else "")
    return True


# IBKR messages that ib_async logs as ERROR but that report nothing wrong:
#  - 162 "API scanner subscription cancelled": TWS confirming the cancel that follows every scanner request;
#  - 322 "Maximum number of account summary requests exceeded": TWS re-subscribing account summaries after a
#    reconnect (1102); the worker never requests one. They filled ~800 lines a day of worker.log.
BENIGN_IB_ERRORS = (
    (162, "scanner subscription cancelled"),
    (322, "account summary requests exceeded"),
)
CONNECT_NOISE = ("Connecting to ", "Disconnecting", "API connection failed", "Make sure API port")
_IB_ERROR = re.compile(r"^Error (\d+), reqId")


class BenignIbErrors(logging.Filter):
    """Drops the BENIGN_IB_ERRORS lines; every other message passes. on_ib_error still receives these codes."""

    def filter(self, record: logging.LogRecord) -> bool:
        msg = record.getMessage()
        if record.name == "ib_async.client" and msg.startswith(CONNECT_NOISE):
            return False  # every reconnect attempt writes these; ensure_connected logs the first of a streak
        m = _IB_ERROR.match(msg)
        if not m:
            return True
        code = int(m.group(1))
        if BLOCK["on"] and is_block_error(code, msg):
            return False  # the first one is logged; the probes repeat it
        return not any(code == c and text in msg for c, text in BENIGN_IB_ERRORS)


def quiet_ib_async() -> None:
    """ib_async logs every position, portfolio row, order and execution at INFO, with the full account id
    (wrapper.position / updatePortfolio / execDetails). Keep its loggers at WARNING so none of it reaches worker.log."""
    logging.getLogger("ib_async").setLevel(logging.WARNING)


quiet_ib_async()


def setup_logging(to_file: bool = False) -> None:
    quiet_ib_async()
    handlers: list[logging.Handler] = [logging.StreamHandler()]
    if to_file:
        # Also log to worker.log (rotating, gitignored) so a missed run can be traced after the fact.
        from logging.handlers import RotatingFileHandler
        handlers.append(RotatingFileHandler(os.path.join(HERE, "worker.log"), maxBytes=2_000_000, backupCount=2))
    for h in handlers:
        h.addFilter(BenignIbErrors())
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", handlers=handlers)


async def main() -> None:
    setup_logging(to_file=True)
    require_config()
    log.info("worker starting: DAY_PLAN=%d ORB=%d HIST_CAP_10M=%d ALERTS=%d", CFG.day_plan, CFG.orb,
             CFG.hist_cap_10m, CFG.alerts)
    if LT.on:
        log.info("long-term closes on: LT_PRICE_BUDGET=%d LT_PACE_PER_10MIN=%d", LT.budget, LT.pace_10m)
    BACKUP["src"] = make_source(CFG.backup_source)
    if BACKUP["src"] is not None:
        log.info("backup source on: %s (SPY and the plan symbols while IBKR gives no data)", BACKUP["src"].name)
    cal = NyseCalendar.load()
    ib = IB()
    ib.errorEvent += on_ib_error
    jobs = Jobs()
    backoff = Backoff()
    d: Day | None = None
    saved_done: set[str] = set()
    last_beat = datetime.min
    last_state: tuple | None = None
    last_probe = datetime.min

    while True:
        now = now_et()
        if d is None or d.day != now.date():
            d = new_day(now.date(), cal, now)
            restore_done(d, now=now)
            saved_done = set(d.done)
            CURRENT["day"] = d
        if d.done != saved_done and save_done(d.day, d.done, orb_rows=d.orb_rows):  # jobs finish in tasks: persist once a loop
            saved_done = set(d.done)
        connected = await ensure_connected(ib, backoff)

        ok = connected and usable(ib)
        tws = ib.isConnected()
        state = beat_state(ok, tws, current_conn(tws))
        # a change is reported at once, so the screen and the Telegram alert do not wait for the next 15 minutes
        if now - last_beat >= timedelta(minutes=15) or state != last_state:
            await push([heartbeat_row(ok, d, now, tws)])
            last_beat, last_state = now, state
        note_outage(d, now, ok)

        if connected and BLOCK["on"]:
            if not jobs.busy("probe") and now - last_probe >= probe_every(now, d):
                last_probe = now
                note_probe(now, d)
                jobs.start("probe", job_probe(ib), HIST_TIMEOUT * 2)
        elif connected:
            give_up(d, now)
            for name in due_jobs(now, d, CFG, jobs.busy):
                d.last_try[name] = now
                if name == "cycle" and d.times is not None:
                    d.last_slot = slot_at(now, d.times)
                jobs.start(name, run_job(name, ib, d, now), JOB_TIMEOUTS.get(name, JOB_TIMEOUT))
            if lt_prices_due(now, d, jobs.busy):
                d.last_try["lt_prices"] = now
                jobs.start("lt_prices", job_lt_prices(ib, d), run_timeout(now))
        if backup_due(now, d, BACKUP["src"], usable_now=ok, busy=jobs.busy):
            d.backup_slot = slot_at(now, d.times)
            jobs.start("backup", job_backup(BACKUP["src"], d, now), JOB_TIMEOUT)

        await asyncio.sleep(TICK_S)


async def run_job(name: str, ib: IB, d: Day, now: datetime) -> None:
    await JOB_FUNCS[name](ib, d, now)
    if name in ("cycle", "final") or (name == "gap" and "gap" in d.done):  # heartbeat v2 after each cycle (spec §2)
        await push([heartbeat_row(usable(ib), d, now_et(), ib.isConnected())])


async def daily_once() -> None:
    """`python worker.py --daily-scan`: run the after-close scan now (uses the last completed session) and exit."""
    setup_logging()
    require_config()
    ib = IB()
    ib.errorEvent += on_ib_error
    if not await ensure_connected(ib):
        sys.exit("Could not connect to IB Gateway / TWS")
    try:
        today = now_et().date()
        scan = await new_daily_scan(ib, today, load_keep(today))
        missing = await fetch_daily_scan(ib, scan)
        if missing:
            log_missing("daily scan", missing, len(scan.order), "pushing the rest")
        rows = daily_scan_rows(today, scan)
        ok = bool(rows) and await push(rows, chunk=10)
        print(f"daily scan: {len(rows)} symbols pushed" if ok else "daily scan: nothing pushed (see the log)")
        if ok:
            await after_scan_message(send="--no-alert" not in sys.argv)
    finally:
        ib.disconnect()


async def alert_test() -> None:
    """`python worker.py --alert-test`: send a Telegram test message through scan-alert and exit."""
    setup_logging()
    require_config()
    print("alert test: sent" if await alert("test") else "alert test: failed (see the log line above)")


async def day_plan_test() -> None:
    """`python worker.py --day-plan-test`: ask the day-plan function for its test message (DAY_PLAN=1 only)."""
    setup_logging()
    require_config()
    if not CFG.day_plan:
        print("day-plan test: DAY_PLAN=0, so the worker does not call the day-plan function (set DAY_PLAN=1 once it is deployed)")
        return
    print("day-plan test: sent" if await day_plan("test", send=True) else "day-plan test: failed (see the log line above)")


async def lt_once() -> None:
    """`python worker.py --lt-prices [--all]`: the long-term closes once, now (any time of day; today's bar is posted
    only once it is final). `--all` asks for budget 2000. Runs with LT_PRICES unset too."""
    setup_logging()
    require_config()
    ib = IB()
    ib.errorEvent += on_ib_error
    if not await ensure_connected(ib):
        sys.exit("Could not connect to IB Gateway / TWS")
    try:
        summary = await run_lt(ib, 2000 if "--all" in sys.argv else LT.budget)
        print("lt prices: " + json.dumps(summary))
    finally:
        ib.disconnect()


if __name__ == "__main__":
    if "--lt-prices" in sys.argv:
        asyncio.run(lt_once())
    elif "--alert-test" in sys.argv:
        asyncio.run(alert_test())
    elif "--day-plan-test" in sys.argv:
        asyncio.run(day_plan_test())
    else:
        asyncio.run(daily_once() if "--daily-scan" in sys.argv else main())
