"""Evening daily closes for the long-term planner (design-longSpec §1, §2.4, §3.13, WP4).

Once a day, on weekdays between 16:45 and 22:00 ET (after the after-close scan, or from 17:15 at the latest), the worker
asks the `long-term` Edge Function what to price (`price_plan`), fetches daily TRADES bars for those symbols with
reqHistoricalDataAsync only ('5 Y' when the server has fewer than 250 closes, else '10 D'), and posts the closes back
(`prices`, at most 25 rows per request) with the x-ingest-secret header. A closed session answers an empty plan and
marks the day done. LT_PRICES=1 turns it on (default off).

Pacing: the job keeps its own Pacer (pacer.py) at LT_PACE_PER_10MIN requests per 10 minutes (60, A), on top of the
worker's shared pacer; a pacing error (162/366) pauses the job for 10 minutes and the symbol is tried once more. A
symbol IBKR does not know (error 200) is posted with err 'no_contract'; the server skips it for 7 days.

A run is done for the day only when it priced (almost) everything: a lost connection (`transient`, never posted as
no_data), or more than UNFINISHED_SHARE of the plan deferred, dropped after a second pacing error or left at the
deadline, leaves the day open, so it runs again RETRY later inside the window. Rows already fetched are posted before
the run stops at its deadline, or when it is cancelled.

Pure apart from the injected calls: the function call, the fetch, the clock and the sleep, so the tests need no TWS.
"""
from __future__ import annotations

import asyncio
import logging
import math
import re
import time as _time
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import Awaitable, Callable, Mapping

from pacer import P1, Pacer, is_pacing_error

log = logging.getLogger("worker")

WINDOW = (time(16, 45), time(22, 0))   # ET: daily bars are final by 16:45 even with 15-minute delayed data
LATEST_START = time(17, 15)            # start without waiting for the after-close scan from here
RETRY = timedelta(minutes=30)          # a failed run (no plan, a post failed) tries again after this, inside WINDOW
ROWS_PER_POST = 25                     # LT_PRICES_MAX_ROWS (ltTypes.ts)
MAX_BUDGET = 2000                      # price_plan accepts budget ≤ 2000 (§2.4)
PAUSE_S = 600.0                        # pacing error: the job pauses 10 minutes
CONCURRENCY = 3                        # requests in flight (§3.13 semaphore 3)
REQUEST_WAIT_S = 30 * 60.0             # one request may wait this long for a slot in the job's own pacer
SETTLE = timedelta(minutes=15)         # today's daily bar counts as final 15 minutes after the close (delayed data)
UNFINISHED_SHARE = 0.05                # deferred + dropped + left above this share of the plan: try again later (A)
DEADLINE_MARGIN = timedelta(minutes=2) # stop taking symbols this long before the window closes, then post
NO_CONTRACT = "no_contract"
NO_CONTRACT_CODES = frozenset({200})   # "No security definition has been found for the request"

APP_SYMBOL = re.compile(r"^[A-Z][A-Z0-9.\-]{0,11}$")
IB_SYMBOL = re.compile(r"^[A-Z][A-Z0-9 ]{0,11}$")
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
HHMM = re.compile(r"^\d{2}:\d{2}$")


# --------------------------------------------------------------------------- settings and schedule


@dataclass(frozen=True)
class LtSettings:
    on: bool = False      # LT_PRICES=1
    budget: int = 300     # LT_PRICE_BUDGET: symbols asked for per evening
    pace_10m: int = 60    # LT_PACE_PER_10MIN: this job's requests per 10 minutes (A)


def lt_settings(env: Mapping[str, str]) -> LtSettings:
    def num(name: str, default: int, low: int, high: int) -> int:
        try:
            return min(high, max(low, int(env.get(name, "") or default)))
        except ValueError:
            return default
    raw = (env.get("LT_PRICES") or "").strip().lower()
    return LtSettings(on=raw in ("1", "true", "yes", "on"), budget=num("LT_PRICE_BUDGET", 300, 1, MAX_BUDGET),
                      pace_10m=num("LT_PACE_PER_10MIN", 60, 1, 60))


def lt_due(now: datetime, done: bool, daily_done: bool, last_try: datetime | None, busy: bool) -> bool:
    """Start the evening run now? Weekdays only, inside WINDOW, after the after-close scan or from LATEST_START, once a
    day, and not again within RETRY of the last try. `now` is naive ET."""
    if done or busy or now.weekday() >= 5:
        return False
    t = now.time()
    if not WINDOW[0] <= t < WINDOW[1] or not (daily_done or t >= LATEST_START):
        return False
    return last_try is None or now - last_try >= RETRY


def run_deadline(now: datetime) -> datetime:
    """When the run stops taking new symbols: DEADLINE_MARGIN before the window closes (naive ET)."""
    return datetime.combine(now.date(), WINDOW[1]) - DEADLINE_MARGIN


def run_timeout(now: datetime) -> float:
    """Seconds left until the window closes (at least a minute): the run stops there and is not retried today."""
    end = datetime.combine(now.date(), WINDOW[1])
    return max(60.0, (end - now).total_seconds())


# --------------------------------------------------------------------------- plan


def ib_symbol(s: str) -> str | None:
    """App symbol → IBKR symbol: share classes use a space (BRK.B and BRK-B → 'BRK B'). None when it is not a symbol."""
    s = (s or "").strip().upper()
    if not APP_SYMBOL.match(s):
        return None
    out = re.sub(r"[.\-]", " ", s)
    return out if IB_SYMBOL.match(out) and "  " not in out and not out.endswith(" ") else None


@dataclass(frozen=True)
class PlanSymbol:
    s: str        # app symbol (BRK.B)
    ib: str       # IBKR symbol (BRK B)
    hist: bool    # fewer than 250 closes stored: ask for 5 years
    tier: int


@dataclass(frozen=True)
class Plan:
    day: date
    open: bool
    early: bool
    close_et: time | None
    due: int
    symbols: list[PlanSymbol] = field(default_factory=list)


def parse_plan(reply: object, budget: int) -> Plan | None:
    """The price_plan reply (§2.4), checked. Symbols that are not valid symbols are dropped; at most `budget`."""
    if not isinstance(reply, dict) or not isinstance(reply.get("day"), str) or not DAY.match(reply["day"]):
        return None
    sess = reply.get("session")
    if not isinstance(sess, dict) or not isinstance(sess.get("open"), bool):
        return None
    try:
        day = date.fromisoformat(reply["day"])
    except ValueError:
        return None
    close_raw = sess.get("closeEt")
    close_et = None
    if isinstance(close_raw, str) and HHMM.match(close_raw) and int(close_raw[:2]) < 24 and int(close_raw[3:]) < 60:
        close_et = time(int(close_raw[:2]), int(close_raw[3:]))
    raw = reply.get("symbols")
    symbols: list[PlanSymbol] = []
    seen: set[str] = set()
    for x in raw if isinstance(raw, list) else []:
        if not isinstance(x, dict):
            continue
        s = str(x.get("s", "")).strip().upper()
        ib = x.get("ib")
        ib = ib if isinstance(ib, str) and IB_SYMBOL.match(ib) else ib_symbol(s)
        if not APP_SYMBOL.match(s) or ib is None or s in seen:
            continue
        seen.add(s)
        tier = x.get("tier")
        symbols.append(PlanSymbol(s, ib, x.get("hist") is True, tier if isinstance(tier, int) else 2))
    due = reply.get("due")
    return Plan(day, sess["open"], sess.get("early") is True, close_et,
                due if isinstance(due, int) else len(symbols), symbols[:max(0, budget)] if sess["open"] else [])


def duration_for(p: PlanSymbol) -> str:
    return "5 Y" if p.hist else "10 D"


# --------------------------------------------------------------------------- fetch results → rows


@dataclass
class Got:
    """One fetch: daily bars as (day, close), or the IBKR error that came with it, or deferred (no request slot), or
    transient (not connected to TWS or IBKR; nothing is posted for it)."""
    bars: list[tuple[date, float]] = field(default_factory=list)
    code: int | None = None
    message: str = ""
    deferred: bool = False
    transient: bool = False


def final_closes(bars: list[tuple[date, float]], plan_day: date, now: datetime, close_et: time | None) -> list[list]:
    """[[YYYY-MM-DD, close]] up to the plan day, oldest first. The plan day's own bar only once it is final (close +
    15 minutes; 16:00 when the plan has no close time). Non-positive or non-finite closes are dropped."""
    settled = datetime.combine(plan_day, close_et or time(16, 0)) + SETTLE
    out: dict[date, float] = {}
    for d, c in bars:
        if not isinstance(d, date) or not isinstance(c, (int, float)) or not math.isfinite(c) or c <= 0:
            continue
        d = d.date() if isinstance(d, datetime) else d
        if d > plan_day or (d == plan_day and now < settled):
            continue
        out[d] = round(float(c), 4)
    return [[d.isoformat(), out[d]] for d in sorted(out)]


def row_for(p: PlanSymbol, got: Got, plan: Plan, now: datetime) -> dict:
    """The prices row for one symbol (§2.4 {s, bars, err?})."""
    if got.code is not None and got.code in NO_CONTRACT_CODES:
        return {"s": p.s, "bars": [], "err": NO_CONTRACT}
    bars = final_closes(got.bars, plan.day, now, plan.close_et)
    if bars:
        return {"s": p.s, "bars": bars}
    err = str(got.code) if got.code is not None else "no_data"
    return {"s": p.s, "bars": [], "err": err}


class Pause:
    """After a pacing error the job waits PAUSE_S before its next request."""

    def __init__(self, clock: Callable[[], float] = _time.monotonic, pause_s: float = PAUSE_S) -> None:
        self.clock, self.pause_s = clock, pause_s
        self.until = float("-inf")

    def note(self, code: int | None, message: str = "") -> bool:
        if code is None or not is_pacing_error(code, message):
            return False
        self.until = self.clock() + self.pause_s
        return True

    def left(self) -> float:
        return max(0.0, self.until - self.clock())


# --------------------------------------------------------------------------- the run


Call = Callable[[dict], Awaitable[object]]          # POST to the long-term function → parsed JSON reply
Fetch = Callable[[str, str], Awaitable[Got]]         # (IBKR symbol, duration) → Got


async def run_lt_prices(call: Call, fetch: Fetch, *, budget: int = 300, pacer: Pacer | None = None,
                        pause: Pause | None = None, now: Callable[[], datetime] = datetime.now,
                        sleep: Callable[[float], Awaitable[object]] = asyncio.sleep,
                        concurrency: int = CONCURRENCY, deadline: datetime | None = None,
                        ready: Callable[[], bool] = lambda: True) -> dict:
    """One evening run. Returns a summary; `ok` is False when there was no usable plan, a post failed, the connection
    was lost (`transient`), or more than UNFINISHED_SHARE of the plan was deferred, dropped or left at `deadline` (the
    caller tries again later); True otherwise, including a closed session (`closed`). `ready()` False (TWS or its IBKR
    link down) skips the request and counts the symbol as transient."""
    budget = min(MAX_BUDGET, max(1, int(budget)))
    pacer = pacer or Pacer(60)
    pause = pause or Pause(pacer.clock)
    out = {"ok": False, "closed": False, "day": None, "planned": 0, "due": 0, "fetched": 0, "closes": 0, "rows": 0,
           "posted": 0, "no_contract": 0, "errors": 0, "deferred": 0, "pacing": 0, "post_failed": 0, "transient": 0,
           "dropped": 0, "left": 0}
    try:
        reply = await call({"mode": "price_plan", "budget": budget})
    except Exception as e:
        log.warning("lt prices: price_plan failed: %s", e)
        out["error"] = "price_plan"
        return out
    plan = parse_plan(reply, budget)
    if plan is None:
        log.warning("lt prices: unexpected price_plan reply %s", str(reply)[:120])
        out["error"] = "plan_shape"
        return out
    out.update(day=plan.day.isoformat(), planned=len(plan.symbols), due=plan.due)
    if not plan.open:
        log.info("lt prices: %s is not a session; nothing to price today", plan.day.isoformat())
        out.update(ok=True, closed=True)
        return out

    queue = list(plan.symbols)
    retried: set[str] = set()
    rows: list[dict] = []
    post_lock = asyncio.Lock()

    async def post(part: list[dict]) -> None:
        try:
            reply = await call({"mode": "prices", "rows": part})
            if not isinstance(reply, dict) or reply.get("ok") is not True:
                raise ValueError(f"unexpected reply {str(reply)[:120]}")
            out["posted"] += len(part)
        except Exception as e:
            log.warning("lt prices: posting %d rows failed: %s", len(part), e)
            out["post_failed"] += len(part)

    async def flush(final: bool = False) -> None:
        async with post_lock:
            while len(rows) >= ROWS_PER_POST or (final and rows):
                part = rows[:ROWS_PER_POST]
                del rows[:ROWS_PER_POST]
                await post(part)

    async def one(p: PlanSymbol) -> None:
        while pause.left() > 0:
            await sleep(pause.left())
        if not ready():
            out["transient"] += 1
            return
        dur = duration_for(p)
        if not await pacer.acquire(f"{p.ib}|{dur}|1 day", p.ib, P1, REQUEST_WAIT_S, sleep):
            out["deferred"] += 1
            return
        try:
            got = await fetch(p.ib, dur)
        except Exception as e:
            # A local failure (disconnected, socket error) says nothing about the symbol: not posted as no_data.
            log.warning("lt prices: %s failed: %s", p.s, e)
            got = Got(transient=True, message=str(e))
        if got.transient:
            out["transient"] += 1
            return
        if got.deferred:
            out["deferred"] += 1
            return
        if pause.note(got.code, got.message):
            out["pacing"] += 1
            log.warning("lt prices: pacing error %s; pausing %d minutes", got.code, int(pause.pause_s // 60))
            if p.s not in retried:
                retried.add(p.s)
                queue.append(p)
            else:
                out["dropped"] += 1
            return
        out["fetched"] += 1
        row = row_for(p, got, plan, now())
        out["closes"] += len(row["bars"])
        if row.get("err") == NO_CONTRACT:
            out["no_contract"] += 1
        elif row.get("err"):
            out["errors"] += 1
        rows.append(row)
        out["rows"] += 1
        await flush()

    async def worker() -> None:
        while queue:
            if deadline is not None and now() >= deadline:
                out["left"] += len(queue)
                queue.clear()
                return
            await one(queue.pop(0))

    try:
        await asyncio.gather(*(worker() for _ in range(max(1, concurrency))))
    except asyncio.CancelledError:
        # The job's timeout: post what was already fetched, then stop.
        await asyncio.shield(flush(final=True))
        raise
    await flush(final=True)
    unfinished = out["deferred"] + out["dropped"] + out["left"]
    out["ok"] = out["post_failed"] == 0 and out["transient"] == 0 and unfinished <= UNFINISHED_SHARE * out["planned"]
    log.info("lt prices %s: %d/%d symbols fetched, %d closes, %d rows posted, %d no contract, %d errors, %d deferred, "
             "%d dropped, %d left, %d not connected", out["day"], out["fetched"], out["planned"], out["closes"],
             out["posted"], out["no_contract"], out["errors"], out["deferred"], out["dropped"], out["left"],
             out["transient"])
    return out
