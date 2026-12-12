"""Normalize TWS execution callbacks for a separately authorized live journal feed.
This module never opens a socket or places orders. Call only from a read-only connection.
"""
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

from journal_projection import Fill, Instrument


def _decimal(value):
    try:
        n = Decimal(str(value))
        # IB uses a very large sentinel for unset fields.
        return n if n.is_finite() and abs(n) < Decimal('1e20') else None
    except (InvalidOperation, ValueError, TypeError):
        return None


def stock_fill(raw, account, report=None):
    """Convert an ib_async Fill, using broker execution time (not the fill arrival time).
    Unknown instrument types are intentionally excluded from the stocks-only pilot.
    """
    contract, e = raw.contract, raw.execution
    if not account or e.acctNumber != account or contract.secType != 'STK':
        return None
    quantity, price = _decimal(e.shares), _decimal(e.price)
    at = e.time
    side = {'BOT': 'BUY', 'SLD': 'SELL', 'BUY': 'BUY', 'SELL': 'SELL'}.get(e.side)
    if not all((contract.conId, contract.currency, contract.symbol, e.execId, side,
                quantity is not None and quantity > 0, price is not None and price > 0,
                isinstance(at, datetime) and at.utcoffset() is not None)):
        raise ValueError('unusable_broker_execution')
    report = report if report is not None else raw.commissionReport
    has_report = (report is not None and report.execId == e.execId and bool(report.currency))
    fee = _decimal(report.commission) if has_report else None
    root, dot, version = e.execId.rpartition('.')
    has_revision = bool(dot and root and version.isascii() and version.isdecimal() and len(version) < 7)
    revision = int(version) if has_revision else 0
    return Fill(
        instrument=Instrument(account, contract.conId, contract.currency, contract.symbol),
        execution_id=e.execId, at=at.astimezone(timezone.utc), side=side, qty=quantity, price=price,
        commission=fee, fee_currency=report.currency if fee is not None else None,
        correction_key=root if has_revision else None, revision=revision,
    )
