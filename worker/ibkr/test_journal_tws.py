from datetime import datetime, timezone
from decimal import Decimal
from types import SimpleNamespace as NS
from unittest import TestCase

from journal_tws import stock_fill

class AdapterTest(TestCase):
    def raw(self):
        return NS(
            contract=NS(secType='STK', conId=9, currency='USD', symbol='TEST'),
            execution=NS(acctNumber='UTEST', execId='abc.123.01', side='BOT', shares='1.25',
                         price='31.90', time=datetime(2026, 12, 9, 15, 30, tzinfo=timezone.utc)),
            commissionReport=NS(execId='', currency='', commission=0),
        )

    def test_preserves_broker_time_and_treats_default_report_as_missing(self):
        raw=self.raw(); f=stock_fill(raw,'UTEST')
        self.assertEqual((f.side,f.at,f.qty,f.price,f.correction_key,f.revision),
                         ('BUY',raw.execution.time,Decimal('1.25'),Decimal('31.90'),'abc.123',1))
        self.assertIsNone(f.commission)

    def test_verified_zero_is_known_but_unrelated_commission_is_not(self):
        raw=self.raw()
        self.assertIsNone(stock_fill(raw,'UTEST',NS(execId='another',currency='USD',commission='0')).commission)
        self.assertEqual(stock_fill(raw,'UTEST',NS(execId=raw.execution.execId,currency='USD',commission='0')).commission,Decimal('0'))

    def test_account_and_asset_must_match(self):
        raw=self.raw()
        self.assertIsNone(stock_fill(raw,'UOTHER'))
        raw.contract.secType='OPT'
        self.assertIsNone(stock_fill(raw,'UTEST'))
