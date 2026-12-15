import json
import os
import tempfile
import unittest
from datetime import date, datetime, time, timedelta

from nyse import CALENDAR_FILE, NyseCalendar, cycle_slot, job_times, parse_calendar, phase_at

# The shape the web app writes from apps/web/src/lib/marketClock.ts (NYSE_CALENDAR); values copied from there.
FIXTURE = {
    "v": 1, "tz": "America/New_York", "years": [2026, 2027], "open": "09:30", "close": "16:00", "earlyClose": "13:00",
    "closed": {
        "2026-01-01": "New Year's Day", "2026-01-19": "Martin Luther King Jr. Day", "2026-02-16": "Presidents' Day",
        "2026-04-03": "Good Friday", "2026-05-25": "Memorial Day", "2026-06-19": "Juneteenth",
        "2026-07-03": "Independence Day", "2026-09-07": "Labor Day", "2026-11-26": "Thanksgiving",
        "2026-12-25": "Christmas",
        "2027-01-01": "New Year's Day", "2027-01-18": "Martin Luther King Jr. Day", "2027-02-15": "Presidents' Day",
        "2027-03-26": "Good Friday", "2027-05-31": "Memorial Day", "2027-06-18": "Juneteenth",
        "2027-07-05": "Independence Day", "2027-09-06": "Labor Day", "2027-11-25": "Thanksgiving",
        "2027-12-24": "Christmas",
    },
    "early": {"2026-11-27": "Day after Thanksgiving", "2026-12-24": "Christmas Eve", "2027-11-26": "Day after Thanksgiving"},
}


def at(d: date, hhmmss: str) -> datetime:
    return datetime.combine(d, datetime.strptime(hhmmss, "%H:%M:%S").time())


class CalendarFileTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.dir.name, "nyse_calendar.json")
        with open(self.path, "w") as fh:
            json.dump(FIXTURE, fh)
        self.cal = NyseCalendar.load(self.path)

    def tearDown(self):
        self.dir.cleanup()


class NyseCalendarTests(CalendarFileTest):
    def test_loads_the_agreed_shape(self):
        self.assertTrue(self.cal.loaded)
        self.assertEqual(self.cal.years, frozenset({2026, 2027}))

    def test_twenty_holidays_are_closed(self):
        for d, name in FIXTURE["closed"].items():
            s = self.cal.session(date.fromisoformat(d))
            self.assertFalse(s.open, d)
            self.assertEqual(s.name, name)
        self.assertTrue(self.cal.is_session(date(2027, 12, 31)))  # New Year's Day 2028 is a Saturday: no Friday closure
        self.assertFalse(self.cal.is_session(date(2026, 11, 28)))  # Saturday

    def test_idle_on_thanksgiving_2026_11_26(self):
        s = self.cal.session(date(2026, 11, 26))
        self.assertFalse(s.open)
        self.assertEqual(s.name, "Thanksgiving")
        self.assertIsNone(job_times(s))
        self.assertEqual(phase_at(at(date(2026, 11, 26), "10:00:00"), s), "closed")

    def test_half_days_close_at_13(self):
        for d in ("2026-11-27", "2026-12-24", "2027-11-26"):
            s = self.cal.session(date.fromisoformat(d))
            self.assertTrue(s.open and s.early, d)
            self.assertEqual(s.close_at.time(), time(13, 0))
        self.assertFalse(self.cal.session(date(2026, 12, 1)).early)

    def test_next_and_previous_sessions(self):
        self.assertEqual(self.cal.next_session(date(2026, 12, 24)), date(2026, 12, 28))
        self.assertEqual(self.cal.next_session(date(2027, 7, 2)), date(2027, 7, 6))
        self.assertEqual(self.cal.prev_session(date(2026, 11, 27)), date(2026, 11, 25))
        self.assertEqual(self.cal.prev_session(date(2026, 12, 1)), date(2026, 11, 30))


class JobTimesTests(CalendarFileTest):
    def test_full_day(self):
        d = date(2026, 12, 1)
        jt = job_times(self.cal.session(d))
        self.assertEqual(jt.gap, (at(d, "09:35:20"), at(d, "10:30:00")))
        self.assertEqual(jt.cycle, (at(d, "09:40:00"), at(d, "16:15:00")))
        self.assertEqual(jt.final_at, at(d, "16:20:20"))
        self.assertEqual(jt.discovery, (at(d, "09:45:00"), at(d, "15:30:00")))
        self.assertEqual(jt.hot, (at(d, "09:50:00"), at(d, "16:05:00")))
        self.assertEqual(jt.opening, (at(d, "10:01:00"), at(d, "11:30:00")))
        self.assertEqual(jt.scan, (at(d, "16:30:00"), at(d, "20:00:00")))
        self.assertEqual(jt.exit_by, at(d, "15:55:00"))
        self.assertEqual(jt.orb, (at(d, "09:36:00"), at(d, "10:30:00")))

    def test_half_day_shifts_the_after_close_jobs(self):
        d = date(2026, 11, 27)
        jt = job_times(self.cal.session(d))
        self.assertEqual(jt.scan[0], at(d, "13:30:00"))
        self.assertEqual(jt.final_at, at(d, "13:20:20"))
        self.assertEqual(jt.cycle[1], at(d, "13:15:00"))
        self.assertEqual(jt.hot[1], at(d, "13:05:00"))
        self.assertEqual(jt.discovery[1], at(d, "12:30:00"))
        self.assertEqual(jt.exit_by, at(d, "12:55:00"))
        self.assertEqual(jt.gap[0], at(d, "09:35:20"))          # tied to the open: unchanged
        self.assertEqual(jt.opening, (at(d, "10:01:00"), at(d, "11:30:00")))

    def test_cycle_slots_start_20_seconds_after_each_boundary(self):
        d = date(2026, 12, 1)
        jt = job_times(self.cal.session(d))
        self.assertIsNone(cycle_slot(at(d, "09:40:19"), jt))
        self.assertEqual(cycle_slot(at(d, "09:40:20"), jt), 0)
        self.assertEqual(cycle_slot(at(d, "09:44:59"), jt), 0)
        self.assertIsNone(cycle_slot(at(d, "09:45:10"), jt))
        self.assertEqual(cycle_slot(at(d, "09:45:20"), jt), 1)
        self.assertEqual(cycle_slot(at(d, "16:15:30"), jt), 79)
        self.assertIsNone(cycle_slot(at(d, "16:20:20"), jt))

    def test_cycle_slots_every_15_minutes(self):
        from datetime import timedelta
        d = date(2026, 12, 1)
        jt = job_times(self.cal.session(d))
        step = timedelta(minutes=15)
        self.assertEqual(cycle_slot(at(d, "09:40:20"), jt, step), 0)
        self.assertEqual(cycle_slot(at(d, "09:54:59"), jt, step), 0)
        self.assertIsNone(cycle_slot(at(d, "09:55:10"), jt, step))
        self.assertEqual(cycle_slot(at(d, "09:55:20"), jt, step), 1)
        self.assertEqual(cycle_slot(at(d, "16:10:20"), jt, step), 26)
        self.assertIsNone(cycle_slot(at(d, "16:25:20"), jt, step))

    def test_phases(self):
        d = date(2026, 12, 1)
        s = self.cal.session(d)
        self.assertEqual([phase_at(at(d, t), s) for t in ("09:29:59", "09:30:00", "15:59:59", "16:00:00")],
                         ["pre", "open", "open", "post"])
        self.assertEqual(phase_at(at(date(2026, 12, 5), "10:00:00"), self.cal.session(date(2026, 12, 5))), "closed")


class FallbackTests(unittest.TestCase):
    def test_missing_file_means_weekdays_with_one_warning(self):
        with self.assertLogs("worker", level="WARNING") as logs:
            cal = NyseCalendar.load(os.path.join(tempfile.gettempdir(), "no-such-dir-tp", "nyse_calendar.json"))
            thanksgiving = cal.session(date(2026, 11, 26))
            cal.session(date(2027, 1, 4))
            cal.session(date(2028, 3, 1))
        self.assertEqual(len(logs.records), 1)
        self.assertTrue(thanksgiving.open)   # unknown without the file: a weekday counts as a session (A)
        self.assertFalse(thanksgiving.covered)
        self.assertFalse(cal.session(date(2026, 11, 28)).open)

    def test_year_not_covered_warns_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "nyse_calendar.json")
            with open(path, "w") as fh:
                json.dump(FIXTURE, fh)
            cal = NyseCalendar.load(path)
            with self.assertLogs("worker", level="WARNING") as logs:
                s = cal.session(date(2028, 11, 23))     # Thanksgiving 2028, not in the file
                cal.session(date(2028, 11, 24))
                cal.next_session(date(2028, 11, 22))
            self.assertEqual(len(logs.records), 1)
            self.assertIn("2028", logs.output[0])
            self.assertTrue(s.open)
            self.assertFalse(s.covered)
            self.assertTrue(cal.session(date(2026, 12, 1)).covered)

    def test_unexpected_shape_falls_back(self):
        bad = dict(FIXTURE, tz="UTC")
        self.assertIsNone(parse_calendar(bad))
        self.assertIsNone(parse_calendar(dict(FIXTURE, closed={"26-11-2026": "x"})))
        self.assertIsNone(parse_calendar(dict(FIXTURE, open="9:30")))
        with self.assertLogs("worker", level="WARNING"):
            cal = NyseCalendar(bad, "test")
        self.assertFalse(cal.loaded)
        self.assertTrue(cal.session(date(2026, 12, 25)).open)

    @unittest.skipUnless(os.path.exists(CALENDAR_FILE), "nyse_calendar.json is generated by the web app")
    def test_generated_file_parses(self):
        with open(CALENDAR_FILE) as fh:
            self.assertIsNotNone(parse_calendar(json.load(fh)))


class WorkerScheduleTests(CalendarFileTest):
    """The worker's job choice on a holiday: nothing at all, whatever the flags."""

    def test_no_jobs_on_thanksgiving(self):
        import worker
        day = date(2026, 11, 26)
        for cfg in (worker.Settings(), worker.Settings(orb=True, day_plan=True)):
            d = worker.new_day(day, self.cal, at(day, "00:00:00"), day_plan_on=False)
            t = at(day, "00:00:00")
            while t.date() == day:
                self.assertEqual(worker.due_jobs(t, d, cfg), [], t)
                t += timedelta(minutes=1)


if __name__ == "__main__":
    unittest.main()
