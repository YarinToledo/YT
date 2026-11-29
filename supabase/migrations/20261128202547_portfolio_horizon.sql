-- Existing holdings remain unclassified until the owner assigns a horizon.
-- Idempotent: safe to run again on a database that already has the column and constraint.
alter table public.trades add column if not exists investment_horizon text;
do $$ begin
  alter table public.trades add constraint trades_investment_horizon_check check (investment_horizon in ('LONG_TERM', 'SHORT_TERM'));
exception when duplicate_object then null;
end $$;
