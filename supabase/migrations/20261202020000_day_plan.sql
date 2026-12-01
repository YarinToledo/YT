-- Today's trading plan (day-plan spec §2). Idempotent: safe to run again.
--   session_bars: the IBKR worker's 5-minute bars of the day, one row per symbol (written through `ingest`).
--   day_plan:     the `day-plan` function's plans, one row per symbol and day (written by that function only).
--   updated_at:   when a row was last written; the app loads only rows newer than the ones it holds.
--   plan_alerts:  Telegram dedupe of the `day-plan` function (service role only).
-- Keeps every kind allowed so far (20261201090000_opening_bars_signals.sql).
alter table market_signals drop constraint if exists market_signals_kind_check;
alter table market_signals add constraint market_signals_kind_check
  check (kind in ('orb', 'hot_snapshot', 'heartbeat', 'daily_scan', 'opening_bars', 'session_bars', 'day_plan'));

-- The default applies on insert only: `ingest` and `day-plan` stamp it on every upsert.
alter table market_signals add column if not exists updated_at timestamptz not null default now();
create index if not exists market_signals_kind_day_upd on market_signals (kind, trading_day, updated_at desc);

-- One row per (plan, event): the `day-plan` function inserts the events of a run with ignore-duplicates and sends a
-- message only for the rows that come back. Each message sent is logged as ('msg:<time>', 'msg') for the daily cap.
create table if not exists plan_alerts (
  plan_key    text not null,
  event       text not null,
  trading_day date not null,
  sent_at     timestamptz not null default now(),
  primary key (plan_key, event)
);
create index if not exists plan_alerts_day on plan_alerts (trading_day);

-- No policies: only the service role (the day-plan function) reads and writes it.
alter table plan_alerts enable row level security;
