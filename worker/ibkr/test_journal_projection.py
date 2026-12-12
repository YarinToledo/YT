from dataclasses import replace
from datetime import datetime, timedelta, timezone
from decimal import Decimal as D
from unittest import TestCase, main

from journal_projection import Fill, Instrument, PriceWindow, excursion, project

T = datetime(2026, 12, 9, 15, 30, tzinfo=timezone.utc)
A = Instrument("UTEST", 1001, "USD", "TEST")
B = Instrument("UOTHER", 1001, "USD", "TEST")
C = Instrument("UTEST", 1002, "USD", "TEST")  # same symbol, different contract


def fill(n, side, qty, price, minutes=None, **kw):
    return Fill(A, f"exec-{n}", T + timedelta(minutes=n if minutes is None else minutes), side, D(qty), D(price), **kw)


class LifecycleTest(TestCase):
    def test_partial_fills_and_replay(self):
        e1 = fill(1, "BUY", 1, 5, commission=D(".1"), fee_currency="USD")
        e2 = fill(2, "BUY", 19, 5, commission=D(".9"), fee_currency="USD")
        e3 = fill(3, "SELL", 10, 6, commission=D(".5"), fee_currency="USD")
        e4 = fill(4, "SELL", 10, 7, commission=D(".5"), fee_currency="USD")
        rows, issues = project([e3, e2, e1, e2], {A: D(0)}, {A: D(10)})
        self.assertFalse(issues)
        self.assertEqual((rows[0].status, rows[0].remaining, rows[0].gross_realized, rows[0].net_realized), ("OPEN", D(10), D(10), None))
        rows, issues = project([e4, e3, e2, e1, e2], {A: D(0)}, {A: D(0)})
        self.assertFalse(issues)
        p = rows[0]
        self.assertEqual((p.status, p.remaining, p.entry_price, p.exit_price, p.net_realized), ("CLOSED", D(0), D(5), D("6.5"), D(28)))

    def test_reversal_allocates_commission_without_double_counting(self):
        e1 = fill(1, "BUY", 2, 4)
        e2 = fill(2, "SELL", 5, 5, commission=D("2.5"), fee_currency="USD")
        rows, issues = project([e1,e2], {A:D(0)}, {A:D(-3)})
        self.assertFalse(issues)
        self.assertEqual([(p.side,p.status,p.remaining,p.fees["USD"]) for p in rows],
                         [("LONG","CLOSED",D(0),D(1)),("SHORT","OPEN",D(3),D("1.5"))])
        self.assertIsNone(rows[0].net_realized)

    def test_late_commission_and_revision(self):
        e1 = fill(1,"BUY",10,2,correction_key="k")
        e2 = replace(e1, execution_id="revision",revision=1,qty=D(12))
        e3 = replace(e2, commission=D(1),fee_currency="USD")
        rows, issues = project([e3,e2,e1], {A:D(0)}, {A:D(12)})
        self.assertFalse(issues)
        self.assertEqual((rows[0].remaining,rows[0].fees["USD"]), (D(12),D(1)))

    def test_conflict_and_missing_baseline_do_not_publish(self):
        e1=fill(1,"BUY",1,2)
        self.assertEqual(project([e1, replace(e1,price=D(3))],{A:D(0)}), ([],{A:"conflicting_execution"}))
        self.assertEqual(project([e1],{}), ([],{A:"missing_verified_opening"}))
        self.assertEqual(project([e1],{A:D(0)},{A:D(0)}), ([],{A:"ending_quantity_mismatch"}))

    def test_no_made_up_first_cycle_for_legacy_position(self):
        rows, issues = project([fill(1,"SELL",5,3),fill(2,"BUY",2,4)],{A:D(5)},{A:D(2)})
        self.assertFalse(issues)
        self.assertEqual((len(rows),rows[0].opened_by), (1,"exec-2"))
        self.assertEqual(project([],{A:D(5)},{A:D(5)}),([],{A:"position_predates_verified_history"}))

    def test_account_and_contract_are_separate_namespaces(self):
        e1=fill(1,"BUY",1,2)
        rows, issues = project([e1,replace(e1,instrument=B),replace(e1,instrument=C)],{A:D(0),B:D(0),C:D(0)})
        self.assertFalse(issues)
        self.assertEqual(len(rows),3)

    def test_same_timestamp_opposite_fills_requires_broker_sequence(self):
        a=fill(1,"BUY",1,2,minutes=1); b=fill(2,"SELL",1,3,minutes=1)
        self.assertEqual(project([a,b],{A:D(0)}),([],{A:"unsequenced_opposite_fills"}))
        rows, issues=project([replace(a,sequence=1),replace(b,sequence=2)],{A:D(0)})
        self.assertFalse(issues)
        self.assertEqual(rows[0].status,"CLOSED")

    def test_missing_or_foreign_commissions_do_not_become_zero(self):
        e1=fill(1,"BUY",1,2,commission=D("1"),fee_currency="EUR")
        e2=fill(2,"SELL",1,3,commission=D("0"),fee_currency="USD")
        rows, _=project([e1,e2],{A:D(0)})
        self.assertTrue(rows[0].fees_complete)
        self.assertIsNone(rows[0].net_realized)


class ExcursionTest(TestCase):
    def window(self, start, end, high, low):
        return PriceWindow(T+timedelta(minutes=start),T+timedelta(minutes=end),D(high),D(low))

    def test_excludes_highs_outside_and_straddling_fill_times(self):
        a,b=T+timedelta(minutes=1),T+timedelta(minutes=5)
        bars=[self.window(0,2,100,4),self.window(2,4,7,6),self.window(4,6,110,5)]
        self.assertEqual(excursion(a,b,bars),(D(7),D(6),"partial"))
        self.assertEqual(excursion(a,b,bars[:1]+bars[2:]),(None,None,"missing"))

    def test_exact_trading_window_coverage(self):
        bars=[self.window(0,1,7,6),self.window(3,4,11,8)]
        through=T+timedelta(minutes=4)
        self.assertEqual(excursion(T,through,bars),(D(11),D(6),"partial"))
        self.assertEqual(excursion(T,through,bars,[(p.start,p.end) for p in bars]),(D(11),D(6),"complete"))


if __name__ == "__main__":
    main()
