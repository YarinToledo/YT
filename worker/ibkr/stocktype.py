"""IBKR stock type per symbol (ContractDetails.stockType: "COMMON", "ETF", "ETN", "ADR", "REIT", ...), cached on disk.

The day plan's "Not an ETF" check needs the type; without it the check is "not computable". The worker adds it as
`stock_type` to each daily_scan payload and each session_bars payload: the IBKR string, or null when unknown.

- One reqContractDetails per symbol (a read request: no orders, no account data), at most one in flight, at least
  GAP_S apart, each with a timeout; a run has a time budget and stops after a few failures in a row. Contract details
  do not count against the historical-data limits, so this never takes a slot from the bar requests (pacer.py), and the
  callers never wait for it longer than a short grace: a lookup that is still running fills the cache for next time.
- Cache: .stock_types.json next to the worker (gitignored). A found type is kept TTL_S (30 days); a symbol IBKR has no
  details for (error 200, or an empty answer) is kept as unknown for NEG_TTL_S (3 days); a timeout or any other error
  is not cached (asked again next run) and counts toward MAX_FAILS. save() merges with the file on disk (newer entry
  per symbol wins), so the live worker and a `--daily-scan` process do not lose each other's entries.
- Unknown stays None: never guessed from the name or a list.
Pure apart from the IB call and the file: the clock, the sleep and the request are injected, so the tests need no TWS.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import time as _time
from typing import Any, Awaitable, Callable, Iterable

log = logging.getLogger("worker")
HERE = os.path.dirname(os.path.abspath(__file__))
CACHE_FILE = os.path.join(HERE, ".stock_types.json")

TTL_S = 30 * 24 * 3600      # a stock type rarely changes
NEG_TTL_S = 3 * 24 * 3600   # IBKR had no contract details for the symbol
REQ_TIMEOUT_S = 6.0         # one reqContractDetails
GAP_S = 0.25                # at least this long between two requests (≤ 4 per second, far under IBKR's message limit)
RUN_BUDGET_S = 120.0        # one lookup run stops after this long; the rest waits for the next run
RUN_MAX = 300               # symbols asked per run at most
MAX_FAILS = 3               # failures (timeout / error) in a row end the run: TWS is likely busy or unreachable


def normalize(value: object) -> str | None:
    """IBKR's stockType as sent (upper case, trimmed), or None when empty / not a string."""
    if not isinstance(value, str):
        return None
    v = value.strip().upper()
    return v or None


def pick_type(details: Iterable[Any], primary_exchange: str = "") -> str | None:
    """The stockType of the detail on the contract's primary exchange when given, else the first detail's."""
    details = [d for d in details or [] if d is not None]
    if not details:
        return None
    if primary_exchange:
        for d in details:
            c = getattr(d, "contract", None)
            if c is not None and getattr(c, "primaryExchange", "") == primary_exchange:
                return normalize(getattr(d, "stockType", None))
    return normalize(getattr(details[0], "stockType", None))


Fetch = Callable[[Any], Awaitable[list]]  # contract → its ContractDetails


class StockTypes:
    def __init__(self, path: str = CACHE_FILE, ttl_s: float = TTL_S, neg_ttl_s: float = NEG_TTL_S,
                 clock: Callable[[], float] = _time.time) -> None:
        self.path = path
        self.ttl_s = ttl_s
        self.neg_ttl_s = neg_ttl_s
        self.clock = clock
        self._data: dict[str, dict] | None = None   # symbol → {"t": type | None, "at": epoch seconds}
        self._lock = asyncio.Lock()
        self._task: asyncio.Task | None = None

    # ------------------------------------------------------------------ cache

    def _load(self) -> dict[str, dict]:
        if self._data is None:
            self._data = self._read(self.path)
        return self._data

    @staticmethod
    def _read(path: str) -> dict[str, dict]:
        """The symbols in the cache file; {} when it is missing or unreadable."""
        try:
            with open(path) as fh:
                raw = json.load(fh)
            syms = raw.get("symbols") if isinstance(raw, dict) else None
            return {str(s): v for s, v in (syms or {}).items()
                    if isinstance(v, dict) and isinstance(v.get("at"), (int, float))}
        except (OSError, ValueError, TypeError, AttributeError):
            return {}

    def save(self) -> None:
        """Write the cache, merged per symbol with what is on disk now (the newer "at" wins), so a second process
        (the live worker and a `--daily-scan` run) never writes its older copy over the other's new entries."""
        tmp = f"{self.path}.{os.getpid()}.tmp"  # per process: two savers never share a temp file
        try:
            merged = self._read(self.path)
            for sym, e in self._load().items():
                d = merged.get(sym)
                if d is None or e["at"] >= d["at"]:
                    merged[sym] = e
            with open(tmp, "w") as fh:
                json.dump({"v": 1, "symbols": merged}, fh, separators=(",", ":"))
            os.replace(tmp, self.path)
            self._data = merged
        except OSError as e:
            log.warning("stock types: could not save the cache: %s", e)
            try:
                os.remove(tmp)
            except OSError:
                pass

    def _entry(self, symbol: str) -> dict | None:
        e = self._load().get(symbol)
        if e is None:
            return None
        age = self.clock() - e["at"]
        return e if 0 <= age < (self.ttl_s if e.get("t") else self.neg_ttl_s) else None

    def fresh(self, symbol: str) -> bool:
        """The cache answers for this symbol (a type, or a recent 'IBKR has no details')."""
        return self._entry(symbol) is not None

    def get(self, symbol: str) -> str | None:
        """The cached type, or None (unknown, or not looked up / expired)."""
        e = self._entry(symbol)
        return normalize(e.get("t")) if e else None

    def put(self, symbol: str, stock_type: str | None) -> None:
        self._load()[symbol] = {"t": normalize(stock_type), "at": self.clock()}

    def missing(self, contracts: Iterable[Any]) -> list[Any]:
        """The contracts without a fresh cache entry, first occurrence of each symbol, in the given order."""
        seen: set[str] = set()
        out = []
        for c in contracts:
            sym = getattr(c, "symbol", "")
            if sym and sym not in seen and not self.fresh(sym):
                seen.add(sym)
                out.append(c)
        return out

    # ------------------------------------------------------------------ lookups

    async def lookup(self, contracts: Iterable[Any], fetch: Fetch, *, budget_s: float = RUN_BUDGET_S,
                     max_n: int = RUN_MAX, gap_s: float = GAP_S, timeout_s: float = REQ_TIMEOUT_S,
                     sleep: Callable[[float], Awaitable[object]] = asyncio.sleep,
                     monotonic: Callable[[], float] = _time.monotonic) -> int:
        """Ask IBKR for the contracts not in the cache, one at a time. Returns how many got an answer. Never raises."""
        asked = answered = fails = 0
        try:
            async with self._lock:  # one run at a time: a second caller finds the first one's answers in the cache
                start = monotonic()
                for c in self.missing(contracts)[:max_n]:
                    if monotonic() - start >= budget_s or fails >= MAX_FAILS:
                        break
                    if asked:
                        await sleep(gap_s)
                    asked += 1
                    sym = c.symbol
                    try:
                        details = await asyncio.wait_for(fetch(c), timeout_s)
                    except asyncio.CancelledError:
                        raise
                    except Exception as e:  # timeout, unknown symbol, lost connection: unknown, asked again next run
                        fails += 1
                        log.info("stock type %s: no answer (%s)", sym, type(e).__name__ if not str(e) else e)
                        continue
                    fails = 0
                    answered += 1
                    self.put(sym, pick_type(details, getattr(c, "primaryExchange", "") or ""))
        except asyncio.CancelledError:
            raise
        except Exception as e:  # never let a lookup break a job
            log.warning("stock types: lookup failed: %s", e)
        finally:
            if answered:
                self.save()
        if asked:
            log.info("stock types: %d asked, %d answered%s", asked, answered,
                     f" (stopped after {MAX_FAILS} failures in a row)" if fails >= MAX_FAILS else "")
        return answered

    def start(self, contracts: Iterable[Any], fetch: Fetch, **kw) -> asyncio.Task | None:
        """Look the missing symbols up in the background (no caller waits). None when the cache has them all or a
        background run is still going (the next call asks again)."""
        if self._task is not None and not self._task.done():
            return None
        todo = self.missing(contracts)
        if not todo:
            return None
        self._task = asyncio.ensure_future(self.lookup(todo, fetch, **kw))
        return self._task


NO_DEFINITION = 200  # IBKR error 200: "No security definition has been found for the request"


class NoAnswer(Exception):
    """IBKR answered the request with an error other than 'no definition' (busy, outage, lost connection): unknown,
    not cached, counted as a failure."""


def ib_fetch(ib: Any) -> Fetch:
    """reqContractDetails for a stock (SMART, USD; its primaryExchange when the scanner gave one). Read-only.

    ib_async (RaiseRequestErrors off, the default, and not changed here: it is global) ends a request that got an
    error with an empty list, the same as a real "no details" answer. So the errors IBKR sends for this request are
    watched: only error 200 (no security definition) is returned as [] (cached as unknown); any other error raises
    NoAnswer, like a timeout (not cached, counts toward the failures in a row)."""
    from ib_async import Stock  # here, so the tests of this module need no ib_async

    async def fetch(c: Any) -> list:
        pe = getattr(c, "primaryExchange", "") or ""
        con = Stock(c.symbol, "SMART", "USD", primaryExchange=pe)
        codes: list[tuple[int, str]] = []

        def on_error(req_id: int, code: int, msg: str, contract: Any = None) -> None:
            if contract is con:  # ib_async passes the request's own contract object
                codes.append((code, msg))

        ib.errorEvent += on_error
        try:
            details = await ib.reqContractDetailsAsync(con)
        except Exception as e:  # RaiseRequestErrors on: a RequestError
            if getattr(e, "code", None) == NO_DEFINITION:
                return []
            raise
        finally:
            ib.errorEvent -= on_error
        if details:
            return list(details)
        errors = [(k, m) for k, m in codes if not (2100 <= k < 2200)]  # 21xx are warnings
        if not errors or any(k == NO_DEFINITION for k, _ in errors):
            return []
        k, m = errors[0]
        raise NoAnswer(f"error {k}: {m}")
    return fetch
