"""Backup source of 5-minute bars for the hours IBKR cannot give data (another login holds it, TWS lost IBKR, or TWS is
down). The worker asks it only for SPY and the plan symbols, and marks those rows `source: "backup"`.

No provider is registered yet: `SOURCES` stays empty until Yarin picks one (Massive or Alpaca), so `BACKUP_SOURCE` in
.env cannot turn anything on and the worker behaves as before. `FakeSource` exists for the tests."""
from __future__ import annotations

import logging
from datetime import date, datetime
from typing import Callable, Protocol, runtime_checkable

from session import Bar

log = logging.getLogger("worker")

Fetched = tuple[list[Bar], datetime]  # bars and the fetch time, as worker.Fetched


@runtime_checkable
class BarSource(Protocol):
    name: str

    async def bars_5m(self, symbols: list[str], day: date) -> dict[str, Fetched]:
        """Regular-hours 5-minute bars of `day` (bar times ET, naive) and the time they were asked (ET, aware). A symbol
        the source does not have is left out. Raises on failure; the caller logs it."""
        ...


SOURCES: dict[str, Callable[[], BarSource]] = {}  # name -> factory; a real provider is added in its own PR


def make_source(name: str) -> BarSource | None:
    """The source `BACKUP_SOURCE` names, or None when it is empty or unknown (unknown: one warning at start)."""
    name = (name or "").strip()
    if not name:
        return None
    factory = SOURCES.get(name)
    if factory is None:
        log.warning("BACKUP_SOURCE=%s is not a known backup source (known: %s); no backup data", name,
                    ", ".join(sorted(SOURCES)) or "none yet")
        return None
    return factory()


class FakeSource:
    """For the tests: fixed bars per symbol, an optional failure, and a record of the calls."""

    name = "fake"

    def __init__(self, bars: dict[str, list[Bar]], fetched_at: datetime | None = None,
                 fail: Exception | None = None) -> None:
        self.bars, self.fetched_at, self.fail = bars, fetched_at, fail
        self.calls: list[tuple[list[str], date]] = []

    async def bars_5m(self, symbols: list[str], day: date) -> dict[str, Fetched]:
        self.calls.append((list(symbols), day))
        if self.fail is not None:
            raise self.fail
        at = self.fetched_at or datetime.now()
        return {s: (list(self.bars[s]), at) for s in symbols if s in self.bars}
