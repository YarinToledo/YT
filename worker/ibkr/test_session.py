import unittest
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from session import (ROW_LIMIT, Bar, DataClock, Focus, as_of, daily_context, daily_passes_gainers_losers, fit_payload,
                     is_delayed, is_mover, keep_scanned, lag_seconds, passes_gainers_losers, payload_size,
                     previous_sessions, session_payload, split_forming, todays)

ET = ZoneInfo("America/New_York")
DAY = date(2026, 12, 2)
ROW_KEYS = {"v", "fetched_at", "as_of", "lag_s", "delayed", "name", "stock_type", "sources", "prev_close",
            "prev_close_src", "daily", "prev_first5", "m5", "m5_live", "m1", "m1_live"}


def bars(day: date, start: str, n: int, minutes: int = 5, price: float = 12.0, vol: float = 25_000) -> list[Bar]:
    t = datetime.combine(day, datetime.strptime(start, "%H:%M").time())
    return [Bar(t + timedelta(minutes=minutes * i), price, price + 0.25, price - 0.25, price + 0.1, vol) for i in range(n)]


def et(day: date, hhmmss: str) -> datetime:
    return datetime.combine(day, datetime.strptime(hhmmss, "%H:%M:%S").time())


def daily_rows(n: int, end: date, close: float = 12.0) -> list[list]:
    out, d = [], end
    while len(out) < n:
        if d.weekday() < 5:
            out.append([d.isoformat(), close, close + 0.5, close - 0.5, close, 1_500_000])
        d -= timedelta(days=1)
    return out[::-1]


class FormingBarTests(unittest.TestCase):
    def test_delayed_data_newest_bar_is_forming(self):
        b = bars(DAY, "09:30", 8)  # 09:30 … 10:05, fetched with the ~15-minute delay
        done, live = split_forming(b, et(DAY, "10:20:21"))
        self.assertEqual(done[-1].time.strftime("%H:%M"), "10:00")
        self.assertEqual(live.time.strftime("%H:%M"), "10:05")
        self.assertEqual(as_of(done), "10:05")
        self.assertEqual(lag_seconds(et(DAY, "10:20:21"), done), 921)
        self.assertTrue(is_delayed(921))

    def test_real_time_data_is_not_delayed(self):
        b = bars(DAY, "09:30", 11)  # up to the 10:20 bar, which is forming at 10:20:21
        done, live = split_forming(b, et(DAY, "10:20:21"))
        self.assertEqual(as_of(done), "10:20")
        self.assertEqual(live.time.strftime("%H:%M"), "10:20")
        self.assertFalse(is_delayed(lag_seconds(et(DAY, "10:20:21"), done)))
        self.assertTrue(is_delayed(915))
        self.assertFalse(is_delayed(150))
        self.assertFalse(is_delayed(None))

    def test_a_quiet_name_newest_bar_is_complete(self):
        b = bars(DAY, "09:30", 7)  # newest bar 10:00, nothing traded since
        self.assertIsNone(split_forming(b, et(DAY, "10:40:00"))[1])                       # ended 20 min before the fetch
        self.assertIsNone(split_forming(b, et(DAY, "10:20:21"), et(DAY, "10:10:00"))[1])  # SPY already shows 10:10
        self.assertIsNotNone(split_forming(b, et(DAY, "10:20:21"), et(DAY, "10:05:00"))[1])  # one bar later: unsure

    def test_session_over(self):
        b = bars(DAY, "09:30", 78)
        done, live = split_forming(b, et(DAY, "16:20:20"))
        self.assertIsNone(live)
        self.assertEqual(as_of(done), "16:00")
        self.assertEqual(split_forming([], et(DAY, "10:00:00")), ([], None))

    def test_todays_keeps_regular_session_bars_of_the_day(self):
        b = bars(DAY - timedelta(days=1), "15:50", 2) + bars(DAY, "09:00", 10)
        self.assertEqual([x.time.strftime("%H:%M") for x in todays(b, DAY)][:2], ["09:30", "09:35"])


class RowTests(unittest.TestCase):
    def row(self, **kw) -> dict:
        fetched = datetime.combine(DAY, datetime.strptime("10:20:21", "%H:%M:%S").time(), ET)
        return session_payload(DAY, fetched, bars(DAY, "09:30", 8), **kw)

    def test_row_shape_matches_the_spec(self):
        p = self.row(daily=daily_rows(70, DAY - timedelta(days=1)), prev_close=12.4, prev_close_src="daily",
                     prev_first5=[["2026-11-30", 11.9, 12.1, 11.8, 12.0, 85000]], sources=["TOP_PERC_GAIN"])
        self.assertEqual(set(p), ROW_KEYS)
        self.assertEqual(p["v"], 1)
        self.assertEqual(p["fetched_at"], "2026-12-02T10:20:21-05:00")
        self.assertEqual((p["as_of"], p["lag_s"], p["delayed"]), ("10:05", 921, True))
        self.assertEqual(p["m5"][0], ["09:30", 12.0, 12.25, 11.75, 12.1, 25000])
        self.assertEqual(p["m5_live"][0], "10:05")
        self.assertEqual(len(p["m5"]), 7)
        self.assertEqual((p["prev_close"], p["prev_close_src"]), (12.4, "daily"))
        self.assertEqual((p["m1"], p["m1_live"]), ([], None))
        self.assertEqual(len(p["daily"]), 70)

    def test_no_previous_close_means_no_source(self):
        p = self.row(prev_close=None, prev_close_src="daily")
        self.assertIsNone(p["prev_close_src"])

    def test_lag_hint_marks_a_row_without_completed_bars(self):
        fetched = datetime.combine(DAY, datetime.strptime("09:40:00", "%H:%M:%S").time(), ET)
        p = session_payload(DAY, fetched, bars(DAY, "09:30", 1), lag_hint=900)
        self.assertEqual((p["as_of"], p["lag_s"], p["delayed"]), (None, None, True))
        self.assertEqual(p["m5"], [])

    def test_a_390_bar_row_stays_under_50k_characters(self):
        fetched = datetime.combine(DAY, datetime.strptime("16:20:20", "%H:%M:%S").time(), ET)
        p = session_payload(DAY, fetched, bars(DAY, "09:30", 78, price=1234.5678, vol=123_456_789),
                            daily=daily_rows(70, DAY - timedelta(days=1), 1234.5678),
                            prev_first5=daily_rows(2, DAY - timedelta(days=1)), sources=["TOP_PERC_GAIN", "HOT_BY_VOLUME"],
                            m1=bars(DAY, "09:30", 390, minutes=1, price=1234.5678, vol=1_234_567))
        self.assertEqual(len(p["m1"]), 390)
        self.assertLess(payload_size(p), ROW_LIMIT)
        plain = session_payload(DAY, fetched, bars(DAY, "09:30", 78, price=1234.5678, vol=123_456_789),
                                daily=daily_rows(70, DAY - timedelta(days=1), 1234.5678))
        self.assertLess(payload_size(plain), 25_000)  # spec §2: about 25 KB at most

    def test_oversized_rows_are_trimmed(self):
        big = {"v": 1, "m1": [["09:30", 1.0, 1.0, 1.0, 1.0, 1]] * 3_000, "daily": [["2026-01-01", 1, 1, 1, 1, 1]] * 70}
        out = fit_payload(big)
        self.assertLess(payload_size(out), ROW_LIMIT)
        self.assertEqual(len(out["daily"]), 70)  # the 1-minute bars go first
        self.assertGreater(len(big["m1"]), len(out["m1"]))

    def test_previous_sessions_from_three_days_of_bars(self):
        b = bars(date(2026, 11, 27), "09:30", 42, price=11.0, vol=85_000) + bars(date(2026, 11, 30), "09:30", 78, price=12.0) \
            + bars(DAY - timedelta(days=1), "09:30", 78, price=12.3) + bars(DAY, "09:30", 4)
        prev, first5 = previous_sessions(b, DAY)
        self.assertEqual(prev, 12.4)  # the 12.3 bars close at 12.4
        self.assertEqual([r[0] for r in first5], ["2026-11-27", "2026-11-30", "2026-12-01"])
        self.assertEqual(first5[0][5], 85_000)
        self.assertEqual(previous_sessions(bars(DAY, "09:30", 3), DAY), (None, []))

    def test_daily_context(self):
        rows = daily_rows(90, DAY)  # includes today's partial bar
        ctx, prev = daily_context(rows, DAY, date(2026, 12, 1))
        self.assertEqual(len(ctx), 70)
        self.assertEqual(ctx[-1][0], "2026-12-01")
        self.assertEqual(prev, 12.0)
        self.assertIsNone(daily_context(rows[:-3], DAY, date(2026, 12, 1))[1])  # newest row is older: no previous close


class GainersLosersTests(unittest.TestCase):
    """lesson3 §4.10: price > $10, volume > 500K, |change| ≥ 7%."""

    def test_gainers(self):
        self.assertTrue(passes_gainers_losers(20.0, 21.4, 600_000, side=1))
        self.assertFalse(passes_gainers_losers(20.0, 21.38, 600_000, side=1))  # +6.9%
        self.assertFalse(passes_gainers_losers(20.0, 18.0, 600_000, side=1))   # a loser in the gainers list
        self.assertFalse(passes_gainers_losers(9.0, 9.9, 600_000, side=1))     # under $10
        self.assertFalse(passes_gainers_losers(20.0, 22.0, 500_000, side=1))   # volume not above 500K
        self.assertTrue(passes_gainers_losers(20.0, 22.0, None, side=1))       # intraday: the scanner checked volume

    def test_losers(self):
        self.assertTrue(passes_gainers_losers(50.0, 46.5, 2_000_000, side=-1))   # −7%
        self.assertFalse(passes_gainers_losers(50.0, 46.6, 2_000_000, side=-1))  # −6.8%
        self.assertTrue(passes_gainers_losers(50.0, 46.0, 2_000_000))            # either side
        self.assertFalse(passes_gainers_losers(None, 46.0, 2_000_000))

    def test_daily_rows_and_the_daily_scan_filter(self):
        up = [["2026-11-30", 20, 20, 20, 20.0, 900_000], ["2026-12-01", 20, 22, 20, 21.6, 900_000]]
        flat = [["2026-11-30", 20, 20, 20, 20.0, 900_000], ["2026-12-01", 20, 21, 20, 20.5, 900_000]]
        self.assertTrue(daily_passes_gainers_losers(up, 1))
        self.assertFalse(daily_passes_gainers_losers(flat, 1))
        self.assertFalse(keep_scanned(["TOP_PERC_GAIN_10"], flat))
        self.assertTrue(keep_scanned(["TOP_PERC_GAIN_10"], up))
        self.assertTrue(keep_scanned(["TOP_PERC_GAIN_10", "HOT_BY_VOLUME"], flat))  # another scanner keeps it
        self.assertTrue(keep_scanned(["INDEX"], flat))
        self.assertFalse(keep_scanned(["TOP_PERC_LOSE"], up))

    def test_movers_for_spring(self):
        self.assertTrue(is_mover(10.0, 10.8, 9.9))
        self.assertTrue(is_mover(10.0, 10.1, 9.2))
        self.assertFalse(is_mover(10.0, 10.79, 9.21))
        self.assertFalse(is_mover(None, 12.0, 9.0))


class FocusTests(unittest.TestCase):
    def test_hints_expire(self):
        f = Focus()
        now = et(DAY, "10:00:00")
        f.set("ABC", 5, now, timedelta(minutes=30), "engine")
        f.set("SPY", 10, now, timedelta(hours=24), "plan")
        self.assertEqual(f.active(now + timedelta(minutes=29)), {"ABC": 5, "SPY": 10})
        self.assertEqual(f.active(now + timedelta(minutes=30)), {"SPY": 10})
        self.assertEqual(f.expire(now + timedelta(minutes=30)), ["ABC"])
        self.assertNotIn("ABC", f.hints)

    def test_renewed_hint_lives_on_and_zero_drops(self):
        f = Focus()
        now = et(DAY, "10:00:00")
        f.set("ABC", 10, now, timedelta(minutes=30), "mover")
        f.extend("ABC", now + timedelta(minutes=20), timedelta(minutes=30))
        self.assertIn("ABC", f.active(now + timedelta(minutes=45)))
        f.set("ABC", 0, now, timedelta(minutes=30), "engine")
        self.assertEqual(f.active(now), {})

    def test_due_follows_each_interval(self):
        f = Focus()
        now = et(DAY, "10:00:20")
        f.set("FAST", 5, now, timedelta(hours=1), "engine")
        f.set("SLOW", 10, now, timedelta(hours=1), "plan")
        self.assertEqual(f.due(now), ["FAST", "SLOW"])
        f.mark("FAST", now)
        f.mark("SLOW", now)
        self.assertEqual(f.due(now + timedelta(minutes=5, seconds=2)), ["FAST"])
        self.assertEqual(f.due(now + timedelta(minutes=10, seconds=1)), ["FAST", "SLOW"])
        self.assertEqual(f.due(now + timedelta(hours=1)), [])


class DataClockTests(unittest.TestCase):
    def test_lag_and_stale(self):
        c = DataClock()
        open_at, close_at = et(DAY, "09:30:00"), et(DAY, "16:00:00")
        self.assertFalse(c.stale(et(DAY, "09:45:00"), open_at, close_at))
        self.assertTrue(c.stale(et(DAY, "10:15:00"), open_at, close_at))  # no bar 45 minutes after the open
        b = bars(DAY, "09:30", 8)
        done, _ = split_forming(b, et(DAY, "10:20:21"))
        c.observe(done, et(DAY, "10:20:21"))
        self.assertEqual((c.as_of.strftime("%H:%M"), c.lag_s), ("10:05", 921))
        c.observe(done[:-2], et(DAY, "10:20:30"))  # an older bar from a quiet name changes nothing
        self.assertEqual(c.lag_s, 921)
        self.assertFalse(c.stale(et(DAY, "10:30:00"), open_at, close_at))
        self.assertTrue(c.stale(et(DAY, "10:41:00"), open_at, close_at))   # 36 min behind with a 15-min lag
        c.observe(bars(DAY, "09:30", 78), et(DAY, "16:20:20"))
        self.assertFalse(c.stale(et(DAY, "18:00:00"), open_at, close_at))  # the session is over in data time


if __name__ == "__main__":
    unittest.main()
