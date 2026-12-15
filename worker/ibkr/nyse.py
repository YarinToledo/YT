"""NYSE session calendar for the worker, and the worker's job times for one session day.

The calendar is read from nyse_calendar.json next to this file. The web app writes it from
apps/web/src/lib/marketClock.ts (`NYSE_CALENDAR`), so the app and the worker share one calendar:
  {"v":1,"tz":"America/New_York","years":[2026,2027],"open":"09:30","close":"16:00","earlyClose":"13:00",
   "closed":{"YYYY-MM-DD":"name",...},"early":{"YYYY-MM-DD":"name",...}}
When the file is missing or invalid, or a day's year is not in "years", every weekday counts as a full session and the
worker logs one warning (A). Unscheduled closures cannot be known in advance.

Pure apart from reading that file: callers pass every date and time. Times are naive US/Eastern datetimes, like the rest
of the worker.
"""
from __future__ import annotations

import json
import logging
import os
import re
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

log = logging.getLogger("worker")

CALENDAR_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "nyse_calendar.json")
DEFAULT_OPEN = time(9, 30)
DEFAULT_CLOSE = time(16, 0)
DEFAULT_EARLY_CLOSE = time(13, 0)
ET_ZONE = "America/New_York"

_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TIME = re.compile(r"^\d{2}:\d{2}$")


@dataclass(frozen=True)
class Session:
    """One ET day: whether NYSE holds a regular session, and its hours."""
    day: date
    open: bool                    # a regular session takes place
    early: bool                   # 13:00 ET close
    covered: bool                 # the year is in the calendar file; False means the weekday fallback
    name: str | None              # holiday or early-close name from the file (English)
    open_at: datetime | None      # naive ET; None when closed
    close_at: datetime | None


def _parse_time(text: object) -> time | None:
    if not isinstance(text, str) or not _TIME.match(text):
        return None
    h, m = int(text[:2]), int(text[3:])
    return time(h, m) if h < 24 and m < 60 else None


def _parse_days(obj: object) -> dict[date, str] | None:
    if not isinstance(obj, dict):
        return None
    out: dict[date, str] = {}
    for k, v in obj.items():
        if not isinstance(k, str) or not _DAY.match(k):
            return None
        try:
            out[date.fromisoformat(k)] = str(v)
        except ValueError:
            return None
    return out


def parse_calendar(data: object) -> dict | None:
    """The checked fields of a calendar file, or None when it does not have the agreed shape."""
    if not isinstance(data, dict) or data.get("v") != 1 or data.get("tz") != ET_ZONE:
        return None
    years = data.get("years")
    if not isinstance(years, list) or not years or not all(isinstance(y, int) for y in years):
        return None
    opens, closes, early_close = _parse_time(data.get("open")), _parse_time(data.get("close")), _parse_time(data.get("earlyClose"))
    closed, early = _parse_days(data.get("closed")), _parse_days(data.get("early"))
    if None in (opens, closes, early_close, closed, early):
        return None
    return {"years": frozenset(years), "open": opens, "close": closes, "early_close": early_close,
            "closed": closed, "early": early}


class NyseCalendar:
    """Session days and hours. Without a usable file, or for a year the file does not cover, weekdays are sessions."""

    def __init__(self, data: object = None, source: str = "") -> None:
        parsed = parse_calendar(data) if data is not None else None
        self.source = source
        self.loaded = parsed is not None
        self.years: frozenset[int] = parsed["years"] if parsed else frozenset()
        self.open_t: time = parsed["open"] if parsed else DEFAULT_OPEN
        self.close_t: time = parsed["close"] if parsed else DEFAULT_CLOSE
        self.early_close_t: time = parsed["early_close"] if parsed else DEFAULT_EARLY_CLOSE
        self.closed: dict[date, str] = parsed["closed"] if parsed else {}
        self.early: dict[date, str] = parsed["early"] if parsed else {}
        self._warned: set[object] = set()
        if data is not None and not self.loaded:
            self._warn_once("file", "NYSE calendar %s has an unexpected shape: every weekday counts as a full session",
                            source or "data")

    @classmethod
    def load(cls, path: str = CALENDAR_FILE) -> "NyseCalendar":
        try:
            with open(path) as fh:
                data = json.load(fh)
        except FileNotFoundError:
            cal = cls(None, path)
            cal._warn_once("file", "NYSE calendar %s not found: every weekday counts as a full session until the web app "
                                   "writes it (npm run sync:shared)", path)
            return cal
        except (OSError, ValueError) as e:
            cal = cls(None, path)
            cal._warn_once("file", "NYSE calendar %s could not be read (%s): every weekday counts as a full session", path, e)
            return cal
        return cls(data, path)

    def _warn_once(self, key: object, msg: str, *args: object) -> None:
        if key in self._warned or "file" in self._warned:
            return  # one warning: a missing file already covers every year
        self._warned.add(key)
        log.warning(msg, *args)

    def covers(self, day: date) -> bool:
        return day.year in self.years

    def session(self, day: date) -> Session:
        covered = self.covers(day)
        if not covered:
            self._warn_once(day.year, "NYSE calendar has no %d: every weekday counts as a full session", day.year)
        if day.weekday() >= 5:
            return Session(day, False, False, covered, None, None, None)
        holiday = self.closed.get(day) if covered else None
        if holiday is not None:
            return Session(day, False, False, covered, holiday, None, None)
        early_name = self.early.get(day) if covered else None
        close_t = self.early_close_t if early_name is not None else self.close_t
        return Session(day, True, early_name is not None, covered, early_name,
                       datetime.combine(day, self.open_t), datetime.combine(day, close_t))

    def is_session(self, day: date) -> bool:
        return self.session(day).open

    def next_session(self, day: date) -> date:
        d = day + timedelta(days=1)
        while not self.is_session(d):
            d += timedelta(days=1)
        return d

    def prev_session(self, day: date) -> date:
        d = day - timedelta(days=1)
        while not self.is_session(d):
            d -= timedelta(days=1)
        return d


def phase_at(now: datetime, s: Session) -> str:
    """'closed' on days without a session (the app shows the worker as idle), else 'pre', 'open' or 'post'."""
    if not s.open or s.open_at is None or s.close_at is None:
        return "closed"
    if now < s.open_at:
        return "pre"
    return "open" if now < s.close_at else "post"


# --------------------------------------------------------------------------- the worker's job times

CYCLE_STEP = timedelta(minutes=5)
CYCLE_OFFSET = timedelta(seconds=20)  # a few seconds after each 5-minute boundary, so the bar has closed (spec §1)


@dataclass(frozen=True)
class JobTimes:
    """When each job may run on one session day (naive ET). Times tied to the close move with it on half days."""
    open: datetime
    close: datetime
    exit_by: datetime            # close − 5 min: same-day plans are flat (15:55, 12:55 on half days)
    orb: tuple[datetime, datetime]
    gap: tuple[datetime, datetime]
    cycle: tuple[datetime, datetime]       # first and last 5-minute boundary
    final_at: datetime                     # final sweep
    discovery: tuple[datetime, datetime]
    hot: tuple[datetime, datetime]
    opening: tuple[datetime, datetime]
    scan: tuple[datetime, datetime]        # after-close scan


def job_times(s: Session) -> JobTimes | None:
    """The day's job times, or None when there is no session (no jobs at all that day)."""
    if not s.open or s.open_at is None or s.close_at is None:
        return None
    o, c = s.open_at, s.close_at
    m = lambda n: timedelta(minutes=n)  # noqa: E731
    return JobTimes(
        open=o, close=c, exit_by=c - m(5),
        orb=(o + m(6), o + m(60)),                          # 09:36–10:30 (ORB=1 only)
        gap=(o + m(5) + CYCLE_OFFSET, o + m(60)),           # 09:35:20, give up at 10:30
        cycle=(o + m(10), c + m(15)),                       # 09:40 … 16:15 (to 13:15 on half days)
        final_at=c + m(20) + CYCLE_OFFSET,                  # 16:20:20 (13:20:20)
        discovery=(o + m(15), c - m(30)),                   # 09:45–15:30 (12:30): no new setups in the last 30 minutes
        hot=(o + m(20), c + m(5)),                          # 09:50–16:05 (13:05)
        opening=(o + m(31), o + m(120)),                    # 10:01–11:30
        scan=(c + m(30), c + m(240)),                       # 16:30–20:00 (13:30–17:00); was 16:15 before the delay
    )


def cycle_slot(now: datetime, jt: JobTimes, step: timedelta = CYCLE_STEP) -> int | None:
    """Index of the boundary (every `step` from the first) whose cycle may run now (boundary + 20 s up to the next
    boundary), or None."""
    first, last = jt.cycle
    if now < first + CYCLE_OFFSET:
        return None
    k = int((now - first) / step)
    boundary = first + k * step
    if boundary > last or now < boundary + CYCLE_OFFSET:
        return None
    return k
