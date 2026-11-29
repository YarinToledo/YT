-- Deposits (+) and withdrawals (-) after the starting capital, and per-user display preferences that should follow
-- the user across devices (top-10 list, target R, risk unit). Idempotent: safe to run again.

create table if not exists public.cash_flows (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  flow_date  date not null,
  amount     numeric(14,2) not null check (amount <> 0),
  note       text check (note is null or length(note) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists cash_flows_user_date_idx on public.cash_flows (user_id, flow_date);

alter table public.cash_flows enable row level security;
do $$ begin
  create policy "own cash flows" on public.cash_flows for all
    using (user_id = auth.uid()) with check (user_id = auth.uid());
exception when duplicate_object then null;
end $$;

alter table public.account_settings add column if not exists prefs jsonb not null default '{}'::jsonb;
do $$ begin
  alter table public.account_settings add constraint account_settings_prefs_object check (jsonb_typeof(prefs) = 'object');
exception when duplicate_object then null;
end $$;
