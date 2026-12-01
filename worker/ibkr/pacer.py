"""Historical-data pacer for the IBKR worker (day-plan spec §1 "Pacer").

IBKR limits historical-data requests and answers a burst with error 162 ("pacing violation") and a pause. Every
historical request the worker makes goes through one Pacer, which keeps it inside these limits:
  - at most HIST_CAP_10M requests (default 54, A) in any 600 seconds;
  - an identical request no sooner than 15 seconds after the previous one;
  - at most 5 requests for one contract in 2 seconds;
  - after a pacing error the cap is halved for 10 minutes and discovery (P3) pauses.
Priorities:
  P0  gap job and final sweep: waits up to 60 s for a slot.
  P1  plan symbols (and the batch jobs, which pass a longer wait): waits up to 30 s (A).
  P2  candidates: never waits, keeps 4 slots free for P0/P1, so it slips to the next cycle when the window is full (A).
  P3  discovery: never waits, keeps 10 slots free and pauses after a pacing error (A).
Requests that wait stand in one line, ordered by priority and then by arrival. A freed slot goes to the first in line,
and a request may take a slot only when the requests in line before it still leave one free. So a batch that waits (the
opening bars, the after-close scan) is served in its own order, and later or lower-priority requests cannot take the
slots it waits for. A request that could not get a slot within its wait is refused at once.
Pure apart from the sleep in acquire(): the clock and the sleep are injected, so the tests need no TWS.
"""
from __future__ import annotations

import asyncio
import time as _time
from collections import deque
from typing import Awaitable, Callable

P0, P1, P2, P3 = 0, 1, 2, 3
MAX_WAIT = {P0: 60.0, P1: 30.0, P2: 0.0, P3: 0.0}
RESERVE = {P0: 0, P1: 0, P2: 4, P3: 10}
# IBKR reports pacing violations as 162 ("Historical Market Data Service error message: ... pacing violation"); the task
# also names 366. Both codes carry other messages too (162 "HMDS query returned no data", 366 "No historical data query
# found"), so only a message that mentions pacing, or no message at all, counts as a pacing error.
PACING_CODES = frozenset({162, 366})


def is_pacing_error(code: int, message: str = "") -> bool:
    if code not in PACING_CODES:
        return False
    m = (message or "").lower()
    return not m or "pacing" in m


Ticket = tuple[int, int]  # a request waiting in line: (priority, arrival number)


class Pacer:
    def __init__(self, cap_10m: int = 54, window_s: float = 600.0, repeat_s: float = 15.0, per_contract: int = 5,
                 per_contract_s: float = 2.0, penalty_s: float = 600.0, poll_s: float = 5.0,
                 clock: Callable[[], float] = _time.monotonic) -> None:
        self.base_cap = max(1, int(cap_10m))
        self.window_s = window_s
        self.repeat_s = repeat_s
        self.per_contract = per_contract
        self.per_contract_s = per_contract_s
        self.penalty_s = penalty_s
        self.poll_s = poll_s  # a waiting request checks again at least this often (a request before it may leave)
        self.clock = clock
        self._sent: deque[float] = deque()                    # times of granted requests, oldest first
        self._last_key: dict[str, float] = {}                 # identical-request guard
        self._by_contract: dict[str, deque[float]] = {}
        self._penalty_until = float("-inf")
        self._deferred: deque[tuple[float, str]] = deque(maxlen=50)
        self._line: list[Ticket] = []                         # requests waiting for a slot
        self._arrivals = 0

    # ------------------------------------------------------------------ state

    def _prune(self, now: float) -> None:
        while self._sent and now - self._sent[0] >= self.window_s:
            self._sent.popleft()
        for k in [k for k, t in self._last_key.items() if now - t >= self.repeat_s]:
            del self._last_key[k]
        for c in list(self._by_contract):
            dq = self._by_contract[c]
            while dq and now - dq[0] >= self.per_contract_s:
                dq.popleft()
            if not dq:
                del self._by_contract[c]

    def penalized(self) -> bool:
        return self.clock() < self._penalty_until

    def cap(self) -> int:
        return max(1, self.base_cap // 2) if self.penalized() else self.base_cap

    def used(self) -> int:
        self._prune(self.clock())
        return len(self._sent)

    def note_error(self, code: int, message: str = "") -> bool:
        """Halve the cap for 10 minutes after a pacing error. True when it was one."""
        if not is_pacing_error(code, message):
            return False
        self._penalty_until = self.clock() + self.penalty_s
        return True

    def budget(self) -> dict:
        """Heartbeat field: requests in the last 10 minutes, the current cap and the symbols deferred meanwhile."""
        now = self.clock()
        deferred = sorted({s for t, s in self._deferred if now - t < self.window_s})
        return {"used_10m": self.used(), "cap_10m": self.cap(), "deferred": deferred[:20]}

    def waiting(self) -> int:
        return len(self._line)

    # ------------------------------------------------------------------ requests

    def _place(self, priority: int, ticket: Ticket | None) -> int:
        """This request's place in line (1 = next): after every waiting request with a better priority, or the same
        priority and an earlier arrival. A request not in line yet comes after all of its own priority."""
        if ticket is None:
            return 1 + sum(1 for p, _ in self._line if p <= priority)
        return 1 + sum(1 for t in self._line if t < ticket)

    def _slot_at(self, place: int, free_now: int, now: float) -> float:
        """When the request at `place` gets a slot, if each request before it takes one as soon as it frees. A slot frees
        when a request leaves the window, and the requests granted meanwhile leave it one window after their grant."""
        if place <= free_now:
            return now
        k = place - free_now  # the k-th request to leave the window frees this request's slot
        if k <= len(self._sent):
            return self._sent[k - 1] + self.window_s
        return self._slot_at(k - len(self._sent), free_now, now) + self.window_s

    def wait_time(self, key: str, contract: str, priority: int = P1, ticket: Ticket | None = None) -> float | None:
        """Seconds until this request may go (0 = now), or None when it may not go at all for now."""
        now = self.clock()
        self._prune(now)
        if priority >= P3 and self.penalized():
            return None
        limit = self.cap() - RESERVE.get(priority, 0)
        if limit <= 0:
            return None
        waits = [0.0, self._slot_at(self._place(priority, ticket), limit - len(self._sent), now) - now]
        last = self._last_key.get(key)
        if last is not None:
            waits.append(last + self.repeat_s - now)
        dq = self._by_contract.get(contract)
        if dq is not None and len(dq) >= self.per_contract:
            waits.append(dq[len(dq) - self.per_contract] + self.per_contract_s - now)
        return max(waits)

    def _record(self, key: str, contract: str) -> None:
        now = self.clock()
        self._sent.append(now)
        self._last_key[key] = now
        self._by_contract.setdefault(contract, deque()).append(now)

    def _defer(self, contract: str) -> None:
        self._deferred.append((self.clock(), contract))

    def try_acquire(self, key: str, contract: str, priority: int = P1) -> bool:
        """Take a slot now, or refuse (window full, slots kept for the requests in line, identical request within 15 s,
        contract burst, P3 paused)."""
        w = self.wait_time(key, contract, priority)
        if w is None or w > 0:
            self._defer(contract)
            return False
        self._record(key, contract)
        return True

    async def acquire(self, key: str, contract: str, priority: int = P1, max_wait: float | None = None,
                      sleep: Callable[[float], Awaitable[object]] = asyncio.sleep) -> bool:
        """Wait in line for a slot up to the priority's limit (or `max_wait`). False: deferred, the caller skips the
        request. A request whose slot would come after its wait is refused at once, so it does not hold a place."""
        budget = MAX_WAIT.get(priority, 0.0) if max_wait is None else max_wait
        start = self.clock()
        ticket: Ticket | None = None
        try:
            while True:
                w = self.wait_time(key, contract, priority, ticket)
                if w is None or (w > 0 and self.clock() + w - start > budget):
                    self._defer(contract)
                    return False
                if w <= 0:
                    self._record(key, contract)
                    return True
                if ticket is None:
                    self._arrivals += 1
                    ticket = (priority, self._arrivals)
                    self._line.append(ticket)
                await sleep(min(w, self.poll_s) + 0.01)  # check again: a request before this one may have left
        finally:
            if ticket is not None:
                self._line.remove(ticket)
