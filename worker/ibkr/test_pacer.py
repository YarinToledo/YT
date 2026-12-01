import asyncio
import random
import unittest

from pacer import P0, P1, P2, P3, Pacer, is_pacing_error


class FakeClock:
    def __init__(self, t: float = 1_000.0) -> None:
        self.t = t

    def __call__(self) -> float:
        return self.t

    def advance(self, s: float) -> None:
        self.t += s

    async def sleep(self, s: float) -> None:
        self.t += s


def key(sym: str, duration: str = "1 D") -> str:
    return f"{sym}|{duration}|5 mins"


class PacerTests(unittest.TestCase):
    def test_at_most_54_requests_in_600_seconds(self):
        c = FakeClock()
        p = Pacer(54, clock=c)
        granted = 0
        for i in range(300):  # one distinct request per second for 5 minutes
            granted += p.try_acquire(key(f"S{i}"), f"S{i}")
            c.advance(1)
        self.assertEqual(granted, 54)
        self.assertEqual(p.used(), 54)

    def test_no_600_second_window_ever_holds_more_than_the_cap(self):
        c = FakeClock()
        p = Pacer(54, clock=c)
        rnd = random.Random(7)
        sent: list[float] = []
        for i in range(3_000):
            if p.try_acquire(key(f"S{i}"), f"S{i % 40}", rnd.choice([P0, P1])):
                sent.append(c())
            c.advance(rnd.choice([0.1, 0.5, 1, 3, 10]))
        self.assertGreater(len(sent), 54 * 3)  # the window slides: later requests go through
        for i, t in enumerate(sent):
            self.assertLessEqual(sum(1 for u in sent[i:] if u - t < 600), 54)

    def test_a_slot_frees_when_the_oldest_request_leaves_the_window(self):
        c = FakeClock()
        p = Pacer(54, clock=c)
        for i in range(54):
            self.assertTrue(p.try_acquire(key(f"S{i}"), f"S{i}"))
        self.assertEqual(p.wait_time(key("X"), "X"), 600)
        c.advance(599.9)
        self.assertFalse(p.try_acquire(key("X"), "X"))
        c.advance(0.1)
        self.assertTrue(p.try_acquire(key("X"), "X"))

    def test_identical_request_within_15_seconds_is_refused(self):
        c = FakeClock()
        p = Pacer(54, clock=c)
        self.assertTrue(p.try_acquire(key("AAPL"), "AAPL"))
        c.advance(14.9)
        self.assertFalse(p.try_acquire(key("AAPL"), "AAPL"))
        self.assertTrue(p.try_acquire(key("AAPL", "3 D"), "AAPL"))  # a different request for the same contract
        c.advance(0.1)
        self.assertTrue(p.try_acquire(key("AAPL"), "AAPL"))

    def test_at_most_five_requests_per_contract_in_two_seconds(self):
        c = FakeClock()
        p = Pacer(54, clock=c)
        for d in ["1 D", "2 D", "3 D", "4 D", "5 D"]:
            self.assertTrue(p.try_acquire(key("NVDA", d), "NVDA"))
        self.assertFalse(p.try_acquire(key("NVDA", "6 D"), "NVDA"))
        self.assertTrue(p.try_acquire(key("AMD"), "AMD"))
        c.advance(2)
        self.assertTrue(p.try_acquire(key("NVDA", "6 D"), "NVDA"))

    def test_cap_halved_for_ten_minutes_after_a_pacing_error(self):
        c = FakeClock()
        p = Pacer(54, clock=c)
        self.assertTrue(p.note_error(162, "Historical Market Data Service error message:Historical data request pacing violation"))
        self.assertEqual(p.cap(), 27)
        granted = sum(p.try_acquire(key(f"S{i}"), f"S{i}") for i in range(40))
        self.assertEqual(granted, 27)
        c.advance(600)
        self.assertEqual(p.cap(), 54)
        self.assertEqual(p.budget()["cap_10m"], 54)

    def test_only_pacing_messages_count_as_pacing_errors(self):
        self.assertFalse(is_pacing_error(162, "Historical Market Data Service error message:HMDS query returned no data: X"))
        self.assertFalse(is_pacing_error(366, "No historical data query found for ticker id:12"))
        self.assertTrue(is_pacing_error(366, "pacing violation"))
        self.assertTrue(is_pacing_error(162, ""))
        self.assertFalse(is_pacing_error(2104, "Market data farm connection is OK"))
        p = Pacer(54, clock=FakeClock())
        self.assertFalse(p.note_error(162, "HMDS query returned no data"))
        self.assertEqual(p.cap(), 54)

    def test_discovery_pauses_during_the_penalty_and_candidates_keep_a_reserve(self):
        c = FakeClock()
        p = Pacer(54, clock=c)
        for i in range(44):
            self.assertTrue(p.try_acquire(key(f"S{i}"), f"S{i}", P1))
        self.assertFalse(p.try_acquire(key("D"), "D", P3))         # 10 free: P3 keeps 10 in reserve
        self.assertTrue(p.try_acquire(key("C1"), "C1", P2))        # P2 keeps 4
        for i in range(5):
            p.try_acquire(key(f"C{i + 2}"), f"C{i + 2}", P2)
        self.assertEqual(p.used(), 50)
        self.assertFalse(p.try_acquire(key("C9"), "C9", P2))
        self.assertTrue(p.try_acquire(key("PLAN"), "PLAN", P1))   # plans may use the reserve
        c.advance(600)
        p.note_error(162, "pacing violation")
        self.assertIsNone(p.wait_time(key("D"), "D", P3))
        self.assertTrue(p.try_acquire(key("PLAN2"), "PLAN2", P1))

    def test_acquire_waits_for_p0_but_defers_p2(self):
        c = FakeClock()
        p = Pacer(54, clock=c)
        for i in range(54):
            p.try_acquire(key(f"S{i}"), f"S{i}")
            c.advance(1)  # the first request leaves the window at t0 + 600 = now + 546
        c.advance(546 - 50)  # 50 s before a slot frees

        async def run():
            p2 = await p.acquire(key("CAND"), "CAND", P2, sleep=c.sleep)
            p0 = await p.acquire(key("GAP"), "GAP", P0, sleep=c.sleep)
            return p2, p0

        p2, p0 = asyncio.run(run())
        self.assertFalse(p2)
        self.assertTrue(p0)
        self.assertIn("CAND", p.budget()["deferred"])

    def test_acquire_gives_up_after_its_wait_limit(self):
        c = FakeClock()
        p = Pacer(54, clock=c)
        for i in range(54):
            p.try_acquire(key(f"S{i}"), f"S{i}")
        ok = asyncio.run(p.acquire(key("PLAN"), "PLAN", P1, sleep=c.sleep))  # needs 600 s, P1 waits 30 s
        self.assertFalse(ok)
        ok = asyncio.run(p.acquire(key("BATCH"), "BATCH", P1, max_wait=900, sleep=c.sleep))
        self.assertTrue(ok)

    def test_budget_shape(self):
        c = FakeClock()
        p = Pacer(54, clock=c)
        p.try_acquire(key("A"), "A")
        p.try_acquire(key("A"), "A")
        self.assertEqual(p.budget(), {"used_10m": 1, "cap_10m": 54, "deferred": ["A"]})
        c.advance(600)
        self.assertEqual(p.budget(), {"used_10m": 0, "cap_10m": 54, "deferred": []})


if __name__ == "__main__":
    unittest.main()
