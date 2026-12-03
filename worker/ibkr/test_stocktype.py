"""Stock types (stocktype.py) and the stock_type field of the daily_scan and session_bars payloads, without TWS."""
import asyncio
import json
import os
import tempfile
import unittest
from types import SimpleNamespace as NS
from unittest import mock

import worker
from stocktype import NEG_TTL_S, TTL_S, NoAnswer, StockTypes, ib_fetch, normalize, pick_type
from test_worker import DAY, at, calendar, fetched, run


def detail(stock_type: str, primary: str = "") -> NS:
    return NS(stockType=stock_type, contract=NS(primaryExchange=primary))


def contract(sym: str, primary: str = "") -> NS:
    return NS(symbol=sym, primaryExchange=primary)


class Clock:
    def __init__(self, t: float = 1_000_000.0) -> None:
        self.t = t

    def __call__(self) -> float:
        return self.t


class FakeFetch:
    """reqContractDetails stand-in: symbol → details list, or an exception to raise, or "hang" (never answers)."""

    def __init__(self, replies: dict) -> None:
        self.replies = replies
        self.calls: list[str] = []

    async def __call__(self, c):
        self.calls.append(c.symbol)
        r = self.replies.get(c.symbol, [])
        if r == "hang":
            await asyncio.sleep(3600)
        if isinstance(r, Exception):
            raise r
        return r


async def no_sleep(_s: float) -> None:
    return None


class FakeEvent:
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


class ErrorIB:
    """Acts like ib_async with RaiseRequestErrors off: an error for a request ends it with [] and then emits
    errorEvent(reqId, code, msg, contract) with the request's own contract object. replies: symbol → details list,
    or (code, msg) for an error."""

    def __init__(self, replies: dict) -> None:
        self.replies = replies
        self.errorEvent = FakeEvent()
        self.sent: list[str] = []
        self.req_id = 0

    def isConnected(self):
        return True

    def reqContractDetailsAsync(self, con):
        self.req_id += 1
        rid = self.req_id
        self.sent.append(con.symbol)
        fut = asyncio.get_event_loop().create_future()
        r = self.replies.get(con.symbol, [])

        def answer():
            if isinstance(r, tuple):
                self.errorEvent.emit(rid, 2104, "Market data farm connection is OK", None)  # unrelated warning
                fut.set_result([])
                self.errorEvent.emit(rid, r[0], r[1], con)
            else:
                fut.set_result(r)
        asyncio.get_event_loop().call_soon(answer)
        return fut


class StockTypesTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.tmp.name, ".stock_types.json")
        self.clock = Clock()

    def tearDown(self):
        self.tmp.cleanup()

    def cache(self) -> StockTypes:
        return StockTypes(self.path, clock=self.clock)

    def lookup(self, st: StockTypes, contracts, fetch, **kw) -> int:
        return run(st.lookup(contracts, fetch, sleep=no_sleep, **kw))

    def test_normalize_and_pick(self):
        self.assertEqual(normalize(" etf "), "ETF")
        self.assertIsNone(normalize(""))
        self.assertIsNone(normalize(None))
        self.assertIsNone(pick_type([]))
        self.assertEqual(pick_type([detail("COMMON"), detail("ETF")]), "COMMON")
        self.assertEqual(pick_type([detail("COMMON", "NYSE"), detail("ETF", "ARCA")], "ARCA"), "ETF")
        self.assertEqual(pick_type([detail("ADR", "NYSE")], "NASDAQ"), "ADR")  # no match: the first detail
        self.assertIsNone(pick_type([detail("")]))

    def test_miss_then_hit_from_disk(self):
        fetch = FakeFetch({"SPY": [detail("ETF", "ARCA")], "AAPL": [detail("COMMON", "NASDAQ")]})
        st = self.cache()
        self.assertIsNone(st.get("SPY"))
        self.assertEqual(self.lookup(st, [contract("SPY", "ARCA"), contract("AAPL"), contract("SPY")], fetch), 2)
        self.assertEqual(fetch.calls, ["SPY", "AAPL"])  # one request per symbol
        self.assertEqual((st.get("SPY"), st.get("AAPL")), ("ETF", "COMMON"))
        with open(self.path) as fh:
            self.assertEqual(json.load(fh)["symbols"]["SPY"]["t"], "ETF")
        again = StockTypes(self.path, clock=self.clock)  # a restart reads the file
        self.assertEqual(again.get("SPY"), "ETF")
        self.assertEqual(self.lookup(again, [contract("SPY"), contract("AAPL")], fetch), 0)
        self.assertEqual(fetch.calls, ["SPY", "AAPL"])  # cache hits: no request

    def test_ttl(self):
        fetch = FakeFetch({"SPY": [detail("ETF")], "ZZZZ": []})
        st = self.cache()
        self.lookup(st, [contract("SPY"), contract("ZZZZ")], fetch)
        self.assertTrue(st.fresh("ZZZZ"))   # no details: cached as unknown …
        self.assertIsNone(st.get("ZZZZ"))
        self.clock.t += NEG_TTL_S + 1       # … for NEG_TTL_S
        self.assertFalse(st.fresh("ZZZZ"))
        self.assertEqual(st.get("SPY"), "ETF")
        self.clock.t += TTL_S               # a found type lasts TTL_S
        self.assertIsNone(st.get("SPY"))
        self.lookup(st, [contract("SPY")], fetch)
        self.assertEqual(fetch.calls.count("SPY"), 2)
        self.assertEqual(st.get("SPY"), "ETF")

    def test_failure_and_timeout_give_none_and_are_not_cached(self):
        fetch = FakeFetch({"BAD": RuntimeError("lost connection"), "SLOW": "hang", "OK": [detail("COMMON")]})
        st = self.cache()
        n = self.lookup(st, [contract("BAD"), contract("SLOW"), contract("OK")], fetch, timeout_s=0.01)
        self.assertEqual(n, 1)
        self.assertEqual((st.get("BAD"), st.get("SLOW"), st.get("OK")), (None, None, "COMMON"))
        self.assertFalse(st.fresh("BAD") or st.fresh("SLOW"))  # asked again next run
        self.assertEqual(st.missing([contract("BAD"), contract("OK")])[0].symbol, "BAD")

    def test_failures_in_a_row_end_the_run(self):
        fetch = FakeFetch({s: RuntimeError("x") for s in "ABCDE"})
        st = self.cache()
        self.lookup(st, [contract(s) for s in "ABCDE"], fetch)
        self.assertEqual(fetch.calls, ["A", "B", "C"])

    def test_budget_and_max_and_spacing(self):
        fetch = FakeFetch({s: [detail("COMMON")] for s in "ABCDE"})
        st = self.cache()
        sleeps: list[float] = []

        async def sleep(s):
            sleeps.append(s)

        run(st.lookup([contract(s) for s in "ABCDE"], fetch, max_n=3, gap_s=0.25, sleep=sleep))
        self.assertEqual(fetch.calls, ["A", "B", "C"])
        self.assertEqual(sleeps, [0.25, 0.25])  # paced: a gap between requests
        t = iter([0.0, 0.0, 200.0])
        run(st.lookup([contract(s) for s in "DE"], fetch, budget_s=100, sleep=no_sleep, monotonic=lambda: next(t)))
        self.assertEqual(fetch.calls, ["A", "B", "C", "D"])  # E: past the budget

    def test_corrupt_cache_file_is_empty(self):
        with open(self.path, "w") as fh:
            fh.write("{not json")
        st = self.cache()
        self.assertIsNone(st.get("SPY"))
        self.lookup(st, [contract("SPY")], FakeFetch({"SPY": [detail("ETF")]}))
        self.assertEqual(StockTypes(self.path, clock=self.clock).get("SPY"), "ETF")

    def test_start_runs_in_background_once(self):
        fetch = FakeFetch({"SPY": [detail("ETF")]})
        st = self.cache()

        async def go():
            t1 = st.start([contract("SPY")], fetch, sleep=no_sleep)
            t2 = st.start([contract("SPY")], fetch, sleep=no_sleep)  # a run is still going
            self.assertIsNotNone(t1)
            self.assertIsNone(t2)
            await t1
            self.assertIsNone(st.start([contract("SPY")], fetch))  # all cached
        run(go())
        self.assertEqual(fetch.calls, ["SPY"])


class IbFetchErrorTests(unittest.TestCase):
    """W1: ib_async turns a request error into [] (RaiseRequestErrors off); only error 200 means 'no details'."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.tmp.name, ".stock_types.json")

    def tearDown(self):
        self.tmp.cleanup()

    def test_no_definition_is_cached_as_unknown(self):
        ib = ErrorIB({"ZZZZ": (200, "No security definition has been found for the request"),
                      "SPY": [detail("ETF", "ARCA")]})
        st = StockTypes(self.path)
        self.assertEqual(run(st.lookup([contract("ZZZZ"), contract("SPY")], ib_fetch(ib), sleep=no_sleep)), 2)
        self.assertTrue(st.fresh("ZZZZ"))
        self.assertIsNone(st.get("ZZZZ"))
        self.assertEqual(st.get("SPY"), "ETF")
        self.assertEqual(ib.errorEvent.handlers, [])  # unsubscribed after each request

    def test_other_errors_are_failures_not_cached(self):
        outage = (162, "Historical/contract service error: server disconnected")
        ib = ErrorIB({s: outage for s in "ABCDE"})
        st = StockTypes(self.path)
        self.assertEqual(run(st.lookup([contract(s) for s in "ABCDE"], ib_fetch(ib), sleep=no_sleep)), 0)
        self.assertEqual(ib.sent, ["A", "B", "C"])  # MAX_FAILS stops the run
        self.assertFalse(any(st.fresh(s) for s in "ABCDE"))  # nothing cached as unknown
        self.assertFalse(os.path.exists(self.path))
        self.assertEqual(ib.errorEvent.handlers, [])

    def test_fetch_raises_no_answer_on_error(self):
        ib = ErrorIB({"A": (322, "Error processing request")})
        with self.assertRaises(NoAnswer):
            run(ib_fetch(ib)(contract("A")))

    def test_empty_answer_without_error_is_no_details(self):
        self.assertEqual(run(ib_fetch(ErrorIB({}))(contract("A"))), [])

    def test_request_error_200_when_raising_is_on(self):
        class RequestError(Exception):
            def __init__(self, code):
                self.code = code

        class RaisingIB(ErrorIB):
            def reqContractDetailsAsync(self, con):
                code = self.replies[con.symbol]

                async def go():
                    raise RequestError(code)
                return go()

        self.assertEqual(run(ib_fetch(RaisingIB({"A": 200}))(contract("A"))), [])
        with self.assertRaises(RequestError):
            run(ib_fetch(RaisingIB({"A": 504}))(contract("A")))


class ConcurrentSaveTests(unittest.TestCase):
    """W2: two processes share .stock_types.json; a save never drops the other's entries."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.tmp.name, ".stock_types.json")

    def tearDown(self):
        self.tmp.cleanup()

    def test_save_merges_with_disk(self):
        live = StockTypes(self.path, clock=Clock(1_000_000.0))
        live.put("OLD", "COMMON")
        live.save()
        self.assertEqual(live.get("OLD"), "COMMON")         # live worker has loaded the file
        scan = StockTypes(self.path, clock=Clock(1_000_100.0))  # a `--daily-scan` process
        for s in ("AAA", "BBB"):
            scan.put(s, "ETF")
        scan.save()
        live.clock = Clock(1_000_200.0)
        live.put("CCC", "ADR")
        live.save()                                          # must not write its old copy over AAA/BBB
        on_disk = StockTypes(self.path, clock=Clock(1_000_300.0))
        self.assertEqual({s: on_disk.get(s) for s in ("OLD", "AAA", "BBB", "CCC")},
                         {"OLD": "COMMON", "AAA": "ETF", "BBB": "ETF", "CCC": "ADR"})
        self.assertEqual(live.get("AAA"), "ETF")             # the live process picks the merged entries up

    def test_newer_entry_wins(self):
        a = StockTypes(self.path, clock=Clock(100.0))
        a._load()
        b = StockTypes(self.path, clock=Clock(200.0))
        b.put("X", "ETF")
        b.save()
        a.put("X", None)   # older 'unknown' from the other process
        a.save()
        self.assertEqual(StockTypes(self.path, clock=Clock(300.0)).get("X"), "ETF")
        a.clock = Clock(400.0)
        a.put("X", "COMMON")  # newer one does replace it
        a.save()
        self.assertEqual(StockTypes(self.path, clock=Clock(500.0)).get("X"), "COMMON")

    def test_temp_file_is_per_process(self):
        st = StockTypes(self.path)
        st.put("A", "ETF")
        opened = []
        real_open = open

        def spy(path, *a, **kw):
            opened.append(path)
            return real_open(path, *a, **kw)

        with mock.patch("builtins.open", spy):
            st.save()
        self.assertIn(f"{self.path}.{os.getpid()}.tmp", opened)
        self.assertEqual(sorted(os.listdir(self.tmp.name)), [".stock_types.json"])


class PayloadTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.types = StockTypes(os.path.join(self.tmp.name, ".stock_types.json"))
        self.types.put("SPY", "ETF")
        self.types.put("AAA", "COMMON")
        self.patches = [mock.patch.object(worker, "STOCK_TYPES", self.types),
                        mock.patch.object(worker, "save_movers", lambda *a: None),
                        mock.patch.object(worker, "save_daily_symbols", lambda *a: None),
                        mock.patch.object(worker, "save_daily_context", lambda *a: None)]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.tmp.cleanup()

    def test_daily_scan_payload_has_stock_type(self):
        year = [["2026-11-30", 1, 1, 1, 1, 1]] * 30
        pool = {s: (worker.stock(s), ["INDEX" if s == "SPY" else "WATCH"]) for s in ("SPY", "AAA", "NEW")}
        scan = worker.DailyScan(pool, list(pool), bars={s: year for s in pool})
        rows = {r["symbol"]: r["payload"] for r in worker.daily_scan_rows(DAY, scan)}
        self.assertEqual({s: p["stock_type"] for s, p in rows.items()}, {"SPY": "ETF", "AAA": "COMMON", "NEW": None})
        self.assertEqual(set(rows["SPY"]), {"sources", "stock_type", "bars", "at"})

    def test_session_bars_payload_has_stock_type(self):
        d = worker.new_day(DAY, calendar(), at(DAY, "10:00:00"), day_plan_on=False)
        rows = worker.rows_from(d, {"SPY": fetched(DAY, "10:10"), "NEW": fetched(DAY, "10:10")})
        self.assertEqual({r["symbol"]: r["payload"]["stock_type"] for r in rows}, {"SPY": "ETF", "NEW": None})

    def test_after_close_scan_looks_types_up_without_waiting_long(self):
        """The bars come first; a lookup still running after TYPE_GRACE_S is left to run in the background."""
        pool = {s: (worker.stock(s), ["WATCH"]) for s in ("AAA", "SLOW")}
        scan = worker.DailyScan(pool, list(pool))
        year = [["2026-11-30", 1, 1, 1, 1, 1]] * 30
        started = []

        def fake_want(ib, contracts):
            started.append([c.symbol for c in contracts])
            return asyncio.ensure_future(asyncio.sleep(3600))

        async def bars_daily(ib, c, prio=worker.P1, max_wait=None, duration="1 Y"):
            return year

        async def go():
            with mock.patch.object(worker, "want_types", fake_want), mock.patch.object(worker, "bars_daily", bars_daily), \
                    mock.patch.object(worker, "TYPE_GRACE_S", 0.05):
                return await asyncio.wait_for(worker.fetch_daily_scan(object(), scan), 2)

        self.assertEqual(run(go()), [])
        self.assertEqual(started, [["AAA", "SLOW"]])

    def test_want_types_needs_a_connection(self):
        self.assertIsNone(worker.want_types(None, [worker.stock("X")]))
        self.assertIsNone(worker.want_types(NS(isConnected=lambda: False), [worker.stock("X")]))

    def test_want_types_asks_ibkr_with_primary_exchange(self):
        sent = []

        class FakeIB:
            errorEvent = FakeEvent()

            def isConnected(self):
                return True

            async def reqContractDetailsAsync(self, c):
                sent.append((c.symbol, c.exchange, c.currency, c.primaryExchange))
                return [detail("ETF", "ARCA")]

        async def go():
            task = worker.want_types(FakeIB(), [worker.Stock("QQQ", "SMART", "USD", primaryExchange="NASDAQ"),
                                                worker.stock("SPY")])
            await task
        run(go())
        self.assertEqual(sent, [("QQQ", "SMART", "USD", "NASDAQ")])  # SPY was cached already
        self.assertEqual(self.types.get("QQQ"), "ETF")


if __name__ == "__main__":
    unittest.main()
