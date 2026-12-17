"""The worker is read-only: no source file may place, change or cancel orders, or ask for account data (positions,
P&L, executions, balances), and it connects with readonly=True and fetchFields=NO_ACCOUNT_SYNC. This matters most once
the worker may sit on the live account (WORKER_ALLOWED_ACCOUNTS): the check scans every .py under worker/ibkr except
the tests.

What this does not cover: ib_async's IB.connectAsync (2.1.0) always asks TWS for positions itself, whatever the flags.
They stay in ib_async's memory; the worker never reads them, and its ib_async loggers sit at WARNING so the position
lines (which carry the full account id) never reach worker.log (test_worker: test_ib_async_logs_nothing_below_warning)."""
import glob
import os
import re
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))

# Names that exist only for orders or account data (ib_async's IB and its low-level client): any mention fails.
FORBIDDEN = (
    # orders
    "placeOrder", "cancelOrder", "reqGlobalCancel", "whatIfOrder", "whatIfOrderAsync", "bracketOrder",
    "oneCancelsAll", "exerciseOptions", "reqIds", "reqOpenOrders", "reqAllOpenOrders", "reqAutoOpenOrders",
    "reqCompletedOrders", "reqCompletedOrdersAsync", "openOrders", "openTrades", "MarketOrder", "LimitOrder",
    "StopOrder", "StopLimitOrder",
    # account data
    "reqPositions", "reqPositionsAsync", "reqPositionsMulti", "reqAccountUpdates", "reqAccountUpdatesAsync",
    "reqAccountUpdatesMulti", "reqAccountUpdatesMultiAsync", "reqAccountSummary", "reqAccountSummaryAsync",
    "accountSummary", "accountValues", "reqPnL", "reqPnLSingle", "cancelPnL", "cancelPnLSingle", "pnlSingle",
    "reqExecutions", "reqExecutionsAsync", "requestFA", "replaceFA", "reqFamilyCodes", "reqWshEventData",
)
# Ordinary words that are also IB methods: only a call (`.name(`) fails.
FORBIDDEN_CALLS = ("positions", "portfolio", "orders", "trades", "fills", "executions", "pnl", "Order")


def violations(text: str) -> list[str]:
    found = [w for w in FORBIDDEN if re.search(rf"\b{w}\b", text)]
    found += [w + "(" for w in FORBIDDEN_CALLS if re.search(rf"(?<!\w){w}\s*\(", text)]
    return found


def sources() -> dict[str, str]:
    out = {}
    for path in sorted(glob.glob(os.path.join(HERE, "**", "*.py"), recursive=True)):
        rel = os.path.relpath(path, HERE)
        if rel.split(os.sep)[0] in (".venv", "venv", "__pycache__") or os.path.basename(path).startswith("test_"):
            continue
        with open(path) as fh:
            out[rel] = fh.read()
    return out


class ReadOnlyTests(unittest.TestCase):
    def test_sources_found(self):
        self.assertTrue({"worker.py", "pacer.py", "session.py", "nyse.py", "orb.py", "ltprices.py", "backup.py",
                         "stocktype.py"} <= set(sources()))

    def test_no_order_or_account_calls(self):
        for name, text in sources().items():
            self.assertEqual(violations(text), [], name)

    def test_the_check_catches_them(self):
        for line in ("ib.placeOrder(c, o)", "ib.client.reqGlobalCancel()", "ib.reqPositions()",
                     "await ib.reqAccountSummaryAsync()", "ib.reqPnL('U1', '')", "ib.reqExecutions()",
                     "ib.reqCompletedOrders(False)", "ib.bracketOrder('BUY', 1, 1, 2, 0)", "ib.exerciseOptions(c)",
                     "ib.reqAccountUpdates('U1')", "ib.portfolio()", "ib.positions()", "ib.fills()",
                     "o = Order(action='BUY')", "ib.trades()"):
            self.assertTrue(violations(line), line)
        for line in ("orders are never placed", "a lookup that is still running fills the cache",
                     "positions = 3", "def trades_seen(x):"):
            self.assertEqual(violations(line), [], line)

    def test_connects_read_only(self):
        text = sources()["worker.py"]
        calls = re.findall(r"connectAsync\(([^)]*)\)", text)
        self.assertTrue(calls)
        for args in calls:
            self.assertIn("readonly=True", args)
            self.assertIn("fetchFields=NO_ACCOUNT_SYNC", args)
        self.assertIn("NO_ACCOUNT_SYNC = StartupFetch(0)", text)
        self.assertIn('logging.getLogger("ib_async").setLevel(logging.WARNING)', text)
        self.assertIsNone(re.search(r"readonly\s*=\s*False", text))
        self.assertIsNone(re.search(r"\.connect\(", text))  # only connectAsync, which the line above checks


if __name__ == "__main__":
    unittest.main()
