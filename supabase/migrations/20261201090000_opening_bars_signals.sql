-- The IBKR worker's opening bars: today's first 5-minute bars (09:30–10:00 ET) for the symbols of the last
-- after-close scan (kind 'opening_bars'), used for the day-after entry levels. Idempotent: safe to run again.
alter table market_signals drop constraint if exists market_signals_kind_check;
alter table market_signals add constraint market_signals_kind_check
  check (kind in ('orb', 'hot_snapshot', 'heartbeat', 'daily_scan', 'opening_bars'));
