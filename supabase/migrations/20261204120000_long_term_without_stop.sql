-- A long-term holding may be recorded without a stop: entry price and quantity only.
-- Every other trade still needs a stop on the losing side of entry (stop_side still applies whenever a stop is set).
-- Idempotent: safe to run again.
alter table public.trades alter column stop_loss drop not null;
do $$ begin
  alter table public.trades add constraint trades_stop_required check (
    stop_loss is not null or (investment_horizon = 'LONG_TERM' and direction = 'LONG')
  );
exception when duplicate_object then null;
end $$;
