-- plan_results: the final outcome of every day plan, kept for good (the forward test's history).
--
-- day_plan rows (market_signals kind 'day_plan') are deleted after 30 days by day-plan's eod run and by ingest, so the
-- record of what each rule would have done was being lost day by day. This table keeps one row per plan_key once the
-- plan reached a final status (planTypes.ts CLOSED_STATUSES): stopped / target / eod (an exit), expired, blocked, near.
-- near is kept too (a near miss that never became an order; the site shows it as "not triggered").
--
-- Written only by the day-plan Edge Function with the service role (at eod, before the retention delete; a failed write
-- keeps the day_plan rows). Read by the signed-in user. Append-only: no role may update, delete or truncate it, and a
-- trigger refuses those even to the owner and to roles that bypass RLS.
-- This is a single-user app with sign-ups disabled and plans are not per user, so read access follows market_signals
-- (using (true)). No secret is stored.
--
-- risk_usd: the user's dollar risk per trade at the time the row was written (account_settings), when the unit is USD;
-- null otherwise and for the backfill below (the setting at the time is not known). Plans store no size; the dollar
-- result is r_gross * risk_usd, costs applied on display.
--
-- Backfill: every final plan still in market_signals, from the first day on which it had a final status. Runs once
-- here; on conflict do nothing, so it is safe to run again and never overwrites a row.
-- Idempotent: safe to run more than once.

create table if not exists public.plan_results (
  plan_key      text primary key check (length(plan_key) between 1 and 200),
  result_day    date not null,                    -- the ET session on which the plan reached its final status
  entry_day     date,
  symbol        text not null check (symbol ~ '^[A-Z0-9.^-]{1,16}$'),
  strategy      text not null check (strategy ~ '^[a-zA-Z0-9_]{1,40}$'),
  side          text not null check (side in ('long', 'short')),
  quality       text check (quality in ('A', 'B')),
  status        text not null check (status in ('stopped', 'target', 'eod', 'expired', 'blocked', 'near')),
  filled        boolean not null default false,   -- the order would have filled (plan.fill)
  entry         numeric,                          -- plan.order.entry
  stop          numeric,
  risk          numeric,                          -- per share, |entry - stop|
  exit_price    numeric,
  exit_reason   text check (exit_reason in ('stop', 'target', 'eod', 'hold')),
  r_gross       numeric,                          -- plan.exit.r: before commission and slippage; null without an exit
  r_max         numeric,
  sessions_held integer,
  risk_usd      numeric check (risk_usd is null or risk_usd > 0),
  plan          jsonb not null,                   -- the whole plan as last tracked, for fields added later
  recorded_at   timestamptz not null default now()
);
create index if not exists plan_results_strategy_day on public.plan_results (strategy, result_day);
create index if not exists plan_results_day on public.plan_results (result_day);

alter table public.plan_results enable row level security;
do $$ begin
  revoke all on table public.plan_results from anon;
  revoke insert, update, delete, truncate, references, trigger on table public.plan_results from authenticated;
  grant select on table public.plan_results to authenticated;
  grant select, insert on table public.plan_results to service_role;
  -- Supabase's default privileges give service_role every privilege on a new table; it keeps only select and insert
  revoke update, delete, truncate, references, trigger on table public.plan_results from service_role;
exception when undefined_object then null;   -- roles exist on Supabase; skip elsewhere
end $$;
drop policy if exists "signed-in users read plan results" on public.plan_results;
do $$ begin
  create policy "signed-in users read plan results" on public.plan_results for select to authenticated using (true);
exception when undefined_object then null;
end $$;

-- Append-only for every role, the owner and roles that bypass RLS included: an update, delete or truncate raises.
create or replace function public.plan_results_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'plan_results is append-only (% refused)', tg_op;
end $$;
drop trigger if exists plan_results_no_update_delete on public.plan_results;
create trigger plan_results_no_update_delete before update or delete on public.plan_results
  for each row execute function public.plan_results_append_only();
drop trigger if exists plan_results_no_truncate on public.plan_results;
create trigger plan_results_no_truncate before truncate on public.plan_results
  for each statement execute function public.plan_results_append_only();

-- Backfill from the day_plan rows still stored. A number field that is not a JSON number reads as null (no cast error);
-- a plan whose required fields do not fit the checks above is skipped, not fatal. No cast can fail: entryDay that is not
-- a real date (2026-02-30) and sessionsHeld outside integer read as null, so the row is kept with that field empty.
-- The nested CASEs fix the order (a condition joined by AND is not evaluated left to right for sure).
insert into public.plan_results
  (plan_key, result_day, entry_day, symbol, strategy, side, quality, status, filled, entry, stop, risk,
   exit_price, exit_reason, r_gross, r_max, sessions_held, risk_usd, plan)
select distinct on (p->>'key')
  p->>'key',
  m.trading_day,
  case when (p->>'entryDay') ~ '^\d{4}-\d{2}-\d{2}$' then case when pg_input_is_valid(p->>'entryDay', 'date') then (p->>'entryDay')::date end end,
  p->>'symbol',
  p->>'strategy',
  p->>'side',
  case when p->>'quality' in ('A', 'B') then p->>'quality' end,
  p->>'status',
  jsonb_typeof(p->'fill') = 'object',
  case when jsonb_typeof(p->'order'->'entry') = 'number' then (p->'order'->>'entry')::numeric end,
  case when jsonb_typeof(p->'stop') = 'number' then (p->>'stop')::numeric end,
  case when jsonb_typeof(p->'risk') = 'number' then (p->>'risk')::numeric end,
  case when jsonb_typeof(p->'exit'->'price') = 'number' then (p->'exit'->>'price')::numeric end,
  case when p->'exit'->>'reason' in ('stop', 'target', 'eod', 'hold') then p->'exit'->>'reason' end,
  case when jsonb_typeof(p->'exit'->'r') = 'number' then (p->'exit'->>'r')::numeric end,
  case when jsonb_typeof(p->'rMax') = 'number' then (p->>'rMax')::numeric end,
  case when jsonb_typeof(p->'sessionsHeld') = 'number' then
    case when round((p->>'sessionsHeld')::numeric) between -2147483648 and 2147483647 then round((p->>'sessionsHeld')::numeric)::integer end end,
  null,
  p
from public.market_signals m
cross join lateral jsonb_array_elements(case when jsonb_typeof(m.payload->'plans') = 'array' then m.payload->'plans' else '[]'::jsonb end) p
where m.kind = 'day_plan'
  and jsonb_typeof(p) = 'object'
  and p->>'status' in ('stopped', 'target', 'eod', 'expired', 'blocked', 'near')
  and length(p->>'key') between 1 and 200
  and (p->>'symbol') ~ '^[A-Z0-9.^-]{1,16}$'
  and (p->>'strategy') ~ '^[a-zA-Z0-9_]{1,40}$'
  and p->>'side' in ('long', 'short')
order by p->>'key', m.trading_day asc
on conflict (plan_key) do nothing;
