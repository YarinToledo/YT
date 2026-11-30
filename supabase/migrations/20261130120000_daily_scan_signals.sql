-- The IBKR worker's after-close scan: one row per symbol with about a year of daily bars from TWS
-- (kind 'daily_scan'), evaluated by the app's strategy scanner. Idempotent: safe to run again.
alter table market_signals drop constraint if exists market_signals_kind_check;
alter table market_signals add constraint market_signals_kind_check
  check (kind in ('orb', 'hot_snapshot', 'heartbeat', 'daily_scan'));
