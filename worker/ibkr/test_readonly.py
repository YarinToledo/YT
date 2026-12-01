"""The worker is read-only: no source file may place, change or cancel orders, and it connects with readonly=True."""
import glob
import os
import re
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
FORBIDDEN = ("placeOrder", "cancelOrder", "reqGlobalCancel", "whatIfOrder")


def sources() -> dict[str, str]:
    out = {}
    for path in sorted(glob.glob(os.path.join(HERE, "*.py"))):
        if not os.path.basename(path).startswith("test_"):
            with open(path) as fh:
                out[os.path.basename(path)] = fh.read()
    return out


class ReadOnlyTests(unittest.TestCase):
    def test_sources_found(self):
        self.assertTrue({"worker.py", "pacer.py", "session.py", "nyse.py", "orb.py"} <= set(sources()))

    def test_no_order_calls(self):
        for name, text in sources().items():
            for word in FORBIDDEN:
                self.assertIsNone(re.search(rf"\b{word}\b", text), f"{name} mentions {word}")
            self.assertIsNone(re.search(r"\b(reqIds|placeOrder|reqOpenOrders|reqAllOpenOrders)\s*\(", text), name)

    def test_connects_read_only(self):
        text = sources()["worker.py"]
        calls = re.findall(r"connectAsync\(([^)]*)\)", text)
        self.assertTrue(calls)
        for args in calls:
            self.assertIn("readonly=True", args)


if __name__ == "__main__":
    unittest.main()
