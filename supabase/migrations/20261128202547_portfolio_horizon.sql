-- Existing holdings remain unclassified until the owner assigns a horizon.
alter table public.trades add column if not exists investment_horizon text;
alter table public.trades add constraint trades_investment_horizon_check check (investment_horizon in ('LONG_TERM', 'SHORT_TERM'));
