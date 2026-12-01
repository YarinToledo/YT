"""Worker settings and schedule, without TWS or network: DAY_PLAN=0 is the default and keeps today's behaviour."""
import asyncio
import json
import os
import tempfile
import unittest
from datetime import date, datetime, timedelta
from unittest import mock

import worker
from nyse import NyseCalendar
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
                d.last_slot = worker.cycle_slot(t, d.times)
            if name == "gap" and t >= at(day, gap_ready):
                d.last_slot = worker.cycle_slot(t, d.times)  # as job_gap does on success
            if name in ("orb", "daily", "final") or (name == "gap" and t >= at(day, gap_ready)) \
                    or (name == "opening" and t >= at(day, opening_ready)):
                d.done.add(name)
        t += timedelta(seconds=5)
    return starts


class SettingsTests(unittest.TestCase):
    def test_defaults_day_plan_and_orb_off(self):
        s = worker.settings_from_env({})
        self.assertEqual(s, worker.Settings(orb=False, day_plan=False, hist_cap_10m=54, alerts=True))

    def test_flags(self):
        s = worker.settings_from_env({"DAY_PLAN": "1", "ORB": "1", "HIST_CAP_10M": "40", "ALERTS": "0"})
        self.assertEqual((s.day_plan, s.orb, s.hist_cap_10m, s.alerts), (True, True, 40, False))
        s = worker.settings_from_env({"DAY_PLAN": "0", "ORB": "", "HIST_CAP_10M": "lots"})
        self.assertEqual((s.day_plan, s.orb, s.hist_cap_10m), (False, False, 54))

    def test_env_example_ships_day_plan_off(self):
        with open(os.path.join(HERE, ".env.example")) as fh:
            text = fh.read()
        for line in ("DAY_PLAN=0", "ORB=0", "HIST_CAP_10M=54"):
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
        starts = simulate(date(2026, 12, 1), worker.Settings())
        self.assertEqual(set(starts), {"hot", "opening", "daily"})
        self.assertEqual(starts["hot"][0], "09:50:00")
        self.assertEqual(starts["hot"][-1], "16:00:00")
        self.assertEqual(starts["opening"], ["10:01:00", "10:06:00", "10:11:00", "10:16:00"])
        self.assertEqual(starts["daily"], ["16:30:00"])

    def test_orb_only_when_asked(self):
        self.assertEqual(simulate(date(2026, 12, 1), worker.Settings(orb=True))["orb"], ["09:36:00"])

    def test_day_plan_on(self):
        starts = simulate(date(2026, 12, 1), worker.Settings(day_plan=True))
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
        starts = simulate(date(2026, 12, 1), worker.Settings(day_plan=True), gap_ready="23:00:00")
        self.assertEqual(starts["gap"][-1], "10:29:20")
        self.assertEqual(starts["cycle"][0], "10:30:20")

    def test_half_day(self):
        starts = simulate(date(2026, 11, 27), worker.Settings(day_plan=True))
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


if __name__ == "__main__":
    unittest.main()
