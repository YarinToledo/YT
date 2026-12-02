"""Long-term evening closes (ltprices.py), without TWS or network: symbols, schedule, plan, rows, pacing and posting."""
import asyncio
import unittest
from datetime import date, datetime, time
from unittest import mock

import ltprices
from ltprices import Got, Pause, ib_symbol, lt_due, lt_settings, parse_plan, run_lt_prices
from pacer import Pacer

DAY = date(2026, 12, 1)  # a Tuesday


def at(d: date, hhmm: str) -> datetime:
    return datetime.combine(d, datetime.strptime(hhmm, "%H:%M").time())


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t

    async def sleep(self, s: float) -> None:
        self.t += max(0.0, s)
        await asyncio.sleep(0)


def plan_reply(symbols: list[str], open_: bool = True, hist: bool = False) -> dict:
    return {"day": DAY.isoformat(), "session": {"open": open_, "early": False, "closeEt": "16:00" if open_ else None,
                                                 "closeIsrael": "23:00" if open_ else None},
            "due": len(symbols), "symbols": [{"s": s, "ib": ib_symbol(s), "hist": hist, "tier": 0} for s in symbols]}


class FakeServer:
    def __init__(self, plan: dict, fail_posts: int = 0) -> None:
        self.plan, self.fail_posts = plan, fail_posts
        self.bodies: list[dict] = []

    async def __call__(self, body: dict) -> object:
        self.bodies.append(body)
        if body["mode"] == "price_plan":
            return self.plan
        if self.fail_posts:
            self.fail_posts -= 1
            raise RuntimeError("500 boom")
        return {"ok": True, "symbols": len(body["rows"]), "closes": 0, "repriced": 0}

    def posts(self) -> list[list[dict]]:
        return [b["rows"] for b in self.bodies if b["mode"] == "prices"]


def bars(n: int = 3) -> list[tuple[date, float]]:
    return [(date(2026, 11, 25 + i), 100.0 + i) for i in range(n)] + [(DAY, 110.0)]


def run(coro):
    return asyncio.run(coro)


class SymbolTests(unittest.TestCase):
    def test_share_classes(self):
        self.assertEqual(ib_symbol("BRK.B"), "BRK B")
        self.assertEqual(ib_symbol("BRK-B"), "BRK B")
        self.assertEqual(ib_symbol("brk.b"), "BRK B")
        self.assertEqual(ib_symbol("AAPL"), "AAPL")

    def test_rejects_non_symbols(self):
        for bad in ("", "1ABC", "A B", "AAPL;rm", "BRK..B", "BRK."):
            self.assertIsNone(ib_symbol(bad), bad)


class SettingsTests(unittest.TestCase):
    def test_off_by_default(self):
        s = lt_settings({})
        self.assertEqual((s.on, s.budget, s.pace_10m), (False, 300, 60))

    def test_values_clamped(self):
        s = lt_settings({"LT_PRICES": "1", "LT_PRICE_BUDGET": "9999", "LT_PACE_PER_10MIN": "90"})
        self.assertEqual((s.on, s.budget, s.pace_10m), (True, 2000, 60))
        s = lt_settings({"LT_PRICES": "0", "LT_PRICE_BUDGET": "lots", "LT_PACE_PER_10MIN": "0"})
        self.assertEqual((s.on, s.budget, s.pace_10m), (False, 300, 1))


class ScheduleTests(unittest.TestCase):
    def test_window_and_scan(self):
        self.assertFalse(lt_due(at(DAY, "16:44"), False, True, None, False))
        self.assertTrue(lt_due(at(DAY, "16:45"), False, True, None, False))
        self.assertFalse(lt_due(at(DAY, "16:50"), False, False, None, False))   # scan not done yet
        self.assertTrue(lt_due(at(DAY, "17:15"), False, False, None, False))    # ... from 17:15 anyway
        self.assertFalse(lt_due(at(DAY, "22:00"), False, True, None, False))

    def test_once_a_day_and_retry(self):
        self.assertFalse(lt_due(at(DAY, "18:00"), True, True, None, False))
        self.assertFalse(lt_due(at(DAY, "18:00"), False, True, None, True))
        self.assertFalse(lt_due(at(DAY, "18:00"), False, True, at(DAY, "17:40"), False))
        self.assertTrue(lt_due(at(DAY, "18:10"), False, True, at(DAY, "17:40"), False))

    def test_weekend(self):
        self.assertFalse(lt_due(at(date(2026, 12, 5), "18:00"), False, True, None, False))

    def test_timeout_ends_at_window(self):
        self.assertEqual(ltprices.run_timeout(at(DAY, "21:00")), 3600.0)


class PlanTests(unittest.TestCase):
    def test_parses_and_caps_budget(self):
        p = parse_plan(plan_reply(["AAPL", "BRK.B", "MSFT"], hist=True), 2)
        self.assertEqual([(x.s, x.ib, x.hist) for x in p.symbols], [("AAPL", "AAPL", True), ("BRK.B", "BRK B", True)])
        self.assertEqual(p.close_et, time(16, 0))
        self.assertEqual(ltprices.duration_for(p.symbols[0]), "5 Y")

    def test_drops_bad_symbols(self):
        r = plan_reply(["AAPL"])
        r["symbols"] += [{"s": "x y", "ib": "X Y"}, "junk", {"s": "AAPL", "ib": "AAPL"}, {"s": "GOOG", "ib": "GO;OG"}]
        p = parse_plan(r, 300)
        self.assertEqual([(x.s, x.ib) for x in p.symbols], [("AAPL", "AAPL"), ("GOOG", "GOOG")])
        self.assertEqual(ltprices.duration_for(p.symbols[0]), "10 D")

    def test_rejects_bad_shape(self):
        for bad in (None, [], {"day": "x", "session": {"open": True}}, {"day": "2026-12-01"},
                    {"day": "2026-12-01", "session": {"open": "yes"}}):
            self.assertIsNone(parse_plan(bad, 300))


class RowTests(unittest.TestCase):
    def setUp(self):
        self.plan = parse_plan(plan_reply(["AAPL"]), 300)
        self.p = self.plan.symbols[0]

    def test_today_only_once_final(self):
        early = ltprices.row_for(self.p, Got(bars()), self.plan, at(DAY, "16:10"))
        self.assertEqual(early["bars"][-1][0], "2026-11-27")
        late = ltprices.row_for(self.p, Got(bars()), self.plan, at(DAY, "16:45"))
        self.assertEqual(late, {"s": "AAPL", "bars": [["2026-11-25", 100.0], ["2026-11-26", 101.0],
                                                      ["2026-11-27", 102.0], ["2026-12-01", 110.0]]})

    def test_bad_closes_and_future_days_dropped(self):
        got = Got([(date(2026, 11, 30), 0.0), (date(2026, 11, 27), float("nan")), (date(2026, 12, 2), 5.0),
                   (date(2026, 11, 26), 12.345678)])
        self.assertEqual(ltprices.row_for(self.p, got, self.plan, at(DAY, "18:00"))["bars"], [["2026-11-26", 12.3457]])

    def test_errors(self):
        self.assertEqual(ltprices.row_for(self.p, Got(code=200, message="No security definition"), self.plan,
                                          at(DAY, "18:00")), {"s": "AAPL", "bars": [], "err": "no_contract"})
        self.assertEqual(ltprices.row_for(self.p, Got(code=162, message="HMDS query returned no data"), self.plan,
                                          at(DAY, "18:00"))["err"], "162")
        self.assertEqual(ltprices.row_for(self.p, Got(), self.plan, at(DAY, "18:00"))["err"], "no_data")


class RunTests(unittest.TestCase):
    def run_with(self, server: FakeServer, fetch, clock: Clock | None = None, cap: int = 60, budget: int = 300) -> dict:
        clock = clock or Clock()
        return run(run_lt_prices(server, fetch, budget=budget, pacer=Pacer(cap, clock=clock), pause=Pause(clock),
                                 now=lambda: at(DAY, "18:00"), sleep=clock.sleep))

    def test_closed_session_is_done(self):
        server = FakeServer(plan_reply([], open_=False))
        fetch = mock.AsyncMock()
        out = self.run_with(server, fetch)
        self.assertTrue(out["ok"] and out["closed"])
        fetch.assert_not_called()
        self.assertEqual(server.posts(), [])

    def test_posts_at_most_25_rows(self):
        syms = [f"S{i:03d}" for i in range(60)]
        server = FakeServer(plan_reply(syms))

        async def fetch(ib, dur):
            return Got(bars())
        out = self.run_with(server, fetch)
        self.assertTrue(out["ok"])
        self.assertEqual(server.bodies[0], {"mode": "price_plan", "budget": 300})
        self.assertEqual([len(p) for p in server.posts()], [25, 25, 10])
        self.assertEqual(sorted(r["s"] for p in server.posts() for r in p), syms)
        self.assertEqual(out["posted"], 60)
        self.assertEqual(out["closes"], 240)

    def test_pacer_keeps_60_per_600_s(self):
        clock = Clock()
        times: list[float] = []

        async def fetch(ib, dur):
            times.append(clock.t)
            return Got(bars())
        out = self.run_with(FakeServer(plan_reply([f"S{i:03d}" for i in range(150)])), fetch, clock)
        self.assertEqual(out["fetched"], 150)
        for t in times:
            self.assertLessEqual(sum(1 for u in times if t <= u < t + 600), 60)

    def test_pacing_error_pauses_and_retries_once(self):
        clock = Clock()
        calls: list[tuple[str, float]] = []

        async def fetch(ib, dur):
            calls.append((ib, clock.t))
            if ib == "BAD":
                return Got(code=162, message="Historical Market Data Service error message:API historical data query cancelled: pacing violation")
            return Got(bars())
        server = FakeServer(plan_reply(["BAD", "AAPL"]))
        out = run(run_lt_prices(server, fetch, pacer=Pacer(60, clock=clock), pause=Pause(clock), now=lambda: at(DAY, "18:00"),
                                sleep=clock.sleep, concurrency=1))
        self.assertEqual([c[0] for c in calls], ["BAD", "AAPL", "BAD"])
        self.assertGreaterEqual(calls[1][1] - calls[0][1], 600)
        self.assertEqual(out["pacing"], 2)
        self.assertEqual([r["s"] for p in server.posts() for r in p], ["AAPL"])

    def test_no_contract_posted(self):
        async def fetch(ib, dur):
            return Got(code=200, message="No security definition has been found") if ib == "ZZZZ" else Got(bars())
        server = FakeServer(plan_reply(["ZZZZ", "BRK.B"]))
        out = self.run_with(server, fetch)
        rows = {r["s"]: r for p in server.posts() for r in p}
        self.assertEqual(rows["ZZZZ"], {"s": "ZZZZ", "bars": [], "err": "no_contract"})
        self.assertEqual(len(rows["BRK.B"]["bars"]), 4)
        self.assertEqual(out["no_contract"], 1)

    def test_ib_symbol_and_duration_passed(self):
        seen = []

        async def fetch(ib, dur):
            seen.append((ib, dur))
            return Got(bars())
        self.run_with(FakeServer(plan_reply(["BRK.B"], hist=True)), fetch)
        self.assertEqual(seen, [("BRK B", "5 Y")])

    def test_deferred_not_posted_and_the_day_stays_open(self):
        async def fetch(ib, dur):
            return Got(deferred=True)
        server = FakeServer(plan_reply(["AAPL"]))
        out = self.run_with(server, fetch)
        self.assertFalse(out["ok"])
        self.assertEqual((out["deferred"], server.posts()), (1, []))

    def test_a_few_deferred_still_done(self):
        syms = [f"S{i:03d}" for i in range(40)]

        async def fetch(ib, dur):
            return Got(deferred=True) if ib == "S000" else Got(bars())
        out = self.run_with(FakeServer(plan_reply(syms)), fetch)
        self.assertEqual(out["deferred"], 1)
        self.assertTrue(out["ok"])

    def test_lost_connection_is_transient_not_no_data(self):
        async def fetch(ib, dur):
            raise ConnectionError("Not connected")
        server = FakeServer(plan_reply(["AAPL", "MSFT", "SPY", "QQQ", "IWM"]))
        out = self.run_with(server, fetch)
        self.assertFalse(out["ok"])
        self.assertEqual((out["transient"], out["errors"], out["rows"]), (5, 0, 0))
        self.assertEqual(server.posts(), [])

        async def gone(ib, dur):
            return Got(transient=True, message="not connected")
        self.assertFalse(self.run_with(FakeServer(plan_reply(["AAPL"])), gone)["ok"])

    def test_not_ready_uses_no_pacer_slot(self):
        clock = Clock()
        pacer = Pacer(60, clock=clock)
        fetch = mock.AsyncMock()
        out = run(run_lt_prices(FakeServer(plan_reply(["AAPL", "MSFT"])), fetch, pacer=pacer, pause=Pause(clock),
                                now=lambda: at(DAY, "18:00"), sleep=clock.sleep, ready=lambda: False))
        fetch.assert_not_called()
        self.assertEqual(out["transient"], 2)
        self.assertFalse(out["ok"])
        self.assertTrue(run(pacer.acquire("x", "x", 1, 0, clock.sleep)))

    def test_second_pacing_error_counted_and_day_open(self):
        clock = Clock()

        async def fetch(ib, dur):
            return Got(code=162, message="pacing violation")
        out = run(run_lt_prices(FakeServer(plan_reply(["BAD"])), fetch, pacer=Pacer(60, clock=clock), pause=Pause(clock),
                                now=lambda: at(DAY, "18:00"), sleep=clock.sleep, concurrency=1))
        self.assertEqual((out["pacing"], out["dropped"]), (2, 1))
        self.assertFalse(out["ok"])

    def test_deadline_posts_what_was_fetched(self):
        times = iter([at(DAY, "21:57")] * 3 + [at(DAY, "21:58")] * 100)
        server = FakeServer(plan_reply([f"S{i:03d}" for i in range(10)]))

        async def fetch(ib, dur):
            return Got(bars())
        clock = Clock()
        out = run(run_lt_prices(server, fetch, pacer=Pacer(60, clock=clock), pause=Pause(clock), now=lambda: next(times),
                                sleep=clock.sleep, concurrency=1, deadline=ltprices.run_deadline(at(DAY, "21:50"))))
        self.assertGreater(out["left"], 0)
        self.assertEqual(out["posted"], out["rows"])
        self.assertGreater(out["posted"], 0)
        self.assertFalse(out["ok"])
        self.assertEqual(ltprices.run_deadline(at(DAY, "18:00")), at(DAY, "21:58"))

    def test_cancel_posts_fetched_rows(self):
        server = FakeServer(plan_reply([f"S{i:03d}" for i in range(10)]))
        clock = Clock()

        async def fetch(ib, dur):
            if ib == "S005":
                await asyncio.sleep(3600)
            return Got(bars())

        async def go():
            await asyncio.wait_for(run_lt_prices(server, fetch, pacer=Pacer(60, clock=clock), pause=Pause(clock),
                                                 now=lambda: at(DAY, "18:00"), sleep=clock.sleep, concurrency=1), 0.2)
        with self.assertRaises(asyncio.TimeoutError):
            run(go())
        self.assertEqual(sorted(r["s"] for p in server.posts() for r in p), [f"S{i:03d}" for i in range(5)])

    def test_failures_leave_the_day_open(self):
        async def fetch(ib, dur):
            return Got(bars())
        out = self.run_with(FakeServer(plan_reply(["AAPL"]), fail_posts=1), fetch)
        self.assertFalse(out["ok"])
        self.assertEqual(out["post_failed"], 1)

        async def boom(body):
            raise RuntimeError("401")
        self.assertFalse(self.run_with(boom, fetch)["ok"])
        self.assertFalse(self.run_with(FakeServer({"nope": 1}), fetch)["ok"])


class WorkerWiringTests(unittest.TestCase):
    """LT_PRICES unset: the worker never starts the job; set: it starts in the window."""

    def test_off_by_default(self):
        import worker
        d = worker.new_day(DAY, worker.NyseCalendar.load(), at(DAY, "00:00"), day_plan_on=False)
        d.done.add("daily")
        with mock.patch.object(worker, "LT", ltprices.LtSettings()):
            self.assertFalse(worker.lt_prices_due(at(DAY, "18:00"), d, lambda n: False))
        with mock.patch.object(worker, "LT", ltprices.LtSettings(on=True)):
            self.assertTrue(worker.lt_prices_due(at(DAY, "18:00"), d, lambda n: False))
            self.assertFalse(worker.lt_prices_due(at(DAY, "18:00"), d, lambda n: n == "lt_prices"))

    def test_job_marks_done_only_on_success(self):
        import worker
        d = worker.new_day(DAY, worker.NyseCalendar.load(), at(DAY, "00:00"), day_plan_on=False)
        with mock.patch.object(worker, "run_lt", mock.AsyncMock(return_value={"ok": False})):
            run(worker.job_lt_prices(None, d))
        self.assertNotIn("lt_prices", d.done)
        with mock.patch.object(worker, "run_lt", mock.AsyncMock(return_value={"ok": True, "posted": 7})):
            run(worker.job_lt_prices(None, d))
        self.assertIn("lt_prices", d.done)
        self.assertEqual(d.jobs["lt_prices"]["n"], 7)

    def test_lt_fetch_matches_errors_by_request_and_checks_the_link(self):
        import worker

        class FakeIB:
            def __init__(self, connected=True):
                self.connected, self.handlers = connected, []
                self.errorEvent = self

            def __iadd__(self, h):
                self.handlers.append(h)
                return self

            def __isub__(self, h):
                self.handlers.remove(h)
                return self

            def isConnected(self):
                return self.connected

            async def reqHistoricalDataAsync(self, contract, **kw):
                other = worker.stock(contract.symbol)   # a day job's request for the same ticker
                for h in list(self.handlers):
                    h(1, 200, "No security definition", other)
                    h(2, 162, "HMDS query returned no data", contract)
                return []

        async def no_wait(*a, **k):
            return True
        with mock.patch.object(worker.PACER, "acquire", no_wait), mock.patch.object(worker.asyncio, "sleep", mock.AsyncMock()):
            got = run(worker.lt_fetch(FakeIB(), "SPY", "10 D"))
            self.assertEqual((got.code, got.transient), (162, False))
            off = run(worker.lt_fetch(FakeIB(connected=False), "SPY", "10 D"))
            self.assertTrue(off.transient)
            with mock.patch.dict(worker.LINK, {"ok": False}):
                self.assertTrue(run(worker.lt_fetch(FakeIB(), "SPY", "10 D")).transient)

    def test_due_jobs_unchanged(self):
        import worker
        d = worker.new_day(DAY, worker.NyseCalendar.load(), at(DAY, "00:00"), day_plan_on=False)
        self.assertNotIn("lt_prices", worker.due_jobs(at(DAY, "18:00"), d, worker.Settings()))


if __name__ == "__main__":
    unittest.main()
