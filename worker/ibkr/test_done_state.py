"""The once-a-day done state survives a restart: one JSON file keyed by the trading day, written atomically."""
import json
import os
import tempfile
import unittest
from datetime import date

import worker
from test_worker import calendar, at

DAY = date(2026, 12, 1)


class DoneStateTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.tmp.name, ".done_jobs.json")

    def tearDown(self):
        self.tmp.cleanup()

    def test_round_trip_same_day(self):
        self.assertTrue(worker.save_done(DAY, {"daily", "opening", "gap"}, self.path))
        self.assertEqual(worker.load_done(DAY, self.path), {"daily", "opening", "gap"})
        with open(self.path) as f:
            self.assertEqual(json.load(f)["day"], "2026-12-01")
        self.assertFalse(os.path.exists(self.path + ".tmp"))

    def test_every_once_a_day_job_is_kept(self):
        worker.save_done(DAY, set(worker.ONCE_A_DAY), self.path)
        self.assertEqual(worker.load_done(DAY, self.path), set(worker.ONCE_A_DAY))

    def test_unknown_names_are_dropped(self):
        worker.save_done(DAY, {"daily", "cycle", "bogus"}, self.path)
        self.assertEqual(worker.load_done(DAY, self.path), {"daily"})

    def test_another_day_starts_empty(self):
        worker.save_done(DAY, {"daily", "final"}, self.path)
        self.assertEqual(worker.load_done(date(2026, 12, 2), self.path), set())

    def test_missing_file_is_empty_without_warning(self):
        with self.assertNoLogs("worker", level="WARNING"):
            self.assertEqual(worker.load_done(DAY, self.path), set())

    def test_corrupt_file_is_ignored_with_a_warning(self):
        for content in ("{not json", "[1, 2]", '{"day": "2026-12-01", "jobs": "daily"}'):
            with open(self.path, "w") as f:
                f.write(content)
            with self.assertLogs("worker", level="WARNING"):
                self.assertEqual(worker.load_done(DAY, self.path), set())

    def test_save_replaces_the_previous_day(self):
        worker.save_done(DAY, {"daily"}, self.path)
        worker.save_done(date(2026, 12, 2), {"gap"}, self.path)
        self.assertEqual(worker.load_done(DAY, self.path), set())
        self.assertEqual(worker.load_done(date(2026, 12, 2), self.path), {"gap"})

    def test_unwritable_path_returns_false(self):
        with self.assertLogs("worker", level="WARNING"):
            self.assertFalse(worker.save_done(DAY, {"daily"}, os.path.join(self.tmp.name, "no", "dir.json")))

    def test_restore_after_restart_skips_the_daily_scan(self):
        worker.save_done(DAY, {"daily", "opening"}, self.path)
        d = worker.new_day(DAY, calendar(), at(DAY, "00:00:00"), day_plan_on=False)
        worker.restore_done(d, self.path)
        self.assertEqual(d.done, {"daily", "opening"})
        cfg = worker.Settings()
        jobs = worker.due_jobs(at(DAY, "16:45:00"), d, cfg, lambda _n: False)
        self.assertNotIn("daily", jobs)
        fresh = worker.new_day(DAY, calendar(), at(DAY, "00:00:00"), day_plan_on=False)
        self.assertIn("daily", worker.due_jobs(at(DAY, "16:45:00"), fresh, cfg, lambda _n: False))


    ORB_ROW = {"kind": "orb", "symbol": "AAPL", "payload": {"entry": 101.5, "stop": 99.0, "side": "long"}}

    def test_orb_signals_survive_a_restart(self):
        worker.save_done(DAY, {"orb"}, self.path, orb_rows=[self.ORB_ROW])
        d = worker.new_day(DAY, calendar(), at(DAY, "00:00:00"), day_plan_on=False)
        worker.restore_done(d, self.path, now=at(DAY, "10:00:00"))
        self.assertIn("orb", d.done)
        self.assertEqual(d.orb_rows, [self.ORB_ROW])  # run_hot follows d.orb_rows

    def test_orb_without_saved_signals_runs_again(self):
        worker.save_done(DAY, {"orb", "daily"}, self.path)
        d = worker.new_day(DAY, calendar(), at(DAY, "00:00:00"), day_plan_on=False)
        worker.restore_done(d, self.path, now=at(DAY, "10:00:00"))
        self.assertEqual(d.done, {"daily"})
        self.assertEqual(d.orb_rows, [])

    def test_gap_runs_again_inside_its_window(self):
        worker.save_done(DAY, {"gap", "orb"}, self.path, orb_rows=[self.ORB_ROW])
        d = worker.new_day(DAY, calendar(), at(DAY, "00:00:00"), day_plan_on=True)
        worker.restore_done(d, self.path, now=at(DAY, "10:00:00"))
        self.assertNotIn("gap", d.done)
        self.assertIn("orb", d.done)
        cfg = worker.Settings(day_plan=True)
        self.assertIn("gap", worker.due_jobs(at(DAY, "10:00:00"), d, cfg, lambda _n: False))

    def test_gap_stays_done_after_its_window(self):
        worker.save_done(DAY, {"gap"}, self.path)
        d = worker.new_day(DAY, calendar(), at(DAY, "00:00:00"), day_plan_on=True)
        worker.restore_done(d, self.path, now=at(DAY, "11:00:00"))
        self.assertEqual(d.done, {"gap"})

if __name__ == "__main__":
    unittest.main()
