"""Shadow projection of verified broker fills. No network, order API, or DB writes."""
from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime
from decimal import Decimal
from itertools import groupby
from typing import Iterable

ZERO = Decimal(0)


@dataclass(frozen=True)
class Instrument:
    account: str
    conid: int
    currency: str
    symbol: str = field(compare=False)


@dataclass(frozen=True)
class Fill:
    instrument: Instrument
    execution_id: str
    at: datetime
    side: str
    qty: Decimal
    price: Decimal
    commission: Decimal | None = None  # positive expense; rebates can be negative
    fee_currency: str | None = None
    correction_key: str | None = None
    revision: int = 0
    sequence: int | None = None


@dataclass
class Position:
    instrument: Instrument
    opened_by: str
    opened_at: datetime
    side: str
    opened_qty: Decimal = ZERO
    opening_value: Decimal = ZERO
    closed_qty: Decimal = ZERO
    closing_value: Decimal = ZERO
    closed_at: datetime | None = None
    _inventory_cost: Decimal = ZERO
    gross_realized: Decimal = ZERO
    fees: dict[str, Decimal] = field(default_factory=dict)
    fees_complete: bool = True

    @property
    def remaining(self) -> Decimal:
        return self.opened_qty - self.closed_qty

    @property
    def status(self) -> str:
        return "CLOSED" if self.closed_at is not None else "OPEN"

    @property
    def entry_price(self) -> Decimal:
        return self.opening_value / self.opened_qty

    @property
    def exit_price(self) -> Decimal | None:
        return self.closing_value / self.closed_qty if self.closed_qty else None

    @property
    def net_realized(self) -> Decimal | None:
        # Commission timing/allocation on a partial position depends on the reporting convention.
        if self.status != "CLOSED" or not self.fees_complete or set(self.fees) - {self.instrument.currency}:
            return None
        return self.gross_realized - self.fees.get(self.instrument.currency, ZERO)

    def _fee(self, f: Fill, fee: Decimal | None):
        if fee is None or not f.fee_currency:
            self.fees_complete = False
        else:
            self.fees[f.fee_currency] = self.fees.get(f.fee_currency, ZERO) + fee

    def open(self, f: Fill, n: Decimal, fee: Decimal | None):
        self.opened_qty += n
        self.opening_value += n * f.price
        self._inventory_cost += n * f.price
        self._fee(f, fee)

    def reduce(self, f: Fill, n: Decimal, fee: Decimal | None):
        # Take the complete remaining cost on the final fill to avoid cumulative division residuals.
        remaining = self.remaining
        cost = self._inventory_cost if n == remaining else self._inventory_cost * n / remaining
        self._inventory_cost -= cost
        self.closed_qty += n
        self.closing_value += n * f.price
        self.gross_realized += (n * f.price - cost) * (1 if self.side == 'LONG' else -1)
        self._fee(f, fee)
        if not self.remaining:
            self.closed_at = f.at


def _canonical(rows: list[Fill]) -> list[Fill]:
    by_id: dict[str, Fill] = {}
    for f in rows:
        if (not f.execution_id or f.at.utcoffset() is None or f.side not in {'BUY','SELL'}
                or not f.qty.is_finite() or f.qty <= 0 or not f.price.is_finite() or f.price <= 0
                or (f.commission is not None and (not f.commission.is_finite() or not f.fee_currency))
                or f.revision < 0 or (f.revision and not f.correction_key)):
            raise ValueError('invalid_fill')
        old = by_id.get(f.execution_id)
        if old:
            if replace(old, commission=None, fee_currency=None) != replace(f, commission=None, fee_currency=None):
                raise ValueError('conflicting_execution')
            if old.commission is not None and f.commission is not None and (old.commission, old.fee_currency) != (f.commission, f.fee_currency):
                raise ValueError('conflicting_commission')
            if f.commission is None:
                continue
        by_id[f.execution_id] = f
    by_correction: dict[str, Fill] = {}
    ordinary: list[Fill] = []
    for f in by_id.values():
        if not f.correction_key:
            ordinary.append(f)
            continue
        previous = by_correction.get(f.correction_key)
        if previous and f.revision == previous.revision:
            raise ValueError('ambiguous_correction')
        if not previous or f.revision > previous.revision:
            by_correction[f.correction_key] = f
    return sorted([*ordinary, *by_correction.values()], key=lambda f: (f.at, f.sequence or 0, f.execution_id))


def project(rows: Iterable[Fill], opening: dict[Instrument, Decimal], ending: dict[Instrument, Decimal] | None = None):
    """Project only cycles after a known flat boundary. Requires a broker-verified starting inventory.
    Scope the caller to one account and a complete capture interval. Missing keys mean unknown, not flat.
    An ending balance is optional for intra-session previews, required before reconciled batch publication.
    """
    groups: dict[Instrument, list[Fill]] = {}
    for f in rows:
        groups.setdefault(f.instrument, []).append(f)
    positions: list[Position] = []
    issues: dict[Instrument, str] = {}
    for i in set(groups) | set(opening) | set(ending or {}):
        try:
            if not i.account or not i.conid or not i.currency or i not in opening or not opening[i].is_finite():
                raise ValueError('missing_verified_opening')
            if ending is not None and (i not in ending or not ending[i].is_finite()):
                raise ValueError('missing_verified_ending')
            net = opening[i]
            projected: list[Position] = []
            current: Position | None = None
            for _, fills in groupby(_canonical(groups.get(i, [])), key=lambda f: f.at):
                batch = list(fills)
                if len({f.side for f in batch}) > 1 and (
                    any(f.sequence is None for f in batch) or len({f.sequence for f in batch}) < len(batch)
                ):
                    raise ValueError('unsequenced_opposite_fills')
                for f in batch:
                    sign = 1 if f.side == 'BUY' else -1
                    n = f.qty
                    fee_left = f.commission
                    if net and (net > 0) != (sign > 0):
                        close = min(abs(net), n)
                        close_fee = None if fee_left is None else (fee_left if close == n else fee_left * close / n)
                        if current:
                            current.reduce(f, close, close_fee)
                        net += sign * close
                        n -= close
                        if fee_left is not None:
                            fee_left -= close_fee
                        if not net:
                            current = None
                    if n:
                        if not net:
                            current = Position(i, f.execution_id, f.at, 'LONG' if sign > 0 else 'SHORT')
                            projected.append(current)
                        if current:
                            current.open(f, n, fee_left)
                        net += sign * n
            if ending is not None and net != ending[i]:
                raise ValueError('ending_quantity_mismatch')
            positions.extend(projected)
            if net and current is None:
                issues[i] = 'position_predates_verified_history'
        except ValueError as e:
            issues[i] = str(e)
    return sorted(positions, key=lambda p: (p.opened_at, p.instrument.account, p.instrument.conid, p.opened_by)), issues


@dataclass(frozen=True)
class PriceWindow:
    start: datetime
    end: datetime
    high: Decimal
    low: Decimal


def excursion(opened: datetime, through: datetime, windows: Iterable[PriceWindow],
              expected: Iterable[tuple[datetime, datetime]] | None = None):
    """No boundary candles. 'Complete' means approved source coverage for the entire holding session.
    Supply exchange-session intervals covering all eligible regular/extended sessions if overnight gaps are expected.
    Price windows must use verified transaction-price highs/lows, not quotes or daily bars.
    """
    if opened.utcoffset() is None or through.utcoffset() is None or through < opened:
        raise ValueError('invalid_holding_window')
    data = sorted((w for w in windows if opened <= w.start < w.end <= through
                   and w.low.is_finite() and w.high.is_finite() and ZERO < w.low <= w.high), key=lambda w: w.start)
    if not data:
        return None, None, 'missing'
    required = list(expected) if expected is not None else [(opened, through)]
    if any(a.utcoffset() is None or b.utcoffset() is None or not (opened <= a < b <= through) for a, b in required):
        raise ValueError('invalid_expected_windows')
    def covered(a: datetime, b: datetime):
        for w in data:
            if w.start > a:
                break
            if w.end > a:
                a = w.end
            if a >= b:
                return True
        return False
    return max(w.high for w in data), min(w.low for w in data), (
        'complete' if required and all(covered(a,b) for a,b in required) else 'partial'
    )
