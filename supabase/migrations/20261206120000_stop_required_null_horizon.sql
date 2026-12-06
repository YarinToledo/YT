-- trades_stop_required let a trade with no stop and no horizon through: with investment_horizon NULL the CHECK
-- evaluated to NULL, and Postgres accepts a CHECK that is NULL. coalesce makes it false, so only a long-term LONG
-- holding may go without a stop, as intended. Production had no row that breaks the stricter rule (checked 2026-12-06).
-- Idempotent: safe to run again.
alter table public.trades drop constraint if exists trades_stop_required;
alter table public.trades add constraint trades_stop_required check (
  stop_loss is not null or (coalesce(investment_horizon, '') = 'LONG_TERM' and direction = 'LONG')
);
