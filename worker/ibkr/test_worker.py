"""Worker settings and schedule, without TWS or network: DAY_PLAN=0 is the default and keeps today's behaviour."""
import asyncio
import json
import logging
import os
import tempfile
import unittest
from datetime import date, datetime, timedelta
from unittest import mock

import backup
import worker
from nyse import NyseCalendar
from session import Bar
from test_nyse import FIXTURE

HERE = os.path.dirname(os.path.abspath(__file__))
DAY_PLAN_JOBS = {"gap", "cycle", "discovery", "final"}


def at(d: date, hhmmss: str) -> datetime:
    return datetime.combine(d, datetime.strptime(hhmmss, "%H:%M:%S").time())


def calendar() -> NyseCalendar:
    tmp = tempfile.TemporaryDirectory()
    path = os.path.join(tmp.name, "nyse_calendar.json")
    with open(path, "w") as fh:
        json.dump(FIXTURE, fh)
    cal = NyseCalendar.load(path)
    tmp.cleanup()
    return cal


def simulate(day: date, cfg: worker.Settings, gap_ready: str = "09:50:20", opening_ready: str = "10:16:00") -> dict[str, list[str]]:
    """Run due_jobs every 5 s over one ET day the way the main loop does; jobs finish at once. job → start times.
    The gap job succeeds from `gap_ready` (the 09:30 bar complete), the opening job from `opening_ready`."""
    d = worker.new_day(day, calendar(), at(day, "00:00:00"), day_plan_on=False)
    starts: dict[str, list[str]] = {}
    t = at(day, "00:00:00")
    while t.date() == day:
        worker.give_up(d, t, cfg)
        for name in worker.due_jobs(t, d, cfg):
            starts.setdefault(name, []).append(t.strftime("%H:%M:%S"))
            d.last_try[name] = t
            if name == "cycle":
                d.last_slot = worker.slot_at(t, d.times, cfg)
            if name == "gap" and t >= at(day, gap_ready):
                d.last_slot = worker.slot_at(t, d.times, cfg)  # as job_gap does on success
            if name in ("orb", "daily", "final") or (name == "gap" and t >= at(day, gap_ready)) \
                    or (name == "opening" and t >= at(day, opening_ready)):
                d.done.add(name)
        t += timedelta(seconds=5)
    return starts


class SettingsTests(unittest.TestCase):
    def test_defaults_day_plan_and_orb_off(self):
        s = worker.settings_from_env({})
        self.assertEqual(s, worker.Settings(orb=False, day_plan=False, hist_cap_10m=54, alerts=True, cycle_min=15))

    def test_cycle_min(self):
        self.assertEqual(worker.settings_from_env({"CYCLE_MIN": "10"}).cycle_min, 10)
        self.assertEqual(worker.settings_from_env({"CYCLE_MIN": "5"}).cycle_min, 5)
        for bad in ("7", "0", "60", "soon", ""):
            self.assertEqual(worker.settings_from_env({"CYCLE_MIN": bad}).cycle_min, 15, bad)

    def test_flags(self):
        s = worker.settings_from_env({"DAY_PLAN": "1", "ORB": "1", "HIST_CAP_10M": "40", "ALERTS": "0"})
        self.assertEqual((s.day_plan, s.orb, s.hist_cap_10m, s.alerts), (True, True, 40, False))
        s = worker.settings_from_env({"DAY_PLAN": "0", "ORB": "", "HIST_CAP_10M": "lots"})
        self.assertEqual((s.day_plan, s.orb, s.hist_cap_10m), (False, False, 54))

    def test_env_example_ships_day_plan_off(self):
        with open(os.path.join(HERE, ".env.example")) as fh:
            text = fh.read()
        for line in ("DAY_PLAN=0", "ORB=0", "HIST_CAP_10M=54", "CYCLE_MIN=15"):
            self.assertIn(line, text.splitlines())


class GainersLosersScanTests(unittest.TestCase):
    """lesson3 §4.10: gainers and losers with price > $10 and volume > 500K."""

    def test_scanner_settings(self):
        by_code = {s.code: s for s in worker.GL_SCANS}
        self.assertEqual(set(by_code), {"TOP_PERC_GAIN", "TOP_PERC_LOSE"})
        for s in worker.GL_SCANS:
            self.assertEqual((s.min_price, s.min_volume), (10, 500_000))
        self.assertEqual({s.label for s in worker.GL_SCANS}, set(worker.GL_SIDES))


class ScheduleTests(unittest.TestCase):
    def test_day_plan_off_keeps_todays_jobs_only(self):
        starts = simulate(date(2026, 12, 1), worker.Settings(cycle_min=5))
        self.assertEqual(set(starts), {"hot", "opening", "daily"})
        self.assertEqual(starts["hot"][0], "09:50:00")
        self.assertEqual(starts["hot"][-1], "16:00:00")
        self.assertEqual(starts["opening"], ["10:01:00", "10:06:00", "10:11:00", "10:16:00"])
        self.assertEqual(starts["daily"], ["16:30:00"])

    def test_orb_only_when_asked(self):
        self.assertEqual(simulate(date(2026, 12, 1), worker.Settings(orb=True))["orb"], ["09:36:00"])

    def test_day_plan_on_every_15_minutes_by_default(self):
        starts = simulate(date(2026, 12, 1), worker.Settings(day_plan=True))
        self.assertEqual(starts["cycle"][0], "09:55:20")            # the first boundary after the gap job
        self.assertEqual(starts["cycle"][1], "10:10:20")
        self.assertEqual(starts["cycle"][-1], "16:10:20")
        self.assertEqual(len(starts["cycle"]), 26)                  # 09:55 … 16:10, every 15 minutes
        self.assertEqual(starts["hot"][:2], ["09:50:00", "10:05:00"])
        self.assertEqual(starts["hot"][-1], "16:05:00")
        self.assertEqual(starts["discovery"][:2], ["09:50:25", "10:05:25"])
        self.assertEqual(starts["final"], ["16:20:20"])
        self.assertEqual(starts["opening"][:2], ["10:01:00", "10:06:00"])  # the opening bars keep their 5 minutes

    def test_day_plan_on(self):
        starts = simulate(date(2026, 12, 1), worker.Settings(day_plan=True, cycle_min=5))
        self.assertEqual(starts["gap"][0], "09:35:20")
        self.assertEqual(starts["gap"][-1], "09:50:20")
        self.assertEqual(len(starts["gap"]), 16)                    # every 60 s until the 09:30 bar is complete
        self.assertEqual(starts["cycle"][0], "09:55:20")            # the first boundary after the gap job
        self.assertEqual(starts["cycle"][-1], "16:15:20")
        self.assertEqual(len(starts["cycle"]), 77)                  # 09:55 … 16:15, every 5 minutes
        self.assertEqual(starts["discovery"][0], "09:50:25")
        self.assertLess(starts["discovery"][-1], "15:30:00")
        self.assertEqual(starts["final"], ["16:20:20"])
        self.assertEqual(starts["daily"], ["16:30:00"])

    def test_gap_job_gives_up_at_1030(self):
        starts = simulate(date(2026, 12, 1), worker.Settings(day_plan=True, cycle_min=5), gap_ready="23:00:00")
        self.assertEqual(starts["gap"][-1], "10:29:20")
        self.assertEqual(starts["cycle"][0], "10:30:20")

    def test_half_day(self):
        starts = simulate(date(2026, 11, 27), worker.Settings(day_plan=True, cycle_min=5))
        self.assertEqual(starts["hot"][-1], "13:00:00")
        self.assertEqual(starts["cycle"][-1], "13:15:20")
        self.assertEqual(starts["final"], ["13:20:20"])
        self.assertEqual(starts["daily"], ["13:30:00"])

    def test_weekend_is_idle(self):
        self.assertEqual(simulate(date(2026, 12, 5), worker.Settings(orb=True, day_plan=True)), {})


class DayPlanOffTests(unittest.TestCase):
    """With DAY_PLAN=0 nothing new reaches Supabase: no session_bars rows and no day-plan calls."""

    def setUp(self):
        self.calls: list[tuple] = []
        self.patches = [mock.patch.object(worker, "CFG", worker.Settings()),
                        mock.patch.object(worker, "_post", side_effect=lambda *a, **k: self.calls.append(a) or '{"ok":true}')]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()

    def test_push_holds_back_new_kinds(self):
        rows = [{"kind": "session_bars", "trading_day": "2026-12-01", "symbol": "SPY", "payload": {}},
                {"kind": "heartbeat", "trading_day": "2026-12-01", "symbol": None, "payload": {}}]
        self.assertTrue(asyncio.run(worker.push(rows)))
        self.assertEqual(len(self.calls), 1)
        self.assertEqual([r["kind"] for r in self.calls[0][0]], ["heartbeat"])

    def test_day_plan_function_is_never_called(self):
        self.assertIsNone(asyncio.run(worker.day_plan("live", ["SPY"])))
        self.assertEqual(self.calls, [])

    def test_after_scan_sends_the_close_alert(self):
        asyncio.run(worker.after_scan_message())
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.calls[0][1:], ("scan-alert", {"mode": "close"}))

    def test_heartbeat_v2_keeps_the_v1_fields(self):
        day = date(2026, 12, 1)
        d = worker.new_day(day, calendar(), at(day, "10:00:00"), day_plan_on=False)
        p = worker.heartbeat_row(True, d, at(day, "10:00:00"))["payload"]
        self.assertEqual((p["v"], p["connected"], p["phase"], p["day_plan"], p["focus"]), (2, True, "open", False, {}))
        for k in ("at", "lag_s", "delayed", "stale", "budget", "jobs", "errors", "calendar"):
            self.assertIn(k, p)


class DayPlanOnTests(unittest.TestCase):
    def test_after_scan_falls_back_to_the_close_alert(self):
        calls = []

        def post(rows=None, function="ingest", body=None):
            calls.append((function, body))
            if function == "day-plan":
                raise OSError("not deployed")
            return '{"ok":true}'

        with mock.patch.object(worker, "CFG", worker.Settings(day_plan=True)), mock.patch.object(worker, "_post", post):
            asyncio.run(worker.after_scan_message())
        self.assertEqual([c[0] for c in calls], ["day-plan", "scan-alert"])
        self.assertEqual(calls[0][1], {"mode": "preopen", "send": True})

    def test_watch_hints(self):
        day = date(2026, 12, 1)
        now = at(day, "10:05:20")
        d = worker.new_day(day, calendar(), now, day_plan_on=False)
        d.plan = ["SPY", "ABC"]
        d.focus.set("OLD", 10, now, worker.ENGINE_TTL, "engine")
        n = worker.apply_watch(d, [{"s": "ABC", "every": 10}, {"s": "XYZ", "every": 5}, {"s": "OLD", "every": 0},
                                   {"s": "bad symbol!", "every": 5}, "junk"], now)
        self.assertEqual(n, 3)
        self.assertEqual(d.focus.active(now), {"ABC": 10, "XYZ": 5})
        self.assertEqual(worker.priority(d, "ABC"), worker.P1)
        self.assertEqual(worker.priority(d, "XYZ"), worker.P2)
        self.assertFalse(d.focus.active(now + timedelta(minutes=31)))

    def test_plan_symbols_fallback(self):
        with tempfile.TemporaryDirectory() as tmp, \
                mock.patch.object(worker, "NEXT_FILE", os.path.join(tmp, "next.json")), \
                mock.patch.object(worker, "MOVERS_FILE", os.path.join(tmp, "movers.json")):
            syms = worker.plan_symbols(date(2026, 12, 2))
            self.assertEqual([s for s, _ in syms][:3], ["SPY", "QQQ", "IWM"])
            self.assertTrue(worker.save_next_symbols({"ok": True, "nextDay": "2026-12-02", "keep": ["def"],
                                                      "symbols": [{"s": "abc", "every": 5}, {"s": "SPY", "every": 10}]}))
            self.assertEqual(worker.plan_symbols(date(2026, 12, 2)), [("SPY", 10), ("ABC", 5)])
            self.assertEqual(worker.load_keep(date(2026, 12, 2)), ["DEF"])
            self.assertEqual(worker.plan_symbols(date(2026, 12, 3))[:3], [("SPY", 10), ("QQQ", 10), ("IWM", 10)])


# --------------------------------------------------------------------------- review fixes (worker-d1-fix)

DAY = date(2026, 12, 1)


def m5(day: date, until: str, close: float = 100.0, high: float | None = None, low: float | None = None) -> list[Bar]:
    """5-minute bars from 09:30 up to and including the bar starting at `until`."""
    out, t = [], at(day, "09:30:00")
    end = at(day, until + ":00")
    while t <= end:
        out.append(Bar(t, close, high or close, low or close, close, 1000.0))
        t += timedelta(minutes=5)
    return out


def fetched(day: date, until: str, **kw) -> tuple[list[Bar], datetime]:
    """Bars up to `until` (the newest one forming), fetched one minute after it started (aware ET)."""
    bars = m5(day, until, **kw)
    return bars, (bars[-1].time + timedelta(minutes=1)).replace(tzinfo=worker.ET)


class FakeHist:
    """Stands in for worker.hist: bars for every symbol except those in `refuse` (no request slot: None)."""

    def __init__(self, until: str = "10:10", refuse: set[str] | None = None, **kw) -> None:
        self.until, self.refuse, self.kw = until, set(refuse or ()), kw
        self.calls: list[tuple[str, str, int, float | None]] = []

    async def __call__(self, ib, contract, duration, bar_size="5 mins", prio=worker.P1, max_wait=None):
        self.calls.append((contract.symbol, duration, prio, max_wait))
        if contract.symbol in self.refuse:
            return None
        return fetched(DAY, self.until, **self.kw)


def run(coro):
    return asyncio.run(coro)


class ReviewFixTests(unittest.TestCase):
    def setUp(self):
        self.push = mock.AsyncMock(return_value=True)
        self.alert = mock.AsyncMock(return_value=True)
        self.patches = [mock.patch.object(worker, "CFG", worker.Settings()),
                        mock.patch.object(worker, "push", self.push),
                        mock.patch.object(worker, "alert", self.alert),
                        mock.patch.object(worker, "wall_et", lambda: at(DAY, "10:20:00").replace(tzinfo=worker.ET))]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()

    def day(self, now: str = "10:00:00") -> worker.Day:
        return worker.new_day(DAY, calendar(), at(DAY, now), day_plan_on=False)

    # 1, 2: the "open" message waits for every symbol, and missing ones are retried

    def test_opening_retries_missing_symbols_before_the_open_message(self):
        d = self.day()
        d.held["SPY"] = (m5(DAY, "10:10"), at(DAY, "10:11:00"))  # the 09:55 bar is complete
        fake = FakeHist(refuse={"CCC"})
        with mock.patch.object(worker, "load_daily_symbols", return_value=["AAA", "BBB", "CCC", "SPY"]), \
                mock.patch.object(worker, "hist", fake):
            run(worker.job_opening(None, d, at(DAY, "10:16:00")))
            self.assertNotIn("opening", d.done)
            self.alert.assert_not_called()
            self.assertEqual({r["symbol"] for r in self.push.call_args.args[0]}, {"SPY", "AAA", "BBB"})
            fake.refuse.clear()
            run(worker.job_opening(None, d, at(DAY, "10:21:00")))
        self.assertIn("opening", d.done)
        self.alert.assert_called_once_with("open")
        self.assertEqual([r["symbol"] for r in self.push.call_args.args[0]], ["CCC"])  # only the missing one
        self.assertEqual([c[0] for c in fake.calls], ["AAA", "BBB", "CCC", "CCC"])     # SPY from the held bars
        self.assertTrue(all(c[2:] == (worker.PB, worker.BATCH_WAIT) for c in fake.calls))  # PB (batch) in both modes

    def test_opening_sends_on_the_last_try_even_with_symbols_missing(self):
        d = self.day()
        d.held["SPY"] = (m5(DAY, "10:10"), at(DAY, "10:11:00"))
        with mock.patch.object(worker, "load_daily_symbols", return_value=["AAA", "CCC"]), \
                mock.patch.object(worker, "hist", FakeHist(refuse={"CCC"})):
            run(worker.job_opening(None, d, at(DAY, "11:26:00")))
        self.assertIn("opening", d.done)
        self.alert.assert_called_once_with("open")

    def test_a_long_opening_try_that_ends_after_its_window_still_sends_the_open_message(self):
        """A try that starts at 11:15 is not the last by its start, but it can wait up to BATCH_WAIT and end after 11:30,
        when no try follows: "last" is judged when it ends."""
        d = self.day()
        clock = {"t": at(DAY, "11:15:00").replace(tzinfo=worker.ET)}

        async def slow_run(ib, d, symbols):
            clock["t"] += timedelta(minutes=15, seconds=20)  # the last requests waited for their slot, then gave up
            d.opening_rows["AAA"] = {"kind": "opening_bars", "trading_day": DAY.isoformat(), "symbol": "AAA", "payload": {}}
            return ["CCC"]

        with mock.patch.object(worker, "load_daily_symbols", return_value=["AAA", "CCC"]), \
                mock.patch.object(worker, "opening_ready", mock.AsyncMock(return_value=True)), \
                mock.patch.object(worker, "run_opening", slow_run), mock.patch.object(worker, "wall_et", lambda: clock["t"]):
            run(worker.job_opening(None, d, at(DAY, "11:15:00")))
        self.assertIn("opening", d.done)
        self.alert.assert_called_once_with("open")

    def test_an_older_fetch_never_replaces_newer_bars(self):
        """The opening batch fetched AAA at 10:16 but pushes only when its last request is done; the cycle fetched AAA
        again at 10:21 meanwhile. The batch's older bars must not go back over the cycle's."""
        d = self.day()
        d.held["AAA"] = (m5(DAY, "10:20"), at(DAY, "10:21:00"))
        old = fetched(DAY, "10:15")
        new = fetched(DAY, "10:25")
        self.assertEqual(worker.rows_from(d, {"AAA": old}), [])
        self.assertEqual(d.held["AAA"][1], at(DAY, "10:21:00"))
        self.assertEqual([r["symbol"] for r in worker.rows_from(d, {"AAA": new, "BBB": old})], ["AAA", "BBB"])
        self.assertEqual(d.held["AAA"][1], at(DAY, "10:26:00"))

    def test_hot_uses_the_last_cycles_bars(self):
        """At 15 minutes a cycle, hot takes bars up to 17 minutes old instead of asking again."""
        d = self.day()
        d.prev_close["AAA"] = (10.0, None)
        d.held["AAA"] = (m5(DAY, "10:20"), at(DAY, "10:21:00"))
        self.assertIsNotNone(worker.held_item(d, "AAA", at(DAY, "10:37:00")))
        self.assertIsNone(worker.held_item(d, "AAA", at(DAY, "10:39:00")))

    def test_the_cycle_puts_the_plan_symbols_first_in_line(self):
        """SPY, then the plan symbols, then the gap candidates (all P1), then the rest: the plan symbols are first in the
        pacer's line, so they get the plan's share of slots first."""
        d = self.day()
        now = at(DAY, "10:20:20")
        d.plan = ["ZZZ", "MMM"]
        for s, src in [("AAA", "gap"), ("ZZZ", "plan"), ("MMM", "plan"), ("BBB", "mover")]:
            d.focus.set(s, 10, now, timedelta(hours=1), src)
        fake = FakeHist()
        with mock.patch.object(worker, "hist", fake), mock.patch.object(worker, "live_call", mock.AsyncMock()):
            run(worker.job_cycle(None, d, now))
        self.assertEqual([(c[0], c[2]) for c in fake.calls],
                         [("SPY", worker.P1), ("ZZZ", worker.P1), ("MMM", worker.P1), ("AAA", worker.P1), ("BBB", worker.P2)])

    def test_orb_is_a_batch_with_a_wait_inside_its_job(self):
        """ORB is PB (it never takes the plan's share) with ORB_WAIT, so its 40 requests end inside the 8-minute job
        timeout: a candidate without a slot is skipped, the others are still evaluated."""
        cands = [(worker.stock(s), ["HOT_BY_VOLUME"]) for s in ("AAA", "BBB", "CCC")]
        fake = FakeHist(refuse={"CCC"})
        with mock.patch.object(worker, "scan_many", mock.AsyncMock(return_value=cands)), mock.patch.object(worker, "hist", fake):
            run(worker.run_orb(None, DAY))
        self.assertEqual(sorted(fake.calls), [(s, "15 D", worker.PB, worker.ORB_WAIT) for s in ("AAA", "BBB", "CCC")])
        self.assertLess(worker.ORB_WAIT + worker.HIST_TIMEOUT, worker.JOB_TIMEOUT)

    def test_hot_and_discovery_give_way_to_the_opening_bars(self):
        cfg = worker.Settings(day_plan=True, cycle_min=5)  # hot and discovery every 10 minutes
        d = self.day()
        d.done.add("gap")
        d.clock.as_of = at(DAY, "10:05:00")
        d.last_try["hot"] = d.last_try["discovery"] = at(DAY, "10:10:00")
        opening_busy = lambda name: name == "opening"  # noqa: E731
        due = worker.due_jobs(at(DAY, "10:20:00"), d, cfg, opening_busy)
        self.assertNotIn("hot", due)
        self.assertNotIn("discovery", due)
        due = worker.due_jobs(at(DAY, "10:30:00"), d, cfg, opening_busy)  # at most one run skipped
        self.assertIn("hot", due)
        d.done.add("opening")
        self.assertIn("hot", worker.due_jobs(at(DAY, "10:20:00"), d, cfg))

    # 3: the after-close scan

    def test_after_close_scan_fetch_order_and_movers_cap(self):
        found = [(worker.stock(f"T{i}"), ["TOP_PERC_GAIN"]) for i in range(3)]
        gl = [(worker.stock("G1"), ["TOP_PERC_GAIN_10"])]
        recent = ["T1"] + [f"M{i}" for i in range(60)]
        with mock.patch.object(worker, "scan_many", mock.AsyncMock(side_effect=[found, gl])), \
                mock.patch.object(worker, "load_movers", return_value=recent):
            scan = run(worker.new_daily_scan(None, DAY, ["KP"]))
        self.assertEqual(scan.order[:5], ["QQQ", "SPY", "IWM", "KP", "T0"])
        self.assertEqual(scan.order[-1], f"M{worker.MOVERS_CAP - 1}")
        self.assertEqual(sum(1 for s in scan.order if s.startswith("M")), worker.MOVERS_CAP)
        self.assertIn("RECENT_MOVER", scan.pool["T1"][1])  # a mover already in the scan keeps its tag

    def test_after_close_scan_retries_missing_symbols_and_index_etfs(self):
        d = self.day("16:30:00")
        pool = {s: (worker.stock(s), [src]) for s, src in [("QQQ", "INDEX"), ("SPY", "INDEX"), ("AAA", "TOP_PERC_GAIN")]}
        d.scan = worker.DailyScan(pool, ["QQQ", "SPY", "AAA"])
        year = [["2026-11-30", 1, 1, 1, 1, 1]] * 30
        replies = {"QQQ": [None, year], "SPY": [[], year], "AAA": [year]}  # QQQ: no slot; SPY: no bars at first
        calls = []

        async def bars_daily(ib, c, prio=worker.P1, max_wait=None, duration="1 Y"):
            calls.append((c.symbol, prio, max_wait))
            return replies[c.symbol].pop(0)

        msg = mock.AsyncMock()
        with mock.patch.object(worker, "bars_daily", bars_daily), mock.patch.object(worker, "after_scan_message", msg), \
                mock.patch.object(worker, "daily_scan_rows", lambda today, scan: [{"symbol": s} for s in scan.bars]):
            run(worker.job_daily(None, d, at(DAY, "16:30:00")))
            self.push.assert_not_called()
            msg.assert_not_called()
            run(worker.job_daily(None, d, at(DAY, "16:40:00")))
        self.assertEqual([c[0] for c in calls], ["QQQ", "SPY", "AAA", "QQQ", "SPY"])
        self.assertTrue(all(c[1:] == (worker.P1, worker.SCAN_WAIT) for c in calls))  # P1: the scan is no batch (PB)
        self.assertEqual(sorted(r["symbol"] for r in self.push.call_args.args[0]), ["AAA", "QQQ", "SPY"])
        self.assertIn("daily", d.done)
        msg.assert_called_once()

    # 4: the SPY probe's bars are reused

    def test_spy_probe_bars_serve_the_opening_bars(self):
        d = self.day()
        fake = FakeHist()
        with mock.patch.object(worker, "hist", fake), \
                mock.patch.object(worker, "load_daily_symbols", return_value=["AAA", "SPY"]):
            self.assertTrue(run(worker.opening_ready(None, d)))
            self.assertEqual(worker.opening_symbols(d)[0], "SPY")
            self.assertEqual(run(worker.run_opening(None, d, ["SPY", "AAA"])), [])
        self.assertEqual([c[0] for c in fake.calls], ["SPY", "AAA"])  # no second SPY request
        self.assertIsNotNone(d.opening_rows["SPY"])

    # 5: discovery does not keep re-picking 7-8% names

    def test_discovery_moves_on_from_names_that_pass_7_but_not_8_percent(self):
        d = self.day()
        names = ["A", "B", "C", "D"]
        for s in names:
            d.daily[s] = []
            d.prev_close[s] = (100.0, "daily")
        found = [(worker.stock(s), ["TOP_PERC_GAIN_10"]) for s in names]
        fake = FakeHist(close=107.5, high=107.6, low=99.5)  # passes 7%, not a ±8% mover
        with mock.patch.object(worker, "CFG", worker.Settings(day_plan=True)), \
                mock.patch.object(worker, "scan_many", mock.AsyncMock(return_value=found)), \
                mock.patch.object(worker, "hist", fake):
            run(worker.job_discovery(None, d, at(DAY, "10:00:00")))
            self.assertEqual([c[0] for c in fake.calls], ["A", "B", "C"])
            run(worker.job_discovery(None, d, at(DAY, "10:10:00")))
        self.assertEqual([c[0] for c in fake.calls][3:], ["D"])
        self.assertFalse(d.focus.hints)

    def test_discovery_counts_names_without_a_slot_apart(self):
        d = self.day()
        d.daily["A"], d.prev_close["A"] = [], (100.0, "daily")
        scan = mock.AsyncMock(return_value=[(worker.stock("A"), ["TOP_PERC_GAIN_10"])])
        with mock.patch.object(worker, "scan_many", scan), mock.patch.object(worker, "hist", FakeHist(refuse={"A"})), \
                self.assertLogs("worker", "INFO") as logs:
            run(worker.job_discovery(None, d, at(DAY, "10:00:00")))
        self.assertNotIn("A", d.checked)  # checked on a later run
        self.assertTrue(any("0 checked, 1 without a request slot" in m for m in logs.output))

    # 6: symbol lists are cut by importance

    def test_live_and_eod_lists_keep_spy_and_every_plan_symbol(self):
        now = at(DAY, "15:00:00")
        d = self.day()
        d.plan = ["SPY", "ZZZ", "YYY"]
        for s in d.plan:
            d.focus.set(s, 10, now, worker.PIN_TTL, "plan")
        for i in range(30):
            d.focus.set(f"AG{i:02d}", 5, now, worker.ENGINE_TTL, "gap")
            d.focus.set(f"AM{i:02d}", 5, now, worker.MOVER_TTL, "mover")
        r = worker.ranked(d, d.focus.active(now))
        self.assertEqual(r[:3], ["SPY", "ZZZ", "YYY"])
        self.assertTrue(all(s.startswith("AG") for s in r[3:33]))
        eod = worker.eod_symbols(d, now)
        self.assertEqual(len(eod), worker.LIVE_SYMBOLS)
        self.assertTrue({"SPY", "ZZZ", "YYY"} <= set(eod))

    # 7: reconnects back off

    def test_reconnect_backs_off_and_logs_once_per_streak(self):
        b = worker.Backoff()
        delays, logged = [], []
        for i in range(7):
            logged.append(b.failed(i * 1000.0, "refused"))
            delays.append(b.delay_s)
        self.assertEqual(delays, [30, 60, 60, 60, 60, 60, 60])
        self.assertEqual(logged, [True] + [False] * 6)
        self.assertTrue(b.failed(7000.0, "timeout"))  # a different error is worth a line
        self.assertFalse(b.due(7000.0 + 59))
        self.assertEqual(b.succeeded(), 8)
        self.assertTrue(b.due(0.0))

    def test_ensure_connected_waits_between_attempts(self):
        ib = mock.Mock()
        ib.isConnected.return_value = False
        ib.connectAsync = mock.AsyncMock(side_effect=ConnectionRefusedError("refused"))
        b = worker.Backoff()

        async def ticks():
            for _ in range(5):  # five ticks in a row (the loop's 5 s, compressed)
                await worker.ensure_connected(ib, b)

        run(ticks())
        self.assertEqual(ib.connectAsync.await_count, 1)
        self.assertTrue(ib.connectAsync.call_args.kwargs["readonly"])

    def test_not_paper_accepts_paper_ids_only(self):
        self.assertEqual(worker.not_paper(["DU1234567"]), "")
        self.assertEqual(worker.not_paper(["DF1234567", "DU7654321", ""]), "")
        self.assertIn("live account (U1***67)", worker.not_paper(["U1234567"]))
        self.assertIn("live account", worker.not_paper(["DU1234567", "U7654321"]))  # one live account is enough
        self.assertIn("no account", worker.not_paper([]))
        self.assertNotIn("1234567", worker.not_paper(["U1234567"]))  # the full id never reaches the log

    def test_allowed_accounts_reads_a_comma_list(self):
        self.assertEqual(worker.allowed_accounts({}), frozenset())
        self.assertEqual(worker.allowed_accounts({"WORKER_ALLOWED_ACCOUNTS": "  "}), frozenset())
        self.assertEqual(worker.allowed_accounts({"WORKER_ALLOWED_ACCOUNTS": " u1234567, ,F7654321 "}),
                         frozenset({"U1234567", "F7654321"}))

    def test_not_paper_accepts_a_listed_live_account(self):
        allowed = frozenset({"U1234567"})
        self.assertEqual(worker.not_paper(["U1234567"], allowed), "")
        self.assertEqual(worker.not_paper([" u1234567 "], allowed), "")  # TWS spelling does not matter
        self.assertEqual(worker.not_paper(["DU1234567"], allowed), "")  # paper keeps working with a list
        self.assertEqual(worker.not_paper([], allowed), worker.not_paper([]))  # no account is still refused
        refused = worker.not_paper(["U1234567", "U7654321"], allowed)  # every live account must be listed
        self.assertIn("U7***21", refused)
        self.assertNotIn("U1***67", refused)
        self.assertIn("WORKER_ALLOWED_ACCOUNTS", refused)
        self.assertNotIn("7654321", refused)
        self.assertIn("live account", worker.not_paper(["U1234567"], frozenset({"U12345"})))  # exact ids only

    def test_not_paper_without_a_list_refuses_every_live_account(self):
        for acct in ("U1234567", "F1234567", "I1234567"):
            self.assertIn("live account", worker.not_paper([acct]))
            self.assertIn("live account", worker.not_paper([acct], frozenset()))

    def connected_ib(self, accounts):
        ib = mock.Mock()
        ib.isConnected.return_value = False
        ib.connectAsync = mock.AsyncMock()
        ib.client.getAccounts.return_value = accounts
        return ib

    def test_ensure_connected_refuses_a_live_session(self):
        ib, b = self.connected_ib(["U1234567"]), worker.Backoff()
        self.addCleanup(worker.LINK.update, ok=worker.LINK["ok"])
        worker.LINK["ok"] = False
        with self.assertLogs("worker", "ERROR") as logs:
            self.assertFalse(run(worker.ensure_connected(ib, b)))
        ib.disconnect.assert_called_once()
        self.assertFalse(worker.LINK["ok"])
        self.assertIn("paper only", logs.output[0])
        self.assertEqual(b.failures, 1)

    def test_ensure_connected_refuses_an_unlisted_live_session_with_a_list(self):
        ib, b = self.connected_ib(["U7654321"]), worker.Backoff()
        self.addCleanup(worker.LIVE.update, why=worker.LIVE["why"])
        with mock.patch.object(worker, "ALLOWED_ACCOUNTS", frozenset({"U1234567"})), \
                self.assertLogs("worker", "ERROR") as logs:
            self.assertFalse(run(worker.ensure_connected(ib, b)))
        ib.disconnect.assert_called_once()
        self.assertTrue(worker.LIVE["why"])
        self.assertNotIn("7654321", "\n".join(logs.output))

    def test_ensure_connected_keeps_a_listed_live_session_read_only(self):
        ib = self.connected_ib(["U1234567"])
        self.addCleanup(worker.LIVE.update, why=worker.LIVE["why"])
        self.addCleanup(worker.LINK.update, ok=worker.LINK["ok"])
        worker.LIVE["why"] = "refused before"
        with mock.patch.object(worker, "ALLOWED_ACCOUNTS", frozenset({"U1234567"})), \
                self.assertLogs("worker", "INFO") as logs:
            self.assertTrue(run(worker.ensure_connected(ib, worker.Backoff())))
        ib.disconnect.assert_not_called()
        self.assertIs(ib.connectAsync.call_args.kwargs["readonly"], True)
        self.assertEqual(worker.LIVE["why"], "")
        out = "\n".join(logs.output)
        self.assertIn("live account U1***67", out)
        self.assertNotIn("1234567", out)  # the full id never reaches the log

    def test_ensure_connected_always_asks_for_read_only(self):
        self.addCleanup(worker.LIVE.update, why=worker.LIVE["why"])
        self.addCleanup(worker.LINK.update, ok=worker.LINK["ok"])
        for accounts in (["DU1234567"], ["U1234567"]):
            ib = self.connected_ib(accounts)
            with mock.patch.object(worker, "ALLOWED_ACCOUNTS", frozenset({"U1234567"})):
                run(worker.ensure_connected(ib, worker.Backoff()))
            self.assertIs(ib.connectAsync.call_args.kwargs["readonly"], True)

    def test_ensure_connected_skips_ib_async_account_sync(self):
        from ib_async.ib import StartupFetch
        ib = self.connected_ib(["DU1234567"])
        self.addCleanup(worker.LINK.update, ok=worker.LINK["ok"])
        run(worker.ensure_connected(ib, worker.Backoff()))
        fetch = ib.connectAsync.call_args.kwargs["fetchFields"]
        self.assertEqual(fetch, StartupFetch(0))  # no account updates, executions or orders at connect
        self.assertFalse(fetch & (StartupFetch.ACCOUNT_UPDATES | StartupFetch.SUB_ACCOUNT_UPDATES |
                                  StartupFetch.EXECUTIONS | StartupFetch.ORDERS_OPEN | StartupFetch.ORDERS_COMPLETE))

    def test_ib_async_logs_nothing_below_warning(self):
        # ib_async logs positions, portfolio rows and executions (with the full account id) at INFO.
        for name in ("ib_async", "ib_async.wrapper", "ib_async.client", "ib_async.ib"):
            self.assertFalse(logging.getLogger(name).isEnabledFor(logging.INFO), name)
        worker.quiet_ib_async()
        self.assertGreater(logging.getLogger("ib_async").getEffectiveLevel(), logging.INFO)

    def test_position_lines_never_reach_the_log(self):
        with self.assertLogs(level="INFO") as logs:
            logging.getLogger("worker").info("marker")
            logging.getLogger("ib_async.wrapper").info("position: Position(account='U1234567', ...)")
            logging.getLogger("ib_async.wrapper").info("updatePortfolio: PortfolioItem(account='U1234567')")
        self.assertNotIn("U1234567", "\n".join(logs.output))

    def test_ensure_connected_keeps_a_paper_session(self):
        ib = self.connected_ib(["DU1234567"])
        self.assertTrue(run(worker.ensure_connected(ib, worker.Backoff())))
        ib.disconnect.assert_not_called()

    # 8: hot reuses bars the cycle holds

    def test_hot_snapshot_reuses_fresh_held_bars(self):
        d = self.day()
        now = at(DAY, "10:20:00")
        d.held["HELD"] = (m5(DAY, "10:00", close=110.0), now - timedelta(minutes=4))
        d.prev_close["HELD"] = (100.0, "daily")
        d.held["OLD"] = (m5(DAY, "10:00"), now - timedelta(minutes=30))
        d.prev_close["OLD"] = (100.0, "daily")
        hot = [(worker.stock(s), ["TOP_PERC_GAIN"]) for s in ("HELD", "OLD")]
        fake = FakeHist()
        with mock.patch.object(worker, "scan_many", mock.AsyncMock(return_value=hot)), mock.patch.object(worker, "hist", fake):
            out = run(worker.run_hot(None, d))
        self.assertEqual([c[0] for c in fake.calls], ["OLD"])
        self.assertTrue(all(c[2] == worker.P2 for c in fake.calls))
        item = next(i for i in out[0]["payload"]["items"] if i["symbol"] == "HELD")
        self.assertEqual(item["change_pct"], 10.0)

    # 9: the gap scanners run again while they found nothing

    def test_gap_scanners_run_again_while_empty(self):
        d = self.day("09:35:20")
        gaps = mock.AsyncMock(side_effect=[[], [(worker.stock("GAPX"), ["HIGH_OPEN_GAP"])]])
        not_ready = mock.AsyncMock(return_value=fetched(DAY, "09:30"))
        with mock.patch.object(worker, "gap_candidates", gaps), mock.patch.object(worker, "spy_probe", not_ready):
            for t in ("09:35:20", "09:36:20", "09:37:20"):
                run(worker.job_gap(None, d, at(DAY, t)))
        self.assertEqual(gaps.await_count, 2)
        self.assertEqual(d.gap, ["GAPX"])
        self.assertNotIn("gap", d.done)

    # 10: one evening message

    def test_preopen_reply_without_next_symbols_sends_no_close_message(self):
        calls = []

        def post(rows=None, function="ingest", body=None):
            calls.append(function)
            return '{"ok":true}'  # no nextDay: nothing to save

        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(worker, "CFG", worker.Settings(day_plan=True)), \
                mock.patch.object(worker, "_post", post), mock.patch.object(worker, "NEXT_FILE", os.path.join(tmp, "n.json")):
            run(worker.after_scan_message())
        self.assertEqual(calls, ["day-plan"])
        self.alert.assert_not_called()

    # 11: the final sweep retries before eod

    def test_final_sweep_retries_missing_symbols_before_eod(self):
        d = self.day("16:20:20")
        d.plan = ["SPY", "LATE"]
        fake = FakeHist(until="15:55", refuse={"LATE"})
        live = mock.AsyncMock()
        final_at = d.times.final_at
        with mock.patch.object(worker, "hist", fake), mock.patch.object(worker, "live_call", live):
            run(worker.job_final(None, d, final_at))
            live.assert_not_called()
            self.assertNotIn("final", d.done)
            fake.refuse.clear()
            run(worker.job_final(None, d, final_at + timedelta(minutes=5)))
        self.assertEqual([c[0] for c in fake.calls], ["SPY", "LATE", "LATE"])
        self.assertTrue(all(c[2] == worker.P0 for c in fake.calls))
        live.assert_awaited_once()
        self.assertEqual(live.call_args.args[1:3], ("eod", ["SPY", "LATE"]))
        self.assertIn("final", d.done)

    def test_final_sweep_goes_to_eod_on_its_last_try(self):
        d = self.day("16:20:20")
        d.plan = ["SPY", "LATE"]
        live = mock.AsyncMock()
        last = d.times.final_at + worker.FINAL_WINDOW - timedelta(minutes=5)
        with mock.patch.object(worker, "hist", FakeHist(until="15:55", refuse={"LATE"})), \
                mock.patch.object(worker, "live_call", live):
            run(worker.job_final(None, d, last))
        live.assert_awaited_once()
        self.assertIn("final", d.done)



REAL_SLEEP = asyncio.sleep  # setUp replaces asyncio.sleep
BLOCKED = "Historical Market Data Service error message:Trading TWS session is connected from a different IP address"


class FakeIB:
    """reqHistoricalDataAsync answers `bars`; while `refuse`, it reports error 162 (another login) and brings none."""

    def __init__(self, bars: list[Bar], refuse: bool = False) -> None:
        self.bars, self.refuse, self.requests = bars, refuse, []

    def isConnected(self) -> bool:
        return True

    async def reqHistoricalDataAsync(self, contract, **kw):
        self.requests.append(contract.symbol)
        if self.refuse:
            worker.on_ib_error(1, 162, BLOCKED, contract)
            return []
        return [mock.Mock(date=b.time, open=b.open, high=b.high, low=b.low, close=b.close, volume=b.volume) for b in self.bars]


class BlockedDataTests(unittest.TestCase):
    """The live account is open on another device: IBKR refuses the data while TWS stays connected."""

    def setUp(self):
        self.now = "10:20:00"
        self.push = mock.AsyncMock(return_value=True)
        self.alert = mock.AsyncMock(return_value=True)
        self.patches = [mock.patch.object(worker, "CFG", worker.Settings()),
                        mock.patch.object(worker, "push", self.push), mock.patch.object(worker, "alert", self.alert),
                        mock.patch.object(worker, "PACER", worker.Pacer(54)),
                        mock.patch.object(worker, "HIST_SEM", asyncio.Semaphore(3)),
                        mock.patch.object(worker.asyncio, "sleep", mock.AsyncMock()),
                        mock.patch.object(worker, "wall_et", lambda: at(DAY, self.now).replace(tzinfo=worker.ET))]
        for p in self.patches:
            p.start()
        self.clear()

    def tearDown(self):
        self.clear()
        for p in self.patches:
            p.stop()

    def clear(self):
        worker.BLOCK.update(on=False, since=None, tries=0, cleared=None, in_busy=False)
        worker.LINK["ok"] = True

    def day(self) -> worker.Day:
        return worker.new_day(DAY, calendar(), at(DAY, self.now), day_plan_on=False)

    def test_only_another_login_counts_as_blocked(self):
        self.assertTrue(worker.is_block_error(162, BLOCKED))
        self.assertTrue(worker.is_block_error(10197, "No market data during competing live session"))
        for code, msg in ((162, "HMDS query returned no data"), (162, "pacing violation"), (366, BLOCKED), (1100, "lost")):
            self.assertFalse(worker.is_block_error(code, msg))

    def test_a_refused_request_is_fetched_later_not_stored_as_empty(self):
        ib = FakeIB(m5(DAY, "10:10"), refuse=True)
        self.assertIsNone(run(worker.hist(ib, worker.stock("AAPL"), "1 D")))
        self.assertTrue(worker.BLOCK["on"])
        self.assertFalse(worker.usable(ib))
        # further requests never reach IBKR and take no slot
        used = worker.PACER.used()
        self.assertIsNone(run(worker.hist(ib, worker.stock("MSFT"), "1 D")))
        self.assertEqual((ib.requests, worker.PACER.used()), (["AAPL"], used))

    def test_the_probe_clears_the_block_only_when_bars_arrive(self):
        ib = FakeIB(m5(DAY, "10:10"), refuse=True)
        run(worker.hist(ib, worker.stock("AAPL"), "1 D"))
        worker.PACER = worker.Pacer(54)
        run(worker.job_probe(ib))
        self.assertTrue(worker.BLOCK["on"])
        worker.PACER = worker.Pacer(54)
        ib.refuse = False
        run(worker.job_probe(ib))
        self.assertFalse(worker.BLOCK["on"])
        self.assertTrue(worker.usable(ib))

    def test_the_heartbeat_reports_it(self):
        worker.on_ib_error(1, 162, BLOCKED)
        p = worker.heartbeat_row(worker.usable(FakeIB([])), self.day(), at(DAY, self.now))["payload"]
        self.assertEqual((p["connected"], p["blocked"]), (False, True))
        worker.unblock("test")
        p = worker.heartbeat_row(worker.usable(FakeIB([])), self.day(), at(DAY, self.now))["payload"]
        self.assertEqual((p["connected"], p["blocked"]), (True, False))

    def test_the_heartbeat_drops_blocked_when_tws_is_down(self):
        worker.on_ib_error(1, 162, BLOCKED)  # BLOCK stays set: no SPY bars, no new connection
        p = worker.heartbeat_row(False, self.day(), at(DAY, self.now), tws=False)["payload"]
        self.assertEqual((p["connected"], p["blocked"]), (False, False))
        worker.unblock("test")

    def test_the_heartbeat_marks_a_refused_live_session(self):
        ib = mock.Mock()
        ib.isConnected.return_value = False
        ib.connectAsync = mock.AsyncMock()
        ib.client.getAccounts.return_value = ["U1234567"]
        with self.assertLogs("worker", "ERROR"):
            run(worker.ensure_connected(ib, worker.Backoff()))
        p = worker.heartbeat_row(False, self.day(), at(DAY, self.now), tws=False)["payload"]
        self.assertEqual((p["connected"], p["blocked"], p["live_account"]), (False, False, True))
        ib.client.getAccounts.return_value = ["DU1234567"]
        self.assertTrue(run(worker.ensure_connected(ib, worker.Backoff())))
        p = worker.heartbeat_row(True, self.day(), at(DAY, self.now))["payload"]
        self.assertFalse(p["live_account"])

    def test_the_opening_bars_are_caught_up_without_the_open_message(self):
        ib, d = FakeIB(m5(DAY, "10:10"), refuse=True), self.day()
        with mock.patch.object(worker, "load_daily_symbols", return_value=["SPY", "AAPL"]):
            d.held["SPY"] = (m5(DAY, "10:10"), at(DAY, "10:11:00"))
            d.last_try["opening"] = at(DAY, self.now)
            run(worker.job_opening(ib, d, at(DAY, self.now)))
            self.assertNotIn("opening", d.done)
            worker.note_outage(d, at(DAY, "10:25:00"), ok=False)
            worker.give_up(d, at(DAY, "11:31:00"))
            self.assertNotIn("opening", d.done)
            self.now, ib.refuse = "13:00:00", False
            worker.PACER = worker.Pacer(54)  # hours later: no identical-request wait
            worker.unblock("test")
            self.assertIn("opening", worker.due_jobs(at(DAY, self.now), d, worker.CFG))
            run(worker.job_opening(ib, d, at(DAY, self.now)))
        self.assertIn("opening", d.done)
        self.assertEqual(d.opening_pushed, {"SPY", "AAPL"})
        self.alert.assert_not_awaited()

    def test_a_window_that_passed_untried_is_caught_up_until_the_final_sweep(self):
        d = self.day()
        self.assertNotIn("opening", worker.due_jobs(at(DAY, "13:00:00"), d, worker.CFG))
        worker.note_outage(d, at(DAY, "13:00:00"), ok=True)
        self.assertIn("opening", worker.due_jobs(at(DAY, "13:00:00"), d, worker.CFG))
        self.assertNotIn("opening", worker.due_jobs(at(DAY, "16:21:00"), d, worker.CFG))

    def test_an_empty_hot_snapshot_does_not_replace_the_last_one(self):
        worker.on_ib_error(1, 162, BLOCKED)
        with mock.patch.object(worker, "run_hot", mock.AsyncMock(return_value=[{"payload": {"items": []}}])):
            run(worker.job_hot(FakeIB([]), self.day(), at(DAY, self.now)))
        self.push.assert_not_awaited()

    def test_the_scan_list_is_built_again_after_a_block(self):
        d = self.day()
        with mock.patch.object(worker, "scan_many", mock.AsyncMock(return_value=[])), \
                mock.patch.object(worker, "want_types", return_value=None), \
                mock.patch.object(worker, "load_movers", return_value=[]):
            run(worker.job_daily(FakeIB([], refuse=True), d, at(DAY, "16:30:00")))
        self.assertIsNone(d.scan)
        self.assertNotIn("daily", d.done)

    def test_probes_are_rare_outside_the_session(self):
        d = self.day()
        self.assertEqual(worker.probe_every(at(DAY, "12:00:00"), d), timedelta(seconds=60))
        self.assertEqual(worker.probe_every(at(DAY, "03:00:00"), d), timedelta(minutes=15))

    def test_probes_back_off_to_5_minutes(self):
        d = self.day()
        waits = []
        worker.BLOCK["in_busy"] = True  # probes already went out in the busy hours
        for tries in range(8):
            worker.BLOCK["tries"] = tries
            waits.append(worker.probe_every(at(DAY, "12:00:00"), d).total_seconds())
        worker.BLOCK["tries"] = 0
        self.assertEqual(waits, [60, 60, 60, 120, 240, 300, 300, 300])

    def test_probe_tries_count_and_reset(self):
        worker.on_ib_error(1, 162, BLOCKED)
        self.assertEqual(worker.BLOCK["tries"], 0)
        d = self.day()
        worker.note_probe(at(DAY, "12:00:00"), d)
        worker.note_probe(at(DAY, "12:01:00"), d)
        self.assertEqual(worker.BLOCK["tries"], 2)
        worker.unblock("test")
        self.assertEqual(worker.BLOCK["tries"], 0)

    def test_the_first_busy_probe_is_not_held_by_the_evening_count(self):
        """The evening count is still there until the first busy probe resets it: probe_every must not wait for it."""
        d = self.day()
        worker.on_ib_error(1, 162, BLOCKED)
        for t in ("16:50:00", "17:30:00", "18:00:00", "18:30:00", "19:00:00"):
            worker.note_probe(at(DAY, t), d)
        worker.note_probe(at(DAY, "23:00:00"), d)                   # idle: in_busy False, tries kept
        self.assertGreaterEqual(worker.BLOCK["tries"], 3)
        self.assertEqual(worker.probe_every(at(DAY, "09:30:10"), d), timedelta(seconds=60))

    def test_the_main_loop_notes_each_probe(self):
        with open(os.path.join(HERE, "worker.py")) as fh:
            self.assertIn("note_probe(now, d)\n                jobs.start(\"probe\", job_probe(ib)", fh.read())

    def test_idle_probes_do_not_count_and_the_session_starts_fresh(self):
        """A block from the evening: the night's probes leave the backoff alone, so the open probes every minute."""
        d = self.day()
        worker.on_ib_error(1, 162, BLOCKED)
        for t in ("16:50:00", "17:30:00", "18:00:00", "18:30:00"):   # evening, still inside the scan window
            worker.note_probe(at(DAY, t), d)
        evening = worker.BLOCK["tries"]
        self.assertGreaterEqual(evening, 3)
        for t in ("20:00:00", "23:00:00"):                          # idle: not counted
            worker.note_probe(at(DAY, t), d)
        self.assertEqual(worker.BLOCK["tries"], evening)
        worker.note_probe(at(DAY, "09:31:00"), d)                   # back in the busy hours: from 1 again
        self.assertEqual(worker.BLOCK["tries"], 1)
        self.assertEqual(worker.probe_every(at(DAY, "09:31:30"), d), timedelta(seconds=60))

    def test_after_the_block_the_cycle_goes_before_the_opening_bars(self):
        cfg = worker.Settings(day_plan=True)
        d = worker.new_day(DAY, calendar(), at(DAY, "10:12:00"), day_plan_on=True)
        d.done.add("gap")
        d.last_slot = worker.slot_at(at(DAY, "10:12:00"), d.times, cfg)  # this slot's cycle already ran (blocked)
        d.last_try["cycle"] = at(DAY, "10:10:20")
        d.last_try["opening"] = at(DAY, "10:00:00")
        with mock.patch.object(worker, "wall_et", lambda: at(DAY, "10:13:30").replace(tzinfo=worker.ET)):
            worker.on_ib_error(1, 162, BLOCKED)
            worker.unblock("SPY bars arrived")
        due = worker.due_jobs(at(DAY, "10:14:00"), d, cfg)
        self.assertIn("cycle", due)                  # a catch-up cycle at once, not at 10:25
        self.assertNotIn("opening", due)             # the opening bars wait for it
        d.last_try["cycle"] = at(DAY, "10:14:00")
        due = worker.due_jobs(at(DAY, "10:14:05"), d, cfg, busy=lambda n: n == "cycle")
        self.assertNotIn("opening", due)
        due = worker.due_jobs(at(DAY, "10:15:00"), d, cfg)
        self.assertIn("opening", due)
        self.assertNotIn("cycle", due)               # one catch-up only

    def catch_up_day(self, cleared: str, gap_tried: str = "09:50:20"):
        d = worker.new_day(DAY, calendar(), at(DAY, "10:12:00"), day_plan_on=True)
        d.done.add("gap")
        d.last_try["gap"] = at(DAY, gap_tried)
        d.last_slot = worker.slot_at(at(DAY, "10:12:00"), d.times, worker.Settings(day_plan=True))
        d.last_try["cycle"] = at(DAY, "10:10:20")
        d.last_try["opening"] = at(DAY, "10:00:00")
        with mock.patch.object(worker, "wall_et", lambda: at(DAY, cleared).replace(tzinfo=worker.ET)):
            worker.on_ib_error(1, 162, BLOCKED)
            worker.unblock("SPY bars arrived")
        return d

    def test_no_catch_up_when_the_gap_job_ran_after_the_block(self):
        """The gap job's success already fetched the plan: no second fetch of up to 24 symbols right after it."""
        d = self.catch_up_day("10:11:00", gap_tried="10:11:30")
        due = worker.due_jobs(at(DAY, "10:14:00"), d, worker.Settings(day_plan=True))
        self.assertNotIn("cycle", due)
        self.assertIn("opening", due)

    def test_no_catch_up_when_cleared_outside_the_cycle_window(self):
        d = self.catch_up_day("09:20:00")
        due = worker.due_jobs(at(DAY, "10:14:00"), d, worker.Settings(day_plan=True))
        self.assertNotIn("cycle", due)
        self.assertIn("opening", due)

    def test_no_catch_up_without_day_plan(self):
        d = self.catch_up_day("10:13:30")
        due = worker.due_jobs(at(DAY, "10:14:00"), d, worker.Settings(day_plan=False))
        self.assertNotIn("cycle", due)
        self.assertIn("opening", due)

    def test_no_catch_up_before_the_gap_job_is_done(self):
        d = self.catch_up_day("10:13:30")
        d.done.discard("gap")
        due = worker.due_jobs(at(DAY, "10:14:00"), d, worker.Settings(day_plan=True))
        self.assertNotIn("cycle", due)
        self.assertIn("opening", due)

    def test_the_main_loop_stops_the_jobs_reports_and_resumes(self):
        """main() itself: a refusal → one heartbeat with blocked, only probes run; bars → a heartbeat, and the jobs go on."""
        ib = FakeIB(m5(DAY, "10:10"), refuse=True)
        ib.errorEvent = mock.MagicMock()
        clock = {"t": at(DAY, "12:00:00")}
        started: list[tuple[str, bool]] = []

        async def hot(ib_, d, now):
            started.append((now.strftime("%H:%M:%S"), worker.BLOCK["on"]))
            await worker.hist(ib_, worker.stock("AAPL"), "1 D")

        async def tick(s=0, *a):
            if s != worker.TICK_S:
                return await REAL_SLEEP(0)
            for _ in range(20):
                await REAL_SLEEP(0)  # let the started jobs finish
            worker.PACER = worker.Pacer(54)
            clock["t"] += timedelta(seconds=30)
            if clock["t"] >= at(DAY, "12:03:00"):
                ib.refuse = False
            if clock["t"] >= at(DAY, "12:25:00"):
                raise KeyboardInterrupt

        with mock.patch.multiple(worker, setup_logging=mock.DEFAULT, require_config=mock.DEFAULT, save_done=mock.DEFAULT,
                                 restore_done=mock.DEFAULT, IB=lambda: ib, LT=mock.Mock(on=False),
                                 wall_et=lambda: clock["t"].replace(tzinfo=worker.ET)), \
                mock.patch.object(worker.NyseCalendar, "load", return_value=calendar()), \
                mock.patch.dict(worker.JOB_FUNCS, {"hot": hot, "opening": mock.AsyncMock()}), \
                mock.patch.object(worker.asyncio, "sleep", tick):
            with self.assertRaises(KeyboardInterrupt):
                asyncio.run(worker.main())
        beats = [(c.args[0][0]["payload"]["at"][11:16], c.args[0][0]["payload"]["connected"], c.args[0][0]["payload"]["blocked"])
                 for c in self.push.await_args_list]
        self.assertEqual([b[1:] for b in beats[:3]], [(True, False), (False, True), (True, False)])
        self.assertEqual(beats[1][0], "12:00")             # reported at the next tick, not 15 minutes later
        # the probe backs off after three tries (60 s, then 2 minutes): back within about two minutes of the data
        self.assertIn(beats[2][0], ("12:03", "12:04", "12:05"))
        self.assertFalse(any(blocked for _, blocked in started))
        self.assertGreaterEqual(len(started), 2)           # the jobs went on afterwards
        self.assertGreaterEqual(ib.requests.count("SPY"), 2)

    def test_the_log_keeps_the_first_refusal_only(self):
        f = worker.BenignIbErrors()
        rec = lambda: logging.LogRecord("ib_async.wrapper", logging.ERROR, __file__, 1, "Error 162, reqId 7: " + BLOCKED, None, None)
        self.assertTrue(f.filter(rec()))
        worker.on_ib_error(7, 162, BLOCKED)
        self.assertFalse(f.filter(rec()))


class BenignIbErrorsTests(unittest.TestCase):
    def rec(self, msg: str) -> logging.LogRecord:
        return logging.LogRecord("ib_async.wrapper", logging.ERROR, __file__, 1, msg, None, None)

    def test_drops_only_the_known_benign_messages(self):
        f = worker.BenignIbErrors()
        self.assertFalse(f.filter(self.rec("Error 162, reqId 331: Historical Market Data Service error message:API scanner subscription cancelled: 331")))
        self.assertFalse(f.filter(self.rec("Error 322, reqId 5: Error processing request.-'ReqAccountSummary(62)' : cause - Maximum number of account summary requests exceeded; desubscribe to previous request first")))
        # a real 162 (no permissions / no data) and other errors still log
        self.assertTrue(f.filter(self.rec("Error 162, reqId 12: Historical Market Data Service error message:HMDS query returned no data")))
        self.assertTrue(f.filter(self.rec("Error 322, reqId 9: Error processing request: something else")))
        self.assertTrue(f.filter(self.rec("Error 1100, reqId -1: Connectivity between IBKR and Trader Workstation has been lost.")))
        self.assertTrue(f.filter(self.rec("worker starting")))


class BackupSourceTests(unittest.TestCase):
    """IBKR gives no data during the session: SPY and the plan symbols come from the backup source (flag, fake only)."""

    def setUp(self):
        self.now = "10:20:30"
        self.push = mock.AsyncMock(return_value=True)
        self.live = mock.AsyncMock()
        self.patches = [mock.patch.object(worker, "CFG", worker.Settings(day_plan=True)),
                        mock.patch.object(worker, "push", self.push), mock.patch.object(worker, "live_call", self.live),
                        mock.patch.object(worker, "wall_et", lambda: at(DAY, self.now).replace(tzinfo=worker.ET))]
        for p in self.patches:
            p.start()
        worker.BACKUP.update(src=None, last_ok=None, symbols=0, failing=False)
        self.addCleanup(worker.BACKUP.update, src=None, last_ok=None, symbols=0, failing=False)

    def tearDown(self):
        for p in self.patches:
            p.stop()

    def day(self) -> worker.Day:
        d = worker.new_day(DAY, calendar(), at(DAY, self.now), day_plan_on=False)
        d.plan = ["AAA", "BBB"]
        return d

    def source(self, **kw) -> backup.FakeSource:
        bars = {s: m5(DAY, "10:10") for s in ("SPY", "AAA", "BBB")}
        return backup.FakeSource(bars, fetched_at=at(DAY, "10:20:30").replace(tzinfo=worker.ET), **kw)

    def test_settings_read_backup_source(self):
        self.assertEqual(worker.settings_from_env({}).backup_source, "")
        self.assertEqual(worker.settings_from_env({"BACKUP_SOURCE": " fake "}).backup_source, "fake")

    def test_backup_rows_are_marked_and_the_plan_is_evaluated(self):
        d, src = self.day(), self.source()
        run(worker.job_backup(src, d, at(DAY, self.now)))
        rows = self.push.call_args.args[0]
        self.assertEqual({r["symbol"] for r in rows}, {"SPY", "AAA", "BBB"})
        self.assertTrue(all(r["kind"] == "session_bars" and r["payload"]["source"] == "backup" for r in rows))
        self.assertEqual(src.calls[0][0][0], "SPY")  # SPY first, then the plan
        self.live.assert_awaited_once()
        self.assertEqual((worker.BACKUP["symbols"], worker.BACKUP["last_ok"] is not None), (3, True))

    def test_ibkr_rows_carry_no_source_field(self):
        # production payloads stay exactly as before
        d = self.day()
        rows = worker.rows_from(d, {"SPY": fetched(DAY, "10:10")})
        self.assertNotIn("source", rows[0]["payload"])

    def test_a_newer_ibkr_fetch_is_not_replaced_by_an_older_backup_fetch(self):
        d = self.day()
        worker.rows_from(d, {"SPY": (m5(DAY, "10:15"), at(DAY, "10:21:00").replace(tzinfo=worker.ET))})
        run(worker.job_backup(self.source(), d, at(DAY, self.now)))  # backup fetched at 10:20:30
        self.assertEqual(d.held["SPY"][0][-1].time, at(DAY, "10:15:00"))
        self.assertNotIn("SPY", {r["symbol"] for r in self.push.call_args.args[0]})

    def test_a_failing_source_logs_once_and_pushes_nothing(self):
        d, src = self.day(), self.source(fail=TimeoutError("slow"))
        with self.assertLogs("worker", "WARNING") as logs:
            run(worker.job_backup(src, d, at(DAY, self.now)))
            run(worker.job_backup(src, d, at(DAY, "10:25:30")))
        self.assertEqual(len([m for m in logs.output if "backup" in m]), 1)
        self.push.assert_not_called()
        self.live.assert_not_called()

    def test_a_failure_then_a_success_clears_failing(self):
        d, src = self.day(), self.source(fail=TimeoutError("slow"))
        with self.assertLogs("worker", "WARNING"):
            run(worker.job_backup(src, d, at(DAY, self.now)))
        self.assertTrue(worker.BACKUP["failing"])
        src.fail = None
        with self.assertLogs("worker", "INFO") as logs:
            run(worker.job_backup(src, d, at(DAY, "10:25:30")))
        self.assertFalse(worker.BACKUP["failing"])
        self.assertTrue(any("answers again" in m for m in logs.output))
        self.assertEqual(worker.BACKUP["symbols"], 3)
        worker.BACKUP["src"] = src
        self.assertFalse(worker.heartbeat_row(False, d, at(DAY, "10:25:30"))["payload"]["backup"]["failing"])
        # a second failure streak is logged again
        src.fail = TimeoutError("slow again")
        with self.assertLogs("worker", "WARNING") as logs:
            run(worker.job_backup(src, d, at(DAY, "10:30:30")))
        self.assertTrue(any("slow again" in m for m in logs.output))

    def test_when_the_backup_is_due(self):
        d, src = self.day(), self.source()
        now = at(DAY, self.now)
        self.assertTrue(worker.backup_due(now, d, src, usable_now=False))
        self.assertFalse(worker.backup_due(now, d, None, usable_now=False))      # no source configured
        self.assertFalse(worker.backup_due(now, d, src, usable_now=True))        # IBKR gives data
        self.assertFalse(worker.backup_due(at(DAY, "09:00:00"), d, src, usable_now=False))  # before the open
        self.assertFalse(worker.backup_due(at(DAY, "17:00:00"), d, src, usable_now=False))  # after the cycle window
        self.assertFalse(worker.backup_due(now, d, src, usable_now=False, busy=lambda n: n == "backup"))
        with mock.patch.object(worker, "CFG", worker.Settings(day_plan=False)):
            self.assertFalse(worker.backup_due(now, d, src, usable_now=False))  # no session_bars without DAY_PLAN
        d.backup_slot = worker.slot_at(now, d.times)
        self.assertFalse(worker.backup_due(now, d, src, usable_now=False))      # once per cycle slot
        self.assertTrue(worker.backup_due(at(DAY, "10:25:30"), d, src, usable_now=False))

    def test_the_heartbeat_shows_the_backup_only_when_configured(self):
        d = self.day()
        p = worker.heartbeat_row(False, d, at(DAY, self.now))["payload"]
        self.assertNotIn("backup", p)  # production heartbeat unchanged
        src = self.source()
        worker.BACKUP["src"] = src
        run(worker.job_backup(src, d, at(DAY, self.now)))
        p = worker.heartbeat_row(False, d, at(DAY, self.now))["payload"]
        self.assertEqual(p["backup"], {"source": "fake", "last_ok": "2026-12-01T10:20:30-05:00", "symbols": 3,
                                       "failing": False})

    def test_no_backup_on_a_closed_day(self):
        sat = date(2026, 12, 5)
        d = worker.new_day(sat, calendar(), at(sat, "10:20:00"), day_plan_on=False)
        self.assertFalse(worker.backup_due(at(sat, "10:20:30"), d, self.source(), usable_now=False))


class ConnStateTests(unittest.TestCase):
    """The heartbeat's `conn`: what is wrong with the connection and who has to act (watchdog alerts on it)."""

    def tearDown(self):
        worker.CONN.update(state="ok", since=None)

    def test_each_state(self):
        cs = worker.conn_state
        self.assertEqual(cs(tws=True, link_ok=True, blocked=False, live_why="", deferred=[]), "ok")
        self.assertEqual(cs(tws=False, link_ok=True, blocked=False, live_why="", deferred=[]), "tws_down")
        self.assertEqual(cs(tws=False, link_ok=True, blocked=False, live_why="U1***67", deferred=[]), "live_account")
        self.assertEqual(cs(tws=True, link_ok=False, blocked=False, live_why="", deferred=[]), "ibkr_link")
        self.assertEqual(cs(tws=True, link_ok=True, blocked=True, live_why="", deferred=[]), "other_ip")
        self.assertEqual(cs(tws=True, link_ok=True, blocked=False, live_why="", deferred=["AAPL"]), "no_slot")

    def test_order_the_first_match_wins(self):
        cs = worker.conn_state
        # BLOCK can stay set while TWS is down: the screen must say TWS, not "another device"
        self.assertEqual(cs(tws=False, link_ok=False, blocked=True, live_why="", deferred=["A"]), "tws_down")
        self.assertEqual(cs(tws=True, link_ok=False, blocked=True, live_why="", deferred=["A"]), "ibkr_link")
        self.assertEqual(cs(tws=True, link_ok=True, blocked=True, live_why="", deferred=["A"]), "other_ip")

    def test_since_moves_only_on_a_change(self):
        self.assertTrue(worker.note_conn("other_ip", "2026-12-15T10:15:00-05:00"))
        self.assertFalse(worker.note_conn("other_ip", "2026-12-15T10:16:00-05:00"))
        self.assertEqual(worker.CONN, {"state": "other_ip", "since": "2026-12-15T10:15:00-05:00"})
        self.assertTrue(worker.note_conn("ok", "2026-12-15T10:20:00-05:00"))
        self.assertEqual(worker.CONN["since"], "2026-12-15T10:20:00-05:00")

    def test_the_heartbeat_carries_conn_and_since(self):
        cal = NyseCalendar(FIXTURE)
        now = datetime(2026, 12, 15, 10, 0)
        d = worker.new_day(now.date(), cal, now)
        worker.BLOCK.update(on=True)
        try:
            p = worker.heartbeat_row(False, d, now, tws=True)["payload"]
            self.assertEqual(p["conn"], "other_ip")
            self.assertIsNotNone(p["conn_since"])
            p = worker.heartbeat_row(False, d, now, tws=False)["payload"]
            self.assertEqual(p["conn"], "tws_down")
            self.assertEqual(p["v"], 2)
        finally:
            worker.BLOCK.update(on=False, since=None, tries=0, cleared=None, in_busy=False)

    def test_since_is_set_on_the_first_note(self):
        worker.CONN.update(state="ok", since=None)
        self.assertTrue(worker.note_conn("ok", "2026-12-15T09:30:00-05:00"))  # same state, but no since yet
        self.assertIsNotNone(worker.CONN["since"])

    def test_current_conn_reads_link_live_and_the_pacer(self):
        try:
            self.assertEqual(worker.current_conn(True, {"deferred": []}), "ok")
            self.assertEqual(worker.current_conn(True, {"deferred": ["AAPL"]}), "no_slot")
            worker.LINK["ok"] = False
            self.assertEqual(worker.current_conn(True, {"deferred": []}), "ibkr_link")
            worker.LINK["ok"] = True
            worker.LIVE["why"] = "U1***67"
            self.assertEqual(worker.current_conn(False, {"deferred": []}), "live_account")
        finally:
            worker.LINK["ok"] = True
            worker.LIVE["why"] = ""

    def test_beat_state_ignores_ok_to_no_slot(self):
        self.assertEqual(worker.beat_state(True, True, "ok"), worker.beat_state(True, True, "no_slot"))

    def test_beat_state_sees_a_conn_change_the_other_fields_miss(self):
        # same ok/blocked/live: only conn tells TWS closed from TWS without IBKR
        self.assertNotEqual(worker.beat_state(False, False, "tws_down"), worker.beat_state(False, False, "ibkr_link"))
        self.assertNotEqual(worker.beat_state(False, True, "ibkr_link"), worker.beat_state(False, True, "ok"))

    def test_beat_state_sees_ok_change_while_conn_stays_ok(self):
        # connected flips (e.g. a stale data clock) while conn reads ok: the tuple must still change
        self.assertNotEqual(worker.beat_state(True, True, "ok"), worker.beat_state(False, True, "ok"))

    def test_the_main_loop_uses_beat_state(self):
        with open(os.path.join(HERE, "worker.py")) as fh:
            self.assertIn("state = beat_state(ok, tws, current_conn(tws))", fh.read())


class FakeScanEvent:
    """eventkit.Event stand-in: += / -= / emit."""

    def __init__(self) -> None:
        self.handlers: list = []

    def __iadd__(self, h):
        self.handlers.append(h)
        return self

    def __isub__(self, h):
        self.handlers.remove(h)
        return self

    def emit(self, *args) -> None:
        for h in list(self.handlers):
            h(*args)


class FakeScanIB:
    """TWS for scan(): a subscription that carries any tag in `reject` gets error `code` for its reqId (and, like ib_async
    with RaiseRequestErrors off, no rows); any other subscription answers with `symbols`."""

    def __init__(self, symbols: list[str], reject: set[str] = frozenset(), code: int = 321) -> None:
        self.symbols, self.reject, self.code = symbols, set(reject), code
        self.errorEvent = FakeScanEvent()
        self.sent: list[list[tuple[str, str]]] = []
        self.cancelled: list[int] = []
        self.futures: dict[int, asyncio.Future] = {}
        self.containers: dict[int, list] = {}
        self.wrapper = self

    def reqScannerSubscription(self, sub, opts, tags):
        req_id = len(self.sent) + 1
        self.sent.append([(t.tag, t.value) for t in tags])
        data = worker.ScannerSubscription()  # anything with a reqId; scan() only reads .reqId and iterates the rows
        rows = []
        loop = asyncio.get_running_loop()
        if any(t.tag in self.reject for t in tags):
            loop.call_soon(self._reject, req_id)
        else:
            for sym in self.symbols:
                c = worker.Stock(sym, "SMART", "USD", primaryExchange="NASDAQ")
                rows.append(mock.Mock(contractDetails=mock.Mock(contract=c)))
            loop.call_soon(self._end, req_id, rows)
        holder = mock.Mock(reqId=req_id)
        holder.__iter__ = lambda self_: iter(rows)
        return holder

    def startReq(self, req_id, container=None):
        fut = asyncio.get_running_loop().create_future()
        self.futures[req_id], self.containers[req_id] = fut, container
        return fut

    def _reject(self, req_id) -> None:
        # ib_async (RaiseRequestErrors off): an error ends the request with what it has, then emits errorEvent; 321 is
        # on its warning list, so that one only emits errorEvent and the request stays open
        if self.code != 321:
            self._endReq(req_id)
        self.errorEvent.emit(req_id, self.code, "Error validating request: unknown filter", None)

    def _end(self, req_id, rows) -> None:
        self._endReq(req_id)

    def _endReq(self, req_id, result=None, success=True) -> None:
        fut = self.futures.pop(req_id, None)
        if fut is not None and not fut.done():
            fut.set_result(self.containers.pop(req_id))

    def cancelScannerSubscription(self, data) -> None:
        self.cancelled.append(data.reqId)


class ScannerExpandTests(unittest.TestCase):
    """Scanner filters (TagValue), the added scan codes, the timeout skip and the rejected-filter fallback."""

    def setUp(self):
        p = mock.patch.object(worker, "SCAN_TIMEOUT", 2)  # a scan that waits for its timeout fails fast here
        p.start()
        self.addCleanup(p.stop)

    def test_tags_add_the_spec_filters_after_price_and_volume(self):
        spec = worker.ScanSpec("X", "X", 10, 500_000, 15, filters=(("marketCapAbove1e6", "100"),))
        self.assertEqual([(t.tag, t.value) for t in worker.scan_tags(spec)],
                         [("priceAbove", "10"), ("volumeAbove", "500000"), ("marketCapAbove1e6", "100")])

    def test_tags_without_filters_stay_as_before(self):
        spec = worker.ScanSpec("X", "X", 5, 200_000, 25)
        self.assertEqual([(t.tag, t.value) for t in worker.scan_tags(spec)], [("priceAbove", "5"), ("volumeAbove", "200000")])

    def test_gap_scans_filter_on_gap_and_market_cap(self):
        cap = ("marketCapAbove1e6", f"{worker.SCAN_MIN_CAP_M:g}")
        for s in worker.GAP_UP_SCANS:
            self.assertIn(cap, s.filters)
            self.assertIn(("openGapPercAbove", f"{worker.GAP_MIN_PCT:g}"), s.filters)
        for s in worker.GAP_DOWN_SCANS:
            self.assertIn(cap, s.filters)
            self.assertIn(("openGapPercBelow", f"{-worker.GAP_MIN_PCT:g}"), s.filters)

    def test_discovery_scans_filter_and_add_the_5_minute_volume_scan(self):
        codes = [s.code for s in worker.DISCOVERY_SCANS]
        self.assertEqual(codes, ["TOP_PERC_GAIN", "TOP_PERC_LOSE", "HIGH_STVOLUME_5MIN"])
        for s in worker.DISCOVERY_SCANS:
            self.assertIn(("marketCapAbove1e6", f"{worker.SCAN_MIN_CAP_M:g}"), s.filters)
            self.assertEqual((s.min_price, s.min_volume), (worker.GL_MIN_PRICE, worker.GL_MIN_VOLUME))
        for s in worker.DISCOVERY_SCANS[:2]:
            self.assertIn(("volumeVsAvgAbove", f"{worker.DISCOVERY_RVOL:g}"), s.filters)
        # the lesson's gainers/losers labels stay, so the ±7% side check still applies
        self.assertEqual([s.label for s in worker.DISCOVERY_SCANS[:2]], [s.label for s in worker.GL_SCANS])
        self.assertFalse(any(s.filters for s in worker.GL_SCANS))  # the after-close movers keep the plain lesson scan

    def test_discovery_uses_the_discovery_scans(self):
        scan = mock.AsyncMock(return_value=[])
        day = worker.new_day(DAY, calendar(), at(DAY, "10:00:00"), day_plan_on=False)
        with mock.patch.object(worker, "scan_many", scan), mock.patch.object(worker, "push", mock.AsyncMock()), \
                mock.patch.object(worker, "want_types", mock.Mock()):
            run(worker.job_discovery(None, day, at(DAY, "10:00:00")))
        self.assertIs(scan.call_args.args[1], worker.DISCOVERY_SCANS)
        self.assertEqual(scan.call_args.args[2], 3 * worker.GL_ROWS)

    def test_after_close_scan_adds_the_open_losers(self):
        scan = mock.AsyncMock(side_effect=[[], []])
        with mock.patch.object(worker, "scan_many", scan), mock.patch.object(worker, "load_movers", return_value=[]):
            run(worker.new_daily_scan(None, DAY, []))
        first = scan.call_args_list[0]
        self.assertIn("TOP_OPEN_PERC_LOSE", [s.code for s in first.args[1]])
        self.assertEqual(first.args[2], worker.DAILY_CANDIDATES)  # still one cap for all the $1+ scanners

    def test_scan_many_skips_the_rest_after_a_timeout(self):
        specs = worker.specs(["A1", "A2", "A3"], 10)
        scan = mock.AsyncMock(side_effect=TimeoutError("no answer in 45s"))
        failed: list[str] = []
        with mock.patch.object(worker, "scan", scan), self.assertLogs("worker", "WARNING") as logs:
            out = run(worker.scan_many(None, specs, 10, failed))
        self.assertEqual(out, [])
        self.assertEqual(scan.await_count, 1)
        self.assertEqual(failed, ["A1", "A2", "A3"])
        self.assertTrue(any("skipping A2, A3" in m for m in logs.output))

    def test_scan_many_merges_duplicates_and_caps(self):
        specs = worker.specs(["A1", "A2"], 10)
        lists = {"A1": [worker.stock("X"), worker.stock("Y")], "A2": [worker.stock("Y"), worker.stock("Z")]}
        with mock.patch.object(worker, "scan", mock.AsyncMock(side_effect=lambda ib, s: lists[s.code])):
            out = run(worker.scan_many(None, specs, 2))
        self.assertEqual([(c.symbol, src) for c, src in out], [("Y", ["A1", "A2"]), ("X", ["A1"])])

    def test_rejected_filter_scans_again_without_it(self):
        ib = FakeScanIB(["AAA", "BBB"], reject={"volumeVsAvgAbove"})
        spec = worker.ScanSpec("TOP_PERC_GAIN", "T", 10, 500_000, 15,
                               filters=(("marketCapAbove1e6", "100"), ("volumeVsAvgAbove", "1.5")))
        with self.assertLogs("worker", "WARNING") as logs:
            out = run(worker.scan(ib, spec))
        self.assertEqual([c.symbol for c in out], ["AAA", "BBB"])
        self.assertEqual(ib.sent[1], [("priceAbove", "10"), ("volumeAbove", "500000")])
        self.assertEqual(ib.cancelled, [1, 2])
        self.assertFalse(ib.errorEvent.handlers)
        self.assertTrue(any("rejected" in m and "TOP_PERC_GAIN" in m for m in logs.output))

    def test_rejected_filter_with_an_error_code_ib_async_ends(self):
        ib = FakeScanIB(["AAA"], reject={"marketCapAbove1e6"}, code=162)
        spec = worker.ScanSpec("X", "X", filters=(("marketCapAbove1e6", "100"),))
        with self.assertLogs("worker", "WARNING"):
            out = run(worker.scan(ib, spec))
        self.assertEqual([c.symbol for c in out], ["AAA"])
        self.assertEqual(len(ib.sent), 2)

    def test_scan_without_filters_is_not_sent_twice(self):
        ib = FakeScanIB(["AAA"], reject={"priceAbove"})
        with self.assertLogs("worker", "WARNING"):
            out = run(worker.scan(ib, worker.ScanSpec("X", "X")))
        self.assertEqual(out, [])
        self.assertEqual(len(ib.sent), 1)

    def test_warnings_and_cancel_echoes_do_not_count_as_rejection(self):
        ib = FakeScanIB(["AAA"])
        spec = worker.ScanSpec("X", "X", filters=(("marketCapAbove1e6", "100"),))
        orig = ib.reqScannerSubscription

        def send(sub, opts, tags):
            h = orig(sub, opts, tags)
            asyncio.get_running_loop().call_soon(ib.errorEvent.emit, h.reqId, 2106, "HMDS data farm connection is OK", None)
            asyncio.get_running_loop().call_soon(ib.errorEvent.emit, 999, 321, "someone else's request", None)
            return h

        ib.reqScannerSubscription = send
        out = run(worker.scan(ib, spec))
        self.assertEqual([c.symbol for c in out], ["AAA"])
        self.assertEqual(len(ib.sent), 1)


    def test_165_and_the_cancel_echo_on_the_same_request_are_not_refusals(self):
        ib = FakeScanIB(["AAA"])
        spec = worker.ScanSpec("X", "X", filters=(("marketCapAbove1e6", "100"),))
        orig = ib.reqScannerSubscription

        def send(sub, opts, tags):
            h = orig(sub, opts, tags)
            loop = asyncio.get_running_loop()
            loop.call_soon(ib.errorEvent.emit, h.reqId, 165, "Historical Market Data Service query message", None)
            loop.call_soon(ib.errorEvent.emit, h.reqId, 162, "Historical Market Data Service error message:API scanner subscription cancelled: 5", None)
            return h

        ib.reqScannerSubscription = send
        out = run(worker.scan(ib, spec))
        self.assertEqual([c.symbol for c in out], ["AAA"])
        self.assertEqual(len(ib.sent), 1)

    def test_refused_twice_sends_two_requests_and_no_more(self):
        ib = FakeScanIB(["AAA"], reject={"priceAbove"})
        spec = worker.ScanSpec("X", "X", filters=(("marketCapAbove1e6", "100"),))
        with self.assertLogs("worker", "WARNING") as logs:
            out = run(worker.scan(ib, spec))
        self.assertEqual(out, [])
        self.assertEqual(len(ib.sent), 2)
        self.assertEqual(ib.cancelled, [1, 2])
        self.assertEqual(sum("rejected" in m for m in logs.output), 2)

    def test_a_timeout_in_the_up_gaps_skips_the_down_gaps(self):
        scan = mock.AsyncMock(side_effect=TimeoutError("no answer in 45s"))
        failed: list[str] = []
        with mock.patch.object(worker, "scan", scan), self.assertLogs("worker", "WARNING"):
            out = run(worker.gap_candidates(None, failed))
        self.assertEqual(out, [])
        self.assertEqual(scan.await_count, 1)
        self.assertEqual(failed, [s.label for s in worker.GAP_UP_SCANS + worker.GAP_DOWN_SCANS])

    def test_a_timeout_in_the_daily_scan_skips_the_movers(self):
        scan = mock.AsyncMock(side_effect=TimeoutError("no answer in 45s"))
        with mock.patch.object(worker, "scan", scan), mock.patch.object(worker, "load_movers", return_value=[]), \
                self.assertLogs("worker", "WARNING"):
            run(worker.new_daily_scan(None, DAY, []))
        self.assertEqual(scan.await_count, 1)

    def test_a_new_round_scans_again_after_an_earlier_timeout(self):
        scan = mock.AsyncMock(side_effect=[TimeoutError("no answer"), [worker.stock("AAA")]])
        with mock.patch.object(worker, "scan", scan), self.assertLogs("worker", "WARNING"):
            run(worker.scan_many(None, worker.specs(["A1"], 10), 10))
            out = run(worker.scan_many(None, worker.specs(["A1"], 10), 10))
        self.assertEqual([c.symbol for c, _ in out], ["AAA"])


if __name__ == "__main__":
    unittest.main()
