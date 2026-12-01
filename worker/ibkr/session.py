"""Session bars for the day plan (day-plan spec §2 `session_bars`), plus the helpers the worker's day-plan jobs share:
the bar still forming and the data lag, the gainers/losers filter (lesson3 §4.10), movers for Spring (lesson3 §2A) and
the focus list (watch hints that expire).

IBKR bars on an account without a real-time API subscription arrive about 15 minutes late, and the newest bar of a
request is the one still forming at that delayed clock. So every row says how old its data is: `as_of` (end of the last
completed 5-minute bar, ET), `lag_s` (fetch time minus as_of) and `delayed` (lag over one bar plus 2 minutes).

Pure: no IBKR, no network, no wall clock. Times are naive US/Eastern datetimes unless a parameter says otherwise.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Iterable

BAR = timedelta(minutes=5)
OPEN_T = time(9, 30)
DELAY_MARGIN_S = 120                         # delayed = lag over one bar plus 2 minutes (spec §3; margin A)
FORMING_MAX_AGE = timedelta(minutes=20)      # a newest bar that ended this long before the fetch is complete (A: delay ≈15 min)
ROW_LIMIT = 50_000                           # ingest rejects payloads over 50,000 characters (ingest/index.ts)
DAILY_SESSIONS = 70                          # daily bars per row (spec §2)

# lesson3 §4.10: the instructor's gainers/losers scanners (price > $10, volume > 500K, |change| ≥ 7%)
GL_MIN_PRICE = 10.0
GL_MIN_VOLUME = 500_000
GL_MIN_CHANGE = 0.07
# lesson3 §2A Spring and the Reversal rule: a move of at least 8% from the previous close
MOVER_CHANGE = 0.08
EPS = 1e-9  # so a move of exactly 7% (21.4 / 20) counts despite float rounding


@dataclass
class Bar:
    time: datetime   # bar start, naive US/Eastern (daily bars: the session day at 09:30)
    open: float
    high: float
    low: float
    close: float
    volume: float


# --------------------------------------------------------------------------- bars

def bar_row(b: Bar, fmt: str = "%H:%M") -> list:
    """[time, open, high, low, close, volume] as the app parses it (intraday.ts RawBar)."""
    return [b.time.strftime(fmt), round(float(b.open), 4), round(float(b.high), 4), round(float(b.low), 4),
            round(float(b.close), 4), int(b.volume)]


def day_bar_row(b: Bar) -> list:
    return bar_row(b, "%Y-%m-%d")


def todays(bars: Iterable[Bar], day: date) -> list[Bar]:
    """Regular-session bars of `day` (from 09:30 ET), oldest first; a repeated start keeps the later copy."""
    by_t = {b.time: b for b in bars if b.time.date() == day and b.time.time() >= OPEN_T}
    return [by_t[t] for t in sorted(by_t)]


def split_forming(bars: list[Bar], fetched_at: datetime, clock_start: datetime | None = None) -> tuple[list[Bar], Bar | None]:
    """Completed bars and the bar still forming.

    IBKR's newest bar is the one forming at the (possibly delayed) data clock, so it counts as forming unless it ended
    at least FORMING_MAX_AGE before the fetch, or `clock_start` (the newest bar start any symbol showed in the same
    cycle) is two bars later: then the name simply did not trade since and the bar is complete."""
    if not bars:
        return [], None
    last = bars[-1]
    if fetched_at - (last.time + BAR) >= FORMING_MAX_AGE:
        return list(bars), None
    if clock_start is not None and last.time + 2 * BAR <= clock_start:
        return list(bars), None
    return list(bars[:-1]), last


def as_of(completed: list[Bar]) -> str | None:
    """End of the newest completed bar, 'HH:MM' ET ('10:05' after the 10:00 bar)."""
    return (completed[-1].time + BAR).strftime("%H:%M") if completed else None


def lag_seconds(fetched_at: datetime, completed: list[Bar]) -> int | None:
    """Seconds between the fetch and the end of the newest completed bar (spec §3: lag_s = fetched_at − asOf)."""
    if not completed:
        return None
    return max(0, int((fetched_at - (completed[-1].time + BAR)).total_seconds()))


def is_delayed(lag_s: int | None, bar_s: int = 300, margin_s: int = DELAY_MARGIN_S) -> bool:
    """915 s → True, 150 s → False for 5-minute bars."""
    return lag_s is not None and lag_s > bar_s + margin_s


def previous_sessions(bars: Iterable[Bar], day: date) -> tuple[float | None, list[list]]:
    """From multi-day 5-minute bars ("3 D"): the close of the last session before `day`, and the 09:30 bar of each
    earlier session as dated rows (`prev_first5`, for the Gap rule's opening-volume check)."""
    by_day: dict[date, list[Bar]] = {}
    for b in sorted(bars, key=lambda x: x.time):
        if b.time.date() < day and b.time.time() >= OPEN_T:
            by_day.setdefault(b.time.date(), []).append(b)
    if not by_day:
        return None, []
    days = sorted(by_day)
    prev_close = round(float(by_day[days[-1]][-1].close), 4)
    first5 = [day_bar_row(by_day[d][0]) for d in days if by_day[d][0].time.time() == OPEN_T]
    return prev_close, first5


def daily_context(rows: Iterable[list], day: date, prev_session: date | None) -> tuple[list[list], float | None]:
    """The last 70 daily rows before `day`, and the previous close when the newest of them is the previous session."""
    before = [r for r in rows if isinstance(r, list) and len(r) >= 6 and str(r[0]) < day.isoformat()]
    before = before[-DAILY_SESSIONS:]
    prev = None
    if before and prev_session is not None and before[-1][0] == prev_session.isoformat():
        prev = float(before[-1][4])
    return before, prev


# --------------------------------------------------------------------------- the session_bars row

def payload_size(payload: dict) -> int:
    """Characters as the ingest function counts them (JSON.stringify: no spaces)."""
    return len(json.dumps(payload, separators=(",", ":")))


def fit_payload(payload: dict, limit: int = ROW_LIMIT - 1_000) -> dict:
    """Trim a row under the ingest limit: first the 1-minute bars (oldest first), then the oldest daily bars."""
    out = dict(payload)
    for field in ("m1", "daily"):
        rows = list(out.get(field) or [])
        while rows and payload_size(out) > limit:
            rows = rows[max(1, len(rows) // 10):]
            out[field] = rows
    return out


def session_payload(day: date, fetched_at: datetime, bars: list[Bar], *, daily: list[list] | None = None,
                    prev_close: float | None = None, prev_close_src: str | None = None,
                    prev_first5: list[list] | None = None, sources: Iterable[str] = (), name: str | None = None,
                    stock_type: str | None = None, m1: list[Bar] | None = None, clock_start: datetime | None = None,
                    lag_hint: int | None = None) -> dict:
    """One `session_bars` payload (spec §2). `fetched_at` is timezone-aware ET; `bars` are the day's 5-minute bars from
    one request. `lag_hint` (the worker's last measured lag) decides `delayed` when the row has no completed bar yet."""
    naive = fetched_at.replace(tzinfo=None)
    done, live = split_forming(todays(bars, day), naive, clock_start)
    m1_done, m1_live = (m1 or []), None
    lag = lag_seconds(naive, done)
    payload = {
        "v": 1, "fetched_at": fetched_at.isoformat(timespec="seconds"), "as_of": as_of(done), "lag_s": lag,
        "delayed": is_delayed(lag if lag is not None else lag_hint),
        "name": name, "stock_type": stock_type, "sources": list(dict.fromkeys(sources)),
        "prev_close": None if prev_close is None else round(float(prev_close), 4),
        "prev_close_src": prev_close_src if prev_close is not None else None,
        "daily": list(daily or [])[-DAILY_SESSIONS:], "prev_first5": list(prev_first5 or []),
        "m5": [bar_row(b) for b in done], "m5_live": bar_row(live) if live else None,
        "m1": [bar_row(b) for b in m1_done], "m1_live": m1_live,
    }
    return fit_payload(payload)


def day_stats(bars: list[Bar]) -> tuple[float, float, float, int] | None:
    """Last price, day high, day low and volume of the day's bars so far (the forming bar included)."""
    if not bars:
        return None
    return (float(bars[-1].close), max(float(b.high) for b in bars), min(float(b.low) for b in bars),
            int(sum(b.volume for b in bars)))


# --------------------------------------------------------------------------- gainers / losers and movers

def change(prev_close: float | None, price: float | None) -> float | None:
    if not prev_close or prev_close <= 0 or price is None:
        return None
    return price / prev_close - 1


def passes_gainers_losers(prev_close: float | None, last: float | None, volume: float | None = None,
                          side: int = 0) -> bool:
    """lesson3 §4.10 scan: price above $10, volume above 500K (skipped when unknown) and a change of at least 7% from the
    previous close: up for gainers (side +1), down for losers (side −1), either way for side 0."""
    ch = change(prev_close, last)
    if ch is None or last is None or last <= GL_MIN_PRICE:
        return False
    if volume is not None and volume <= GL_MIN_VOLUME:
        return False
    if side > 0:
        return ch >= GL_MIN_CHANGE - EPS
    if side < 0:
        return ch <= -GL_MIN_CHANGE + EPS
    return abs(ch) >= GL_MIN_CHANGE - EPS


def daily_passes_gainers_losers(rows: list[list], side: int = 0) -> bool:
    """The same filter on daily rows [day, o, h, l, c, v]: the newest session's close and volume vs the one before."""
    if len(rows) < 2:
        return False
    return passes_gainers_losers(float(rows[-2][4]), float(rows[-1][4]), float(rows[-1][5]), side)


# Source tags of the gainers/losers scanners and the direction each one needs.
GL_SIDES = {"TOP_PERC_GAIN_10": 1, "TOP_PERC_LOSE": -1}


def keep_scanned(sources: Iterable[str], rows: list[list]) -> bool:
    """Daily-scan symbols found only by the gainers/losers scanners must show the ≥7% move on their daily bars; a
    symbol with any other source (the $1+ scanners, INDEX, WATCH, RECENT_MOVER, KEEP) always stays."""
    srcs = set(sources)
    gl = [s for s in srcs if s in GL_SIDES]
    if not gl or len(gl) < len(srcs):
        return True
    return any(daily_passes_gainers_losers(rows, GL_SIDES[s]) for s in gl)


def is_mover(prev_close: float | None, high: float | None, low: float | None, threshold: float = MOVER_CHANGE) -> bool:
    """Spring / Reversal candidate: the day reached ±8% from the previous close (lesson3 §2A; reversals@02:19-02:29).
    The engine's watch hints use the same day-extreme test (planEngine.ts watchHints)."""
    up, down = change(prev_close, high), change(prev_close, low)
    return (up is not None and up >= threshold - EPS) or (down is not None and down <= -threshold + EPS)


# --------------------------------------------------------------------------- focus (watch hints that expire)

@dataclass
class Hint:
    every: int          # minutes between fetches (5 or 10)
    until: datetime     # the hint lapses at this time unless renewed
    source: str         # 'plan' (next-session symbols, SPY), 'gap', 'engine' (day-plan watch hints) or 'mover'


class Focus:
    """The symbols the 5-minute cycle polls, how often, and until when. day-plan's watch hints replace older hints;
    `every` 0 drops a symbol; every hint expires so a dead candidate stops costing requests."""

    def __init__(self) -> None:
        self.hints: dict[str, Hint] = {}
        self.fetched: dict[str, datetime] = {}

    def set(self, symbol: str, every: int, now: datetime, ttl: timedelta, source: str) -> None:
        if every <= 0:
            self.hints.pop(symbol, None)
            return
        self.hints[symbol] = Hint(int(every), now + ttl, source)

    def extend(self, symbol: str, now: datetime, ttl: timedelta) -> None:
        h = self.hints.get(symbol)
        if h is not None:
            h.until = max(h.until, now + ttl)

    def expire(self, now: datetime) -> list[str]:
        gone = sorted(s for s, h in self.hints.items() if h.until <= now)
        for s in gone:
            del self.hints[s]
        return gone

    def active(self, now: datetime) -> dict[str, int]:
        return {s: h.every for s, h in sorted(self.hints.items()) if h.until > now}

    def source(self, symbol: str) -> str | None:
        h = self.hints.get(symbol)
        return h.source if h else None

    def mark(self, symbol: str, at: datetime) -> None:
        self.fetched[symbol] = at

    def due(self, now: datetime, slack: timedelta = timedelta(seconds=60)) -> list[str]:
        """Active symbols whose interval has passed since their last fetch; 5-minute names first, then the stalest."""
        out = []
        for s, h in self.hints.items():
            last = self.fetched.get(s)
            if h.until > now and (last is None or now - last >= timedelta(minutes=h.every) - slack):
                out.append(s)
        return sorted(out, key=lambda s: (self.hints[s].every, self.fetched.get(s, datetime.min), s))


# --------------------------------------------------------------------------- data clock (heartbeat lag and stale)

STALE_MARGIN = timedelta(minutes=20)   # A: one 10-minute poll plus one bar plus 5 minutes


class DataClock:
    """The newest completed bar the worker has seen today and how far it trails the wall clock."""

    def __init__(self) -> None:
        self.as_of: datetime | None = None       # end of the newest completed bar (naive ET)
        self.lag_s: int | None = None            # fetch time minus as_of, when as_of was seen

    def observe(self, completed: list[Bar], fetched_at: datetime) -> None:
        if not completed:
            return
        end = completed[-1].time + BAR
        lag = max(0, int((fetched_at - end).total_seconds()))
        if self.as_of is None or end > self.as_of:
            self.as_of, self.lag_s = end, lag
        elif end == self.as_of and (self.lag_s is None or lag < self.lag_s):
            self.lag_s = lag

    def stale(self, now: datetime, open_at: datetime | None, close_at: datetime | None,
              margin: timedelta = STALE_MARGIN) -> bool:
        """The newest bar trails the clock by more than the measured lag plus `margin` while the session is on in data
        time: bars stopped coming (TWS offline, a stuck request). Before any bar, the usual ~15-minute lag is assumed."""
        if open_at is None or close_at is None or now < open_at:
            return False
        lag = timedelta(seconds=self.lag_s if self.lag_s is not None else 900)
        if self.as_of is None:
            return now > open_at + BAR + lag + margin
        if self.as_of >= close_at:
            return False
        return now - self.as_of > lag + margin
