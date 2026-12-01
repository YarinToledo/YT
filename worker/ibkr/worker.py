"""TradePilot IBKR worker — runs next to IB Gateway on a cloud server.

Read-only: it never places orders. During US market hours it
  1. at 9:36 ET evaluates the Opening Range Breakout on "stocks in play" (see orb.py) and pushes the signals,
  2. every 10 minutes pushes a "hot stocks" snapshot from IBKR's scanners and tracks today's ORB signals,
  3. every 15 minutes (any time) pushes a heartbeat so the app can show whether the worker is alive,
  4. after the close (16:15 ET) runs the TWS scanners once more and pushes a year of daily bars for each
     candidate ("daily_scan"), which the app's strategy scanner evaluates. `python worker.py --daily-scan`
     runs that step once and exits.
  5. from 10:01 ET (retrying until 11:30) fetches the first 30 minutes (six 5-minute bars) of the last after-close scan's symbols
     ("opening_bars"), for the day-after entry levels.
After steps 4 and 5 it asks the `scan-alert` function to send a Telegram summary (ALERTS=0 turns this off;
`python worker.py --alert-test` sends a test message).
Signals go to the Supabase `ingest` Edge Function.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import ssl
import sys
import urllib.error
import urllib.request
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import certifi
from ib_async import IB, ScannerSubscription, Stock, TagValue

from orb import Bar, OrbFilters, evaluate_orb, top_signals, track

ET = ZoneInfo("America/New_York")
log = logging.getLogger("worker")


def _load_dotenv(path: str = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")) -> None:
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

IB_HOST = os.environ.get("IB_HOST", "ib-gateway")
IB_PORT = int(os.environ.get("IB_PORT", "4004"))  # 4004 = paper via the gnzsnz/ib-gateway image, 4003 = live
CLIENT_ID = int(os.environ.get("IB_CLIENT_ID", "17"))
SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SUPABASE_ANON_KEY = os.environ["SUPABASE_ANON_KEY"]
INGEST_SECRET = os.environ["INGEST_SECRET"]

ORB_CANDIDATES = int(os.environ.get("ORB_CANDIDATES", "40"))
HOT_ROWS = int(os.environ.get("HOT_ROWS", "15"))
HIST_CONCURRENCY = 3  # stay well inside IBKR's historical-data pacing (60 requests / 10 min)
SCAN_TIMEOUT = 45  # seconds for one TWS scanner answer
JOB_TIMEOUT = 8 * 60  # seconds for one whole job (ORB, hot, daily scan, opening), so one stuck request cannot stop the loop
DAILY_CANDIDATES = int(os.environ.get("DAILY_CANDIDATES", "40"))
# Always included in the daily scan: the index ETFs (Bollinger lesson) plus any symbols you list.
DAILY_EXTRA = [s.strip().upper() for s in os.environ.get("DAILY_EXTRA", "").split(",") if s.strip()]
DAILY_ALWAYS = ["QQQ", "SPY"]
MOVERS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".daily_movers.json")
# Symbols of the last after-close scan: their first 30 minutes are fetched the next session.
DAILY_SYMBOLS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".daily_symbols.json")
# Telegram alerts through the scan-alert function (needs TELEGRAM_* secrets in Supabase). ALERTS=0 turns them off.
ALERTS = os.environ.get("ALERTS", "1") != "0"
MOVER_DAYS = 5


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
    if not ALERTS and mode != "test":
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


# --------------------------------------------------------------------------- IBKR helpers


async def scan(ib: IB, code: str, rows: int, min_price: float = 5) -> list[Stock]:
    sub = ScannerSubscription(instrument="STK", locationCode="STK.US.MAJOR", scanCode=code, numberOfRows=rows)
    tags = [TagValue("priceAbove", str(min_price)), TagValue("volumeAbove", "200000")]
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


async def scan_many(ib: IB, codes: list[str], rows: int, limit: int, min_price: float = 5) -> list[tuple[Stock, list[str]]]:
    seen: dict[str, tuple[Stock, list[str]]] = {}
    for code in codes:
        try:
            for s in await scan(ib, code, rows, min_price):
                seen.setdefault(s.symbol, (s, []))[1].append(code)
        except Exception as e:
            log.warning("scanner %s failed: %s", code, e)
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


async def bars_5m(ib: IB, contract: Stock, duration: str, sem: asyncio.Semaphore) -> list[Bar]:
    async with sem:
        raw = await ib.reqHistoricalDataAsync(
            contract, endDateTime="", durationStr=duration, barSizeSetting="5 mins",
            whatToShow="TRADES", useRTH=True, formatDate=2,
        )
        await asyncio.sleep(0.5)
        return to_bars(raw or [])


async def bars_daily(ib: IB, contract: Stock, sem: asyncio.Semaphore) -> list[list]:
    """About a year of regular-hours daily bars as [date, open, high, low, close, volume] rows."""
    async with sem:
        raw = await ib.reqHistoricalDataAsync(
            contract, endDateTime="", durationStr="1 Y", barSizeSetting="1 day",
            whatToShow="TRADES", useRTH=True, formatDate=1,
        )
        await asyncio.sleep(0.5)
    out = []
    for b in raw or []:
        d = b.date.date() if isinstance(b.date, datetime) else b.date
        out.append([d.isoformat(), round(float(b.open), 4), round(float(b.high), 4), round(float(b.low), 4),
                    round(float(b.close), 4), int(float(b.volume))])
    return out


def big_move(bars: list[list], sessions: int = 3) -> bool:
    """A +25% close or a +70% high versus the previous close in the last `sessions` bars."""
    for k in range(len(bars) - 1, max(0, len(bars) - 1 - sessions), -1):
        prev = bars[k - 1][4] if k > 0 else 0
        if prev > 0 and (bars[k][4] / prev - 1 >= 0.25 or bars[k][2] / prev - 1 >= 0.7):
            return True
    return False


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


# --------------------------------------------------------------------------- jobs


async def run_orb(ib: IB, today: date) -> list[dict]:
    """Evaluate ORB on stocks in play once the first 5-minute bar has closed."""
    candidates = await scan_many(ib, ["TOP_OPEN_PERC_GAIN", "HOT_BY_VOLUME", "TOP_PERC_GAIN", "MOST_ACTIVE"], 50, ORB_CANDIDATES)
    log.info("ORB: %d candidates", len(candidates))
    sem = asyncio.Semaphore(HIST_CONCURRENCY)

    async def one(c: Stock, sources: list[str]):
        try:
            bars = await bars_5m(ib, c, "15 D", sem)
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
                    "status": "waiting", "created": datetime.now(ET).isoformat()},
    } for i, r in enumerate(picked)]
    log.info("ORB: %d evaluated, %d signals", len(results), len(rows))
    return rows


async def run_hot(ib: IB, today: date, orb_rows: list[dict]) -> list[dict]:
    """Snapshot of IBKR's hot stocks plus intraday status of today's ORB signals."""
    sem = asyncio.Semaphore(HIST_CONCURRENCY)
    out: list[dict] = []

    hot = await scan_many(ib, ["TOP_PERC_GAIN", "HOT_BY_VOLUME"], 25, HOT_ROWS)

    async def snap(c: Stock, sources: list[str]):
        try:
            bars = await bars_5m(ib, c, "2 D", sem)
            todays = [b for b in bars if b.time.date() == today]
            prev = [b for b in bars if b.time.date() < today]
            if not todays:
                return None
            last = todays[-1].close
            prev_close = prev[-1].close if prev else None
            return {
                "symbol": c.symbol, "sources": sources, "last": round(last, 4),
                "change_pct": None if not prev_close else round((last / prev_close - 1) * 100, 2),
                "high": round(max(b.high for b in todays), 4), "low": round(min(b.low for b in todays), 4),
                "volume": int(sum(b.volume for b in todays)),
            }
        except Exception as e:
            log.warning("hot %s: %s", c.symbol, e)
            return None

    items = [x for x in await asyncio.gather(*(snap(c, s) for c, s in hot)) if x]
    items.sort(key=lambda x: x["change_pct"] or 0, reverse=True)
    log.info("hot snapshot: %d scanner candidates, %d with intraday data", len(hot), len(items))
    out.append({"kind": "hot_snapshot", "trading_day": today.isoformat(), "symbol": None,
                "payload": {"items": items, "at": datetime.now(ET).isoformat()}})

    # Track today's ORB signals: waiting / triggered / stopped, and R so far.
    async def follow(row: dict):
        p = row["payload"]
        try:
            bars = await bars_5m(ib, Stock(row["symbol"], "SMART", "USD"), "1 D", sem)
            after_first = [b for b in bars if b.time.date() == today and b.time.time() >= time(9, 35)]
            p.update(track(p["entry"], p["stop"], after_first))
            p["updated"] = datetime.now(ET).isoformat()
            return row
        except Exception as e:
            log.warning("track %s: %s", row["symbol"], e)
            return None

    out += [x for x in await asyncio.gather(*(follow(r) for r in orb_rows)) if x]
    return out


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


async def run_opening(ib: IB, today: date) -> list[dict]:
    """After 10:00 ET: today's first six 5-minute bars (the first 30 minutes) for the last after-close scan's
    symbols. The app and the alert build the first 5- and 30-minute candles from them."""
    symbols = load_daily_symbols(today)
    if not symbols:
        log.info("opening bars: no after-close scan from an earlier session")
        return []
    sem = asyncio.Semaphore(HIST_CONCURRENCY)

    async def one(sym: str):
        try:
            bars = [b for b in await bars_5m(ib, Stock(sym, "SMART", "USD"), "1 D", sem)
                    if b.time.date() == today and time(9, 30) <= b.time.time() < time(10, 0)]
            if not bars:
                return None
            return {"kind": "opening_bars", "trading_day": today.isoformat(), "symbol": sym,
                    "payload": {"bars": [[b.time.strftime("%H:%M"), b.open, b.high, b.low, b.close, int(b.volume)] for b in bars],
                                "at": datetime.now(ET).isoformat()}}
        except Exception as e:
            log.warning("opening %s: %s", sym, e)
            return None

    rows = [x for x in await asyncio.gather(*(one(s) for s in symbols)) if x]
    # IBKR bars on an account without real-time API data arrive about 15 minutes late: at 10:01 only the bars up to
    # ~09:45 exist. Wait until the 09:55 bar is out, so the first 30-minute candle is complete (the loop retries).
    if rows and not any(r["payload"]["bars"][-1][0] == "09:55" for r in rows):
        log.info("opening bars: the 09:55 bar is not out yet (delayed data); retrying in 5 minutes")
        return []
    log.info("opening bars: %d of %d symbols", len(rows), len(symbols))
    return rows


async def run_daily_scan(ib: IB, today: date) -> list[dict]:
    """After the close: TWS scanners (stocks from $1) plus the index ETFs, your extra symbols and recent big
    movers, each with a year of daily bars. One row per symbol; the app's strategy scanner evaluates them."""
    found = await scan_many(ib, ["TOP_PERC_GAIN", "HOT_BY_VOLUME", "MOST_ACTIVE", "TOP_OPEN_PERC_GAIN"], 50,
                            DAILY_CANDIDATES, min_price=1)
    pool: dict[str, tuple[Stock, list[str]]] = {c.symbol: (c, src) for c, src in found}
    for sym, tag in [(s, "INDEX") for s in DAILY_ALWAYS] + [(s, "WATCH") for s in DAILY_EXTRA] + [(s, "RECENT_MOVER") for s in load_movers(today)]:
        pool.setdefault(sym, (Stock(sym, "SMART", "USD"), []))[1].append(tag)
    log.info("daily scan: %d symbols (%d from TWS scanners)", len(pool), len(found))
    sem = asyncio.Semaphore(HIST_CONCURRENCY)

    async def one(c: Stock, sources: list[str]):
        try:
            bars = await bars_daily(ib, c, sem)
            return (c.symbol, sources, bars) if len(bars) >= 25 else None
        except Exception as e:
            log.warning("daily %s: %s", c.symbol, e)
            return None

    results = [x for x in await asyncio.gather(*(one(c, s) for c, s in pool.values())) if x]
    save_movers(today, [sym for sym, _, bars in results if big_move(bars)])
    if results:
        save_daily_symbols(max(bars[-1][0] for _, _, bars in results), [sym for sym, _, _ in results])
    at = datetime.now(ET).isoformat()
    rows = [{"kind": "daily_scan", "trading_day": bars[-1][0], "symbol": sym,
             "payload": {"sources": src, "bars": bars, "at": at}} for sym, src, bars in results]
    log.info("daily scan: %d symbols with daily bars", len(rows))
    return rows


# --------------------------------------------------------------------------- main loop


async def ensure_connected(ib: IB) -> bool:
    if ib.isConnected():
        return True
    try:
        await ib.connectAsync(IB_HOST, IB_PORT, clientId=CLIENT_ID, timeout=20, readonly=True)
        log.info("connected to IB Gateway at %s:%s", IB_HOST, IB_PORT)
        return True
    except Exception as e:
        log.warning("connect failed: %s", e)
        return False


async def main() -> None:
    # Also log to worker.log (rotating, gitignored) so a missed run can be traced after the fact.
    from logging.handlers import RotatingFileHandler
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", handlers=[
        logging.StreamHandler(),
        RotatingFileHandler(os.path.join(os.path.dirname(os.path.abspath(__file__)), "worker.log"), maxBytes=2_000_000, backupCount=2),
    ])
    ib = IB()
    orb_day: date | None = None
    last_orb_try = datetime.min
    orb_rows: list[dict] = []
    last_hot = datetime.min
    last_beat = datetime.min
    daily_day: date | None = None
    last_daily_try = datetime.min
    open_day: date | None = None
    last_open_try = datetime.min

    while True:
        now = datetime.now(ET).replace(tzinfo=None)
        today = now.date()
        weekday = now.weekday() < 5
        connected = await ensure_connected(ib)

        if now - last_beat >= timedelta(minutes=15):
            await push([{"kind": "heartbeat", "trading_day": today.isoformat(), "symbol": None,
                         "payload": {"connected": connected, "at": datetime.now(ET).isoformat()}}])
            last_beat = now

        if connected and weekday:
            t = now.time()
            if orb_day != today and time(9, 36) <= t < time(10, 30) and now - last_orb_try >= timedelta(minutes=3):
                last_orb_try = now
                try:
                    rows = await asyncio.wait_for(run_orb(ib, today), JOB_TIMEOUT)
                    if rows:
                        orb_rows = rows
                        await push(orb_rows)
                        orb_day = today  # done for today
                    else:
                        log.info("ORB: no signals (scanner empty or blocked); retrying in 3 minutes until 10:30")
                except Exception as e:
                    log.warning("ORB run failed: %s", e)
            if time(9, 50) <= t <= time(16, 5) and now - last_hot >= timedelta(minutes=10):
                try:
                    rows = await asyncio.wait_for(run_hot(ib, today, orb_rows if orb_day == today else []), JOB_TIMEOUT)
                    await push(rows)
                except Exception as e:
                    log.warning("hot run failed: %s", e)
                last_hot = now
            if daily_day != today and time(16, 15) <= t < time(20, 0) and now - last_daily_try >= timedelta(minutes=10):
                last_daily_try = now
                try:
                    rows = await asyncio.wait_for(run_daily_scan(ib, today), JOB_TIMEOUT)
                    if rows and await push(rows, chunk=10):
                        daily_day = today
                        await alert("close")
                except Exception as e:
                    log.warning("daily scan failed: %s", e)
            if open_day != today and time(10, 1) <= t < time(11, 30) and now - last_open_try >= timedelta(minutes=5):
                last_open_try = now
                try:
                    rows = await asyncio.wait_for(run_opening(ib, today), JOB_TIMEOUT)
                    if not load_daily_symbols(today):
                        open_day = today  # nothing to fetch today
                    elif not rows:
                        log.warning("opening bars: no bars yet; retrying in 5 minutes until 11:30")
                    elif await push(rows, chunk=20):
                        open_day = today
                        await alert("open")
                    else:
                        log.warning("opening bars: push failed; retrying in 5 minutes until 11:30")
                except Exception as e:
                    log.warning("opening bars failed: %s", e)
            elif open_day != today and t >= time(11, 30) and last_open_try.date() == today:
                log.warning("opening bars: gave up for today (see the warnings above)")
                open_day = today

        await asyncio.sleep(30)


async def daily_once() -> None:
    """`python worker.py --daily-scan`: run the after-close scan now (uses the last completed session) and exit."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    ib = IB()
    if not await ensure_connected(ib):
        sys.exit("Could not connect to IB Gateway / TWS")
    try:
        rows = await run_daily_scan(ib, datetime.now(ET).date())
        ok = await push(rows, chunk=10)
        print(f"daily scan: {len(rows)} symbols pushed" if ok else "daily scan: push failed (see the log)")
        if ok and "--no-alert" not in sys.argv:
            await alert("close")
    finally:
        ib.disconnect()


async def alert_test() -> None:
    """`python worker.py --alert-test`: send a Telegram test message through scan-alert and exit."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    print("alert test: sent" if await alert("test") else "alert test: failed (see the log line above)")


if __name__ == "__main__":
    if "--alert-test" in sys.argv:
        asyncio.run(alert_test())
    else:
        asyncio.run(daily_once() if "--daily-scan" in sys.argv else main())
