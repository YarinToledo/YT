import asyncio
import heapq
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


class VirtualTime:
    """Many tasks sharing one fake clock: a sleep wakes when the clock reaches it, and the clock jumps to the next wake
    once every task is asleep. So concurrent waiters race for freed slots the way they do in the worker."""

    def __init__(self, t: float = 1_000.0) -> None:
        self.t = t
        self._wakes: list[tuple[float, int, asyncio.Future]] = []
        self._seq = 0

    def __call__(self) -> float:
        return self.t

    async def sleep(self, s: float) -> None:
        fut = asyncio.get_running_loop().create_future()
        self._seq += 1
        heapq.heappush(self._wakes, (self.t + max(0.0, s), self._seq, fut))
        await fut

    async def run(self, *coros) -> list:
        tasks = [asyncio.ensure_future(c) for c in coros]
        while True:
            for _ in range(20):
                await asyncio.sleep(0)
            if all(t.done() for t in tasks):
                return [t.result() for t in tasks]
            when, _, fut = heapq.heappop(self._wakes)
            self.t = max(self.t, when)
            fut.set_result(None)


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


class WaitingLineTests(unittest.TestCase):
    """Requests that wait are served by priority, then in arrival order (review findings 1-3)."""

    def test_a_waiting_batch_keeps_its_slots_from_later_requests(self):
        """The opening bars (46 symbols, P1, 15 minutes each) are not overtaken by the hot snapshot's requests that
        arrive while they wait: with no line, both slept to the same freed slots and hot won about half of them."""
        vt = VirtualTime()
        p = Pacer(54, clock=vt)
        for i in range(20):  # the earlier hot snapshot and cycle, one a second: they leave the window at t0+600 … +619
            p.try_acquire(key(f"OLD{i}"), f"OLD{i}")
            vt.t += 1
        vt.t += 300
        granted: list[tuple[str, float]] = []

        async def req(sym: str, prio: int, wait: float | None, delay: float = 0.0) -> bool:
            if delay:
                await vt.sleep(delay)
            ok = await p.acquire(key(sym), sym, prio, max_wait=wait, sleep=vt.sleep)
            if ok:
                granted.append((sym, vt.t))
            return ok

        opening = [req(f"OPEN{i}", P1, 900) for i in range(46)]
        # hot (P1, 30 s) arrives between two freed slots, so with no line it woke before the opening's waiters
        hot = [req(f"HOT{i}", P1, None, delay=280.5) for i in range(15)]
        cand = [req(f"CAND{i}", P2, None, delay=281) for i in range(5)]           # P2 never waits
        results = asyncio.run(vt.run(*opening, *hot, *cand))
        self.assertTrue(all(results[:46]), "every opening request gets a slot")
        names = [s for s, _ in granted]
        # 34 slots at once, the other 12 in the first 12 slots the old requests free (t0 + 600 … 611) …
        self.assertLessEqual(max(t for s, t in granted if s.startswith("OPEN")), 1_000 + 611 + 1)
        self.assertEqual([s for s in names if s.startswith("OPEN")], [f"OPEN{i}" for i in range(46)])  # in order
        # … and hot gets only what is left of those 20 slots; the candidates (P2, 4 kept) get none
        self.assertEqual(sum(1 for s in names if s.startswith("HOT")), 20 - 12)
        self.assertFalse(any(s.startswith("CAND") for s in names))

    def test_a_long_after_close_scan_is_served_in_its_order(self):
        """183 symbols, each allowed SCAN_WAIT (35 min): all of them get a slot, the index ETFs first. With the
        15-minute wait, everything past two windows (108) was refused at once, index ETFs included."""
        vt = VirtualTime()
        p = Pacer(54, clock=vt)
        order = ["QQQ", "SPY", "IWM"] + [f"S{i}" for i in range(180)]
        granted: list[str] = []

        async def req(sym: str, wait: float) -> bool:
            ok = await p.acquire(key(sym, "1 Y"), sym, P1, max_wait=wait, sleep=vt.sleep)
            if ok:
                granted.append(sym)
            return ok

        self.assertTrue(all(asyncio.run(vt.run(*(req(s, 35 * 60) for s in order)))))
        self.assertEqual(granted, order)

        vt2 = VirtualTime()
        p = Pacer(54, clock=vt2)
        vt = vt2
        granted.clear()
        results = asyncio.run(vt.run(*(req(s, 15 * 60) for s in order)))
        self.assertEqual(sum(results), 108)
        self.assertEqual(granted, order[:108])  # the refused ones are the last in order, never the index ETFs

    def test_a_p0_request_goes_before_waiting_p1_requests(self):
        vt = VirtualTime()
        p = Pacer(54, clock=vt)
        for i in range(54):
            p.try_acquire(key(f"S{i}"), f"S{i}")
            vt.t += 1
        granted: list[str] = []

        async def req(sym: str, prio: int, wait: float | None, delay: float = 0.0) -> None:
            if delay:
                await vt.sleep(delay)
            if await p.acquire(key(sym), sym, prio, max_wait=wait, sleep=vt.sleep):
                granted.append(sym)

        asyncio.run(vt.run(*(req(f"B{i}", P1, 900) for i in range(5)), req("GAP", P0, None, delay=500)))
        self.assertEqual(granted[0], "GAP")
        self.assertEqual(granted[1:], [f"B{i}" for i in range(5)])
        self.assertEqual(p.waiting(), 0)

    def test_candidates_do_not_take_slots_a_waiting_request_needs(self):
        c = FakeClock()
        p = Pacer(54, clock=c)
        for i in range(54):
            p.try_acquire(key(f"S{i}"), f"S{i}")
        p._line.append((P1, 1))  # a batch request waiting for the next slot
        c.advance(600)            # every slot frees
        self.assertTrue(p.try_acquire(key("P"), "P", P2))   # 54 free: one for the waiter, plenty left
        for i in range(48):
            p.try_acquire(key(f"T{i}"), f"T{i}", P2)
        self.assertEqual(p.used(), 49)
        self.assertFalse(p.try_acquire(key("X"), "X", P2))  # 50 is P2's limit (4 kept): no more


if __name__ == "__main__":
    unittest.main()
