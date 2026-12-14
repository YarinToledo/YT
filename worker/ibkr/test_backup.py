import asyncio
import unittest
from datetime import date, datetime

import backup
from session import Bar

DAY = date(2026, 12, 15)


def bar(hhmm: str, close: float = 100.0) -> Bar:
    h, m = map(int, hhmm.split(":"))
    return Bar(datetime(2026, 12, 15, h, m), close, close, close, close, 1000.0)


class MakeSourceTest(unittest.TestCase):
    def test_empty_name_is_off(self):
        self.assertIsNone(backup.make_source(""))
        self.assertIsNone(backup.make_source("  "))

    def test_unknown_name_is_off_with_a_warning(self):
        with self.assertLogs("worker", "WARNING") as logs:
            self.assertIsNone(backup.make_source("nope"))
        self.assertIn("nope", logs.output[0])

    def test_no_provider_is_registered_yet(self):
        # Production stays unchanged until Yarin picks a provider: nothing can be turned on from .env.
        self.assertEqual(backup.SOURCES, {})

    def test_a_registered_source_is_built(self):
        fake = backup.FakeSource({})
        backup.SOURCES["fake-test"] = lambda: fake
        self.addCleanup(backup.SOURCES.pop, "fake-test")
        self.assertIs(backup.make_source(" fake-test "), fake)


class FakeSourceTest(unittest.TestCase):
    def test_returns_only_the_symbols_it_has(self):
        src = backup.FakeSource({"SPY": [bar("09:30"), bar("09:35")]}, fetched_at=datetime(2026, 12, 15, 9, 41))
        got = asyncio.run(src.bars_5m(["SPY", "AAPL"], DAY))
        self.assertEqual(list(got), ["SPY"])
        bars, at = got["SPY"]
        self.assertEqual(len(bars), 2)
        self.assertEqual(at, datetime(2026, 12, 15, 9, 41))
        self.assertEqual(src.calls, [(["SPY", "AAPL"], DAY)])

    def test_failure_is_raised(self):
        src = backup.FakeSource({}, fail=TimeoutError("slow"))
        with self.assertRaises(TimeoutError):
            asyncio.run(src.bars_5m(["SPY"], DAY))

    def test_satisfies_the_protocol(self):
        self.assertIsInstance(backup.FakeSource({}), backup.BarSource)


if __name__ == "__main__":
    unittest.main()
