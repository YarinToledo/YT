"""TradePilot IBKR worker: runs next to TWS / IB Gateway (paper account, read-only API) and pushes market data to the
Supabase `ingest` Edge Function. It never places, changes or cancels orders.

The schedule follows the NYSE calendar (nyse.py, nyse_calendar.json): no jobs on weekends and holidays, and on half days
(13:00 close) the jobs tied to the close move with it. Times below are New York time on a full day.

Always:
  - every 15 minutes, any day: a heartbeat (v2: phase, data lag, stale flag, request budget, focus, recent errors).
  - 09:50–16:05, every 10 minutes: a "hot stocks" snapshot from IBKR's scanners (plus today's ORB signals if ORB=1).
  - from 10:01 (retrying every 5 minutes until 11:30), once the 09:55 bar is complete (IBKR data without a real-time
    API subscription is about 15 minutes late, so ≈10:16): the first 30 minutes (six 5-minute bars) of the last
    after-close scan's symbols ("opening_bars"), then the `scan-alert` "open" Telegram message.
  - 16:30 (moved from 16:15 for the delay): the after-close scan. The TWS scanners from $1, the lesson-3 gainers and
    losers (price > $10, volume > 500K, |change| ≥ 7%), QQQ/SPY/IWM, DAILY_EXTRA, recent big movers and the day plan's
    `keep` symbols, each with a year of daily bars ("daily_scan"), then the "close" Telegram message.
    `python worker.py --daily-scan` runs that step once and exits.
ORB=1 (default 0): the Opening Range Breakout at 09:36 (orb.py). It is not a course strategy.
DAY_PLAN=1 (default 0, until the `day-plan` function and its migration are deployed):
  - 09:35:20 gap job: gap scanners, then every 60 s until the 09:30 bar is complete (≈09:50 with delayed data; gives up
    at 10:30), 5-minute bars of the gap candidates, the plan symbols and SPY → "session_bars" → `day-plan live`.
  - every 5 minutes (boundary + 20 s) to 16:15: 5-minute bars of the symbols in focus (plan symbols, SPY, gap
    candidates, day-plan's watch hints, discovered movers) → "session_bars" → `day-plan live`, then a heartbeat.
  - every 10 minutes 09:45–15:30: discovery with the gainers/losers scan; movers of ±8% join the focus (Spring).
  - 16:20:20 final sweep → `day-plan eod`; after the 16:30 scan `day-plan preopen` replaces the "close" message
    (which stays the fallback) and its reply (next-session symbols, `keep`) is saved to .next_symbols.json.
Every historical request goes through the pacer (pacer.py: HIST_CAP_10M requests per 10 minutes).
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
from typing import Awaitable, Callable, Mapping
from zoneinfo import ZoneInfo

import certifi
from ib_async import IB, ScannerSubscription, Stock, TagValue

from nyse import JobTimes, NyseCalendar, Session, cycle_slot, job_times, phase_at
from orb import OrbFilters, evaluate_orb, top_signals, track
from pacer import P0, P1, P2, P3, Pacer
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
                    hist_cap_10m=_int(env, "HIST_CAP_10M", 54), alerts=env.get("ALERTS", "1").strip() != "0")


CFG = settings_from_env(os.environ)

IB_HOST = os.environ.get("IB_HOST", "ib-gateway")
IB_PORT = int(os.environ.get("IB_PORT", "4004"))  # 4004 = paper via the gnzsnz/ib-gateway image, 4003 = live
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
LONG_JOB_TIMEOUT = 40 * 60  # the after-close scan and the opening bars: ~90 symbols take two pacer windows (A)
BATCH_WAIT = 15 * 60  # those batch jobs let each request wait this long for a pacer slot
TICK_S = 5
DAILY_CANDIDATES = int(os.environ.get("DAILY_CANDIDATES", "40"))
# Always included in the daily scan: the index ETFs (Bollinger lesson) plus any symbols you list.
DAILY_EXTRA = [s.strip().upper() for s in os.environ.get("DAILY_EXTRA", "").split(",") if s.strip()]
DAILY_ALWAYS = ["QQQ", "SPY", "IWM"]
MOVERS_FILE = os.path.join(HERE, ".daily_movers.json")
# Symbols of the last after-close scan: their first 30 minutes are fetched the next session.
DAILY_SYMBOLS_FILE = os.path.join(HERE, ".daily_symbols.json")
# 70 daily bars per symbol of the last after-close scan, for the session_bars rows (DAY_PLAN=1).
CONTEXT_FILE = os.path.join(HERE, ".daily_context.json")
# The day-plan preopen reply: next-session symbols to watch and the symbols to keep in the scan.
NEXT_FILE = os.path.join(HERE, ".next_symbols.json")
MOVER_DAYS = 5

# Day plan (DAY_PLAN=1)
GL_ROWS = 15          # rows per gainers/losers scanner (A)
GAP_MIN_PRICE = 5     # A (spec §1)
GAP_PER_SIDE = 8      # at most 8 gap-up and 8 gap-down candidates
PLAN_CAP = 14         # plan symbols polled every 10 minutes, SPY included (spec §1 budget table)
CYCLE_MAX = 24        # symbols fetched per 5-minute cycle at most (A)
DISCOVERY_MAX = 3     # new names checked per discovery run
PIN_TTL = timedelta(hours=24)       # plan symbols and SPY: the whole day
ENGINE_TTL = timedelta(minutes=30)  # day-plan watch hints and gap candidates lapse unless renewed (A)
MOVER_TTL = timedelta(minutes=60)   # discovered movers lapse unless the scanner or day-plan renews them (A)
RECHECK = timedelta(minutes=60)     # a discovered name that failed the filter is checked again after this (A)
DAY_PLAN_KINDS = frozenset({"session_bars", "day_plan"})
SYMBOL = re.compile(r"^[A-Z][A-Z0-9.\-]{0,11}$")

PACER = Pacer(CFG.hist_cap_10m)
HIST_SEM = asyncio.Semaphore(HIST_CONCURRENCY)
LINK = {"ok": True}  # False after TWS reports it lost its connection to IBKR (1100), until 1101/1102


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
        body["symbols"] = symbols[:40]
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


def specs(codes: list[str], rows: int, min_price: float = 5) -> list[ScanSpec]:
    return [ScanSpec(c, c, min_price, 200_000, rows) for c in codes]


# lesson3 §4.10: the gainers and losers scanners (price > $10, volume > 500K). The |change| ≥ 7% part is checked on the
# bars afterwards (session.passes_gainers_losers): scanner rows carry no values (probe), and the change-filter tags are
# not verified against TWS.
GL_SCANS = [ScanSpec("TOP_PERC_GAIN", "TOP_PERC_GAIN_10", GL_MIN_PRICE, GL_MIN_VOLUME, GL_ROWS),
            ScanSpec("TOP_PERC_LOSE", "TOP_PERC_LOSE", GL_MIN_PRICE, GL_MIN_VOLUME, GL_ROWS)]
# Gap job (spec §1): the open-gap scanners are not verified against TWS; the %-change ones are.
GAP_UP_SCANS = specs(["HIGH_OPEN_GAP", "TOP_PERC_GAIN"], 25, GAP_MIN_PRICE)
GAP_DOWN_SCANS = specs(["LOW_OPEN_GAP", "TOP_PERC_LOSE"], 25, GAP_MIN_PRICE)


async def scan(ib: IB, spec: ScanSpec) -> list[Stock]:
    sub = ScannerSubscription(instrument="STK", locationCode="STK.US.MAJOR", scanCode=spec.code, numberOfRows=spec.rows)
    # "10", not "10.0": the same form as the tags verified against TWS (probe: priceAbove "1", volumeAbove "200000")
    tags = [TagValue("priceAbove", f"{spec.min_price:g}"), TagValue("volumeAbove", str(int(spec.min_volume)))]
    # ib.reqScannerDataAsync has no timeout: a scan sent while TWS lost its link to IBKR never finished and froze
    # the whole loop (1 Dec 2026). Same request, with a timeout; the subscription is cancelled either way.
    data = ib.reqScannerSubscription(sub, [], tags)
    future = ib.wrapper.startReq(data.reqId, container=data)
    try:
        data = await asyncio.wait_for(future, SCAN_TIMEOUT)
    except asyncio.TimeoutError:
        ib.wrapper._endReq(data.reqId)  # drop the pending entry; a late answer is then ignored
        raise TimeoutError(f"no answer in {SCAN_TIMEOUT}s")
    finally:
        ib.cancelScannerSubscription(data)
    out = []
    for d in data:
        c = d.contractDetails.contract
        if c.symbol and c.symbol.isalpha() and len(c.symbol) <= 5:
            out.append(Stock(c.symbol, "SMART", "USD", primaryExchange=c.primaryExchange or ""))
    return out


async def scan_many(ib: IB, scans: list[ScanSpec], limit: int) -> list[tuple[Stock, list[str]]]:
    seen: dict[str, tuple[Stock, list[str]]] = {}
    for spec in scans:
        try:
            for s in await scan(ib, spec):
                srcs = seen.setdefault(s.symbol, (s, []))[1]
                if spec.label not in srcs:
                    srcs.append(spec.label)
        except Exception as e:
            log.warning("scanner %s failed: %s", spec.label, e)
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
               max_wait: float | None = None) -> Fetched | None:
    """One regular-hours TRADES request through the pacer. None when the pacer deferred it (window full)."""
    key = f"{contract.symbol}|{duration}|{bar_size}"
    # Wait for the pacer before taking a concurrency slot, so a long wait never blocks other jobs' requests.
    if not await PACER.acquire(key, contract.symbol, prio, max_wait):
        return None
    async with HIST_SEM:
        fetched_at = wall_et()
        raw = await ib.reqHistoricalDataAsync(
            contract, endDateTime="", durationStr=duration, barSizeSetting=bar_size,
            whatToShow="TRADES", useRTH=True, formatDate=1 if bar_size == "1 day" else 2, timeout=HIST_TIMEOUT,
        )
        await asyncio.sleep(0.5)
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
    return list(out.items())[:PLAN_CAP]


# --------------------------------------------------------------------------- one day's state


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
    rejected: dict[str, datetime] = field(default_factory=dict)  # discovered names that failed the filter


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


def on_ib_error(req_id: int, code: int, message: str, contract=None) -> None:
    """IBKR error events: pacing errors halve the request cap; 1100/1101/1102 track TWS's own link to IBKR."""
    d = CURRENT.get("day")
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


def heartbeat_row(connected: bool, d: Day, now: datetime) -> dict:
    s, jt = d.session, d.times
    polling_until = None if jt is None else (jt.final_at if CFG.day_plan else jt.hot[1])
    stale = bool(connected and polling_until is not None and now <= polling_until
                 and d.clock.stale(now, s.open_at, s.close_at))
    payload = {
        "v": 2, "connected": connected, "at": wall_et().isoformat(), "phase": phase_at(now, s),
        "lag_s": d.clock.lag_s, "delayed": is_delayed(d.clock.lag_s),
        "as_of": d.clock.as_of.strftime("%H:%M") if d.clock.as_of else None, "stale": stale,
        # copies: the row is serialized in another thread while jobs keep running
        "focus": d.focus.active(now), "budget": PACER.budget(), "jobs": dict(d.jobs), "errors": list(d.errors),
        "day_plan": CFG.day_plan, "orb": CFG.orb,
        "calendar": {"covered": s.covered, "open": s.open, "early": s.early, "name": s.name},
    }
    return {"kind": "heartbeat", "trading_day": d.day.isoformat(), "symbol": None, "payload": payload}


def record(d: Day, job: str, n: int) -> None:
    d.jobs[job] = {"at": wall_et().isoformat(timespec="seconds"), "n": n}


# --------------------------------------------------------------------------- jobs (with or without the day plan)


async def run_orb(ib: IB, today: date) -> list[dict]:
    """Evaluate ORB on stocks in play once the first 5-minute bar has closed."""
    candidates = await scan_many(ib, specs(["TOP_OPEN_PERC_GAIN", "HOT_BY_VOLUME", "TOP_PERC_GAIN", "MOST_ACTIVE"], 50),
                                 ORB_CANDIDATES)
    log.info("ORB: %d candidates", len(candidates))

    async def one(c: Stock, sources: list[str]):
        try:
            bars = await bars_5m(ib, c, "15 D", P1, BATCH_WAIT)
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
    log.info("ORB: %d evaluated, %d signals", len(results), len(rows))
    return rows


async def run_hot(ib: IB, d: Day) -> list[dict]:
    """Snapshot of IBKR's hot stocks plus intraday status of today's ORB signals."""
    today = d.day
    prio = P2 if CFG.day_plan else P1  # with the day plan the cycle comes first; a full window skips names here
    out: list[dict] = []

    hot = await scan_many(ib, specs(["TOP_PERC_GAIN", "HOT_BY_VOLUME"], 25), HOT_ROWS)

    async def snap(c: Stock, sources: list[str]):
        try:
            got = await hist(ib, c, "2 D", "5 mins", prio)
            if got is None:
                return None
            bars, at = got
            today_bars = todays(bars, today)
            prev = [b for b in bars if b.time.date() < today]
            if not today_bars:
                return None
            d.clock.observe(split_forming(today_bars, at.replace(tzinfo=None))[0], at.replace(tzinfo=None))
            last = today_bars[-1].close
            prev_close = prev[-1].close if prev else None
            return {
                "symbol": c.symbol, "sources": sources, "last": round(last, 4),
                "change_pct": None if not prev_close else round((last / prev_close - 1) * 100, 2),
                "high": round(max(b.high for b in today_bars), 4), "low": round(min(b.low for b in today_bars), 4),
                "volume": int(sum(b.volume for b in today_bars)),
            }
        except Exception as e:
            log.warning("hot %s: %s", c.symbol, e)
            return None

    items = [x for x in await asyncio.gather(*(snap(c, s) for c, s in hot)) if x]
    items.sort(key=lambda x: x["change_pct"] or 0, reverse=True)
    log.info("hot snapshot: %d scanner candidates, %d with intraday data", len(hot), len(items))
    out.append({"kind": "hot_snapshot", "trading_day": today.isoformat(), "symbol": None,
                "payload": {"items": items, "at": wall_et().isoformat()}})

    # Track today's ORB signals: waiting / triggered / stopped, and R so far.
    async def follow(row: dict):
        p = row["payload"]
        try:
            bars = await bars_5m(ib, stock(row["symbol"]), "1 D", prio)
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
    """SPY's 5-minute bars today: one request tells how far the (delayed) data clock is, for every symbol."""
    got = await hist(ib, stock("SPY"), "1 D", "5 mins", prio)
    if got is not None:
        naive = got[1].replace(tzinfo=None)
        d.clock.observe(split_forming(todays(got[0], d.day), naive)[0], naive)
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
    ~09:45 exist. Check SPY (one request, or the bars the cycle holds) until its 09:55 bar is complete."""
    if data_past(d.held.get("SPY"), d.day, time(10, 0)):
        return True
    return data_past(await spy_probe(ib, d, P1), d.day, time(10, 0))


async def run_opening(ib: IB, d: Day) -> list[dict]:
    """After 10:00 ET: today's first six 5-minute bars (the first 30 minutes) for the last after-close scan's
    symbols. The app and the alert build the first 5- and 30-minute candles from them."""
    today = d.day
    symbols = load_daily_symbols(today)
    if not symbols:
        log.info("opening bars: no after-close scan from an earlier session")
        return []
    if not await opening_ready(ib, d):
        log.info("opening bars: the 09:55 bar is not complete yet (delayed data); retrying in 5 minutes")
        return []
    prio = P2 if CFG.day_plan else P1

    async def one(sym: str):
        try:
            held = d.held.get(sym)
            bars = held[0] if data_past(held, today, time(10, 0)) else await bars_5m(ib, stock(sym), "1 D", prio, BATCH_WAIT)
            bars = [b for b in bars if b.time.date() == today and time(9, 30) <= b.time.time() < time(10, 0)]
            if not bars:
                return None
            return {"kind": "opening_bars", "trading_day": today.isoformat(), "symbol": sym,
                    "payload": {"bars": [[b.time.strftime("%H:%M"), b.open, b.high, b.low, b.close, int(b.volume)] for b in bars],
                                "at": wall_et().isoformat()}}
        except Exception as e:
            log.warning("opening %s: %s", sym, e)
            return None

    rows = [x for x in await asyncio.gather(*(one(s) for s in symbols)) if x]
    log.info("opening bars: %d of %d symbols", len(rows), len(symbols))
    return rows


async def run_daily_scan(ib: IB, today: date, keep: list[str] | None = None) -> list[dict]:
    """After the close: TWS scanners (stocks from $1), the lesson-3 gainers and losers, the index ETFs, your extra
    symbols, recent big movers and the day plan's `keep` symbols, each with a year of daily bars. One row per symbol;
    the app's strategy scanner evaluates them."""
    found = await scan_many(ib, specs(["TOP_PERC_GAIN", "HOT_BY_VOLUME", "MOST_ACTIVE", "TOP_OPEN_PERC_GAIN"], 50, 1),
                            DAILY_CANDIDATES)
    movers = await scan_many(ib, GL_SCANS, 2 * GL_ROWS)
    pool: dict[str, tuple[Stock, list[str]]] = {}
    tagged = [(c, s) for c, src in found + movers for s in src]
    tagged += [(stock(s), "INDEX") for s in DAILY_ALWAYS] + [(stock(s), "WATCH") for s in DAILY_EXTRA]
    tagged += [(stock(s), "RECENT_MOVER") for s in load_movers(today)] + [(stock(s), "KEEP") for s in keep or []]
    for c, tag in tagged:
        srcs = pool.setdefault(c.symbol, (c, []))[1]
        if tag not in srcs:
            srcs.append(tag)
    log.info("daily scan: %d symbols (%d from TWS scanners, %d from the gainers/losers scan)", len(pool), len(found),
             len(movers))

    async def one(c: Stock, sources: list[str]):
        try:
            bars = await bars_daily(ib, c, P1, BATCH_WAIT)
            return (c.symbol, sources, bars) if bars and len(bars) >= 25 else None
        except Exception as e:
            log.warning("daily %s: %s", c.symbol, e)
            return None

    results = [x for x in await asyncio.gather(*(one(c, s) for c, s in pool.values())) if x]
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
             "payload": {"sources": src, "bars": bars, "at": at}} for sym, src, bars in results]
    log.info("daily scan: %d symbols with daily bars", len(rows))
    return rows


async def after_scan_message(send: bool = True) -> None:
    """DAY_PLAN=1: day-plan preopen (evening plan, next-session symbols), with the scan-alert close message as the
    fallback. Otherwise the scan-alert close message, as before."""
    if CFG.day_plan:
        reply = await day_plan("preopen", send=send and CFG.alerts)
        if reply is not None and save_next_symbols(reply):
            return
        log.warning("day-plan preopen failed%s", ": sending the scan-alert close message instead" if send else "")
    if send:
        await alert("close")


# --------------------------------------------------------------------------- day plan jobs (DAY_PLAN=1)


def clock_start(got: dict[str, Fetched], day: date) -> datetime | None:
    """The newest bar start any symbol showed in this batch: the forming bar at the data clock."""
    starts = [t[-1].time for t in (todays(b, day) for b, _ in got.values()) if t]
    return max(starts) if starts else None


def rows_from(d: Day, got: dict[str, Fetched]) -> list[dict]:
    """session_bars rows for the fetched symbols; also updates the held bars, the focus fetch times and the clock."""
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
                                  sources=d.sources.get(sym, ()), clock_start=start, lag_hint=d.clock.lag_s)
        rows.append({"kind": "session_bars", "trading_day": d.day.isoformat(), "symbol": sym, "payload": payload})
    return rows


async def fetch_many(ib: IB, wanted: list[tuple[str, int]], duration: str = "1 D") -> dict[str, Fetched]:
    async def one(sym: str, prio: int):
        try:
            return sym, await hist(ib, stock(sym), duration, "5 mins", prio)
        except Exception as e:
            log.warning("session bars %s: %s", sym, e)
            return sym, None

    return {s: g for s, g in await asyncio.gather(*(one(s, p) for s, p in wanted)) if g is not None}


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


async def gap_candidates(ib: IB) -> list[tuple[Stock, list[str]]]:
    up = await scan_many(ib, GAP_UP_SCANS, GAP_PER_SIDE)
    down = await scan_many(ib, GAP_DOWN_SCANS, GAP_PER_SIDE)
    seen: dict[str, tuple[Stock, list[str]]] = {}
    for c, src in up + down:
        seen.setdefault(c.symbol, (c, src))
    return list(seen.values())


async def job_gap(ib: IB, d: Day, now: datetime) -> None:
    """From 09:35:20 ET: gap candidates, then every 60 s until SPY's 09:30 bar is complete (≈09:50 with delayed data),
    then the first bars of the candidates (3 days, for the previous openings), the plan symbols and SPY."""
    if d.gap is None:
        found = await gap_candidates(ib)
        d.gap = [c.symbol for c, _ in found]
        for c, src in found:
            d.sources[c.symbol] = list(dict.fromkeys(d.sources.get(c.symbol, []) + src))
        log.info("gap job: %d candidates (%s)", len(d.gap), ", ".join(d.gap) or "none")
    spy = await spy_probe(ib, d, P0)
    if spy is None:
        log.info("gap job: no request slot for SPY; checking again in 60 s")
        return
    if not data_past(spy, d.day, time(9, 35)):
        log.info("gap job: the 09:30 bar is not complete yet (IBKR data is about 15 minutes late); checking again in 60 s")
        return
    names = d.gap
    rest = [s for s in d.plan if s != "SPY" and s not in names]
    got = await fetch_many(ib, [(s, P0) for s in names], "3 D")
    for sym, (b, _) in got.items():
        prev, first5 = previous_sessions(b, d.day)
        d.prev_first5[sym] = first5
        if prev is not None and sym not in d.prev_close:
            d.prev_close[sym] = (prev, "m5")
    got.update(await fetch_many(ib, [(s, P0) for s in rest]))
    got["SPY"] = spy
    rows = rows_from(d, got)
    await push(rows, chunk=10)
    for s in names:
        if s not in d.plan:
            d.focus.set(s, 10, now, ENGINE_TTL, "gap")
    await live_call(d, "live", sorted(got), now)
    d.done.add("gap")
    if d.times is not None:  # these bars are fresh: the cycle starts at the next 5-minute boundary
        d.last_slot = cycle_slot(now_et(), d.times)
    record(d, "gap", len(names))
    log.info("gap job: %d rows (%d gap candidates)", len(rows), len(names))


async def job_cycle(ib: IB, d: Day, now: datetime, final: bool = False) -> None:
    """Every 5 minutes: the focus symbols that are due (all of them in the final sweep) → session_bars → day-plan."""
    d.focus.expire(now)
    if "SPY" not in d.focus.hints:
        d.focus.set("SPY", 10, now, PIN_TTL, "plan")
    syms = list(d.focus.active(now)) if final else d.focus.due(now)
    wanted = sorted(((s, P0 if final else priority(d, s)) for s in syms), key=lambda x: (x[1], x[0] != "SPY"))
    if not final:
        wanted = wanted[:CYCLE_MAX]
    got = await fetch_many(ib, wanted)
    rows = rows_from(d, got)
    await push(rows, chunk=10)
    await live_call(d, "eod" if final else "live", sorted(set(got) | set(d.focus.active(now)))[:40], now)
    record(d, "final" if final else "cycle", len(rows))
    if final:
        d.done.add("final")
    log.info("%s: %d of %d symbols fetched, data as of %s", "final sweep" if final else "cycle", len(rows), len(wanted),
             d.clock.as_of.strftime("%H:%M") if d.clock.as_of else "-")


async def job_discovery(ib: IB, d: Day, now: datetime) -> None:
    """Every 10 minutes: the gainers/losers scan (lesson3 §4.10). New names get one row; movers of ±8% from the
    previous close (Spring, Reversal) join the focus for an hour, renewed while the scanner still lists them."""
    found = await scan_many(ib, GL_SCANS, 2 * GL_ROWS)
    for c, _ in found:
        if d.focus.source(c.symbol) == "mover":
            d.focus.extend(c.symbol, now, MOVER_TTL)
    new = [(c, src) for c, src in found if c.symbol not in d.focus.hints
           and now - d.rejected.get(c.symbol, datetime.min) >= RECHECK][:DISCOVERY_MAX]
    rows, added = [], 0
    for c, src in new:
        sym = c.symbol
        if sym not in d.daily:
            daily = await bars_daily(ib, c, P3, duration="4 M")
            if daily is None:
                continue  # window full: try again next run
            d.daily[sym], prev = daily_context(daily, d.day, d.prev_session)
            if prev is not None:
                d.prev_close[sym] = (prev, "daily")
        got = await hist(ib, c, "1 D", "5 mins", P3)
        if got is None:
            continue
        st = day_stats(todays(got[0], d.day))
        prev = d.prev_close.get(sym, (None, ""))[0]
        side = max((GL_SIDES.get(s, 0) for s in src), key=abs, default=0)
        if st is None or not passes_gainers_losers(prev, st[0], None, side):
            d.rejected[sym] = now
            continue
        d.sources[sym] = list(dict.fromkeys(d.sources.get(sym, []) + src))
        rows += rows_from(d, {sym: got})
        if is_mover(prev, st[1], st[2]):
            d.focus.set(sym, 10, now, MOVER_TTL, "mover")
            added += 1
    await push(rows, chunk=10)
    record(d, "discovery", added)
    log.info("discovery: %d listed, %d checked, %d movers added", len(found), len(new), added)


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
    await push(rows)
    record(d, "hot", len(rows[0]["payload"]["items"]) if rows else 0)


async def job_opening(ib: IB, d: Day, now: datetime) -> None:
    if not load_daily_symbols(d.day):
        log.info("opening bars: no after-close scan from an earlier session; nothing to fetch today")
        d.done.add("opening")
        return
    rows = await run_opening(ib, d)
    if not rows:
        return  # run_opening logged why; the loop retries in 5 minutes until 11:30
    if await push(rows, chunk=20):
        d.done.add("opening")
        record(d, "opening", len(rows))
        await alert("open")
    else:
        log.warning("opening bars: push failed; retrying in 5 minutes until 11:30")


async def job_daily(ib: IB, d: Day, now: datetime) -> None:
    rows = await run_daily_scan(ib, d.day, load_keep(d.day))
    if rows and await push(rows, chunk=10):
        d.done.add("daily")
        record(d, "daily", len(rows))
        await after_scan_message()
    else:
        log.warning("daily scan: nothing pushed; retrying in 10 minutes")


async def job_final(ib: IB, d: Day, now: datetime) -> None:
    await job_cycle(ib, d, now, final=True)


JOB_FUNCS: dict[str, Callable[[IB, Day, datetime], Awaitable[None]]] = {
    "orb": job_orb, "hot": job_hot, "opening": job_opening, "daily": job_daily,
    "gap": job_gap, "cycle": job_cycle, "discovery": job_discovery, "final": job_final,
}
JOB_TIMEOUTS = {"opening": LONG_JOB_TIMEOUT, "daily": LONG_JOB_TIMEOUT}


def due_jobs(now: datetime, d: Day, cfg: Settings, busy: Callable[[str], bool] = lambda name: False) -> list[str]:
    """The jobs to start now. None on days without a session; the day-plan jobs only with DAY_PLAN=1."""
    jt = d.times
    if jt is None:
        return []

    def since(name: str, gap: timedelta) -> bool:
        return now - d.last_try.get(name, datetime.min) >= gap

    def inside(w: tuple[datetime, datetime]) -> bool:
        return w[0] <= now < w[1]

    out = []
    if cfg.orb and "orb" not in d.done and inside(jt.orb) and since("orb", timedelta(minutes=3)):
        out.append("orb")
    if jt.hot[0] <= now <= jt.hot[1] and since("hot", timedelta(minutes=10)):
        out.append("hot")
    if "opening" not in d.done and inside(jt.opening) and since("opening", timedelta(minutes=5)):
        out.append("opening")
    if "daily" not in d.done and inside(jt.scan) and since("daily", timedelta(minutes=10)):
        out.append("daily")
    if cfg.day_plan:
        gap_pending = "gap" not in d.done and now < jt.gap[1]
        if gap_pending and now >= jt.gap[0] and since("gap", timedelta(seconds=60)):
            out.append("gap")
        if not gap_pending and not busy("gap"):
            slot = cycle_slot(now, jt)
            if slot is not None and slot != d.last_slot:
                out.append("cycle")
            if inside(jt.discovery) and since("discovery", timedelta(minutes=10)):
                out.append("discovery")
        if ("final" not in d.done and inside((jt.final_at, jt.final_at + timedelta(hours=2))) and not busy("cycle")
                and since("final", timedelta(minutes=5))):
            out.append("final")
    return [n for n in out if not busy(n)]


def give_up(d: Day, now: datetime, cfg: Settings | None = None) -> None:
    """Jobs whose window closed without success: log once and stop retrying for today."""
    jt = d.times
    if jt is None:
        return
    if "opening" not in d.done and now >= jt.opening[1] and "opening" in d.last_try:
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


# --------------------------------------------------------------------------- main loop


async def ensure_connected(ib: IB) -> bool:
    if ib.isConnected():
        return True
    try:
        await ib.connectAsync(IB_HOST, IB_PORT, clientId=CLIENT_ID, timeout=20, readonly=True)
        LINK["ok"] = True
        log.info("connected to IB Gateway at %s:%s", IB_HOST, IB_PORT)
        return True
    except Exception as e:
        log.warning("connect failed: %s", e)
        return False


def setup_logging(to_file: bool = False) -> None:
    handlers: list[logging.Handler] = [logging.StreamHandler()]
    if to_file:
        # Also log to worker.log (rotating, gitignored) so a missed run can be traced after the fact.
        from logging.handlers import RotatingFileHandler
        handlers.append(RotatingFileHandler(os.path.join(HERE, "worker.log"), maxBytes=2_000_000, backupCount=2))
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", handlers=handlers)


async def main() -> None:
    setup_logging(to_file=True)
    require_config()
    log.info("worker starting: DAY_PLAN=%d ORB=%d HIST_CAP_10M=%d ALERTS=%d", CFG.day_plan, CFG.orb,
             CFG.hist_cap_10m, CFG.alerts)
    cal = NyseCalendar.load()
    ib = IB()
    ib.errorEvent += on_ib_error
    jobs = Jobs()
    d: Day | None = None
    last_beat = datetime.min

    while True:
        now = now_et()
        if d is None or d.day != now.date():
            d = new_day(now.date(), cal, now)
            CURRENT["day"] = d
        connected = await ensure_connected(ib)

        if now - last_beat >= timedelta(minutes=15):
            await push([heartbeat_row(connected and LINK["ok"], d, now)])
            last_beat = now

        if connected:
            give_up(d, now)
            for name in due_jobs(now, d, CFG, jobs.busy):
                d.last_try[name] = now
                if name == "cycle" and d.times is not None:
                    d.last_slot = cycle_slot(now, d.times)
                jobs.start(name, run_job(name, ib, d, now), JOB_TIMEOUTS.get(name, JOB_TIMEOUT))

        await asyncio.sleep(TICK_S)


async def run_job(name: str, ib: IB, d: Day, now: datetime) -> None:
    await JOB_FUNCS[name](ib, d, now)
    if name in ("cycle", "final") or (name == "gap" and "gap" in d.done):  # heartbeat v2 after each cycle (spec §2)
        await push([heartbeat_row(ib.isConnected() and LINK["ok"], d, now_et())])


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
        rows = await run_daily_scan(ib, today, load_keep(today))
        ok = await push(rows, chunk=10)
        print(f"daily scan: {len(rows)} symbols pushed" if ok else "daily scan: push failed (see the log)")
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


if __name__ == "__main__":
    if "--alert-test" in sys.argv:
        asyncio.run(alert_test())
    elif "--day-plan-test" in sys.argv:
        asyncio.run(day_plan_test())
    else:
        asyncio.run(daily_once() if "--daily-scan" in sys.argv else main())
