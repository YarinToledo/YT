-- Long-term portfolio planner (final spec v1 §2.1). Idempotent: safe to run more than once.
--
-- Shared tables (lt_companies, lt_facts, lt_metrics, lt_prices, lt_reference, lt_jobs) hold public market data that
-- the long-term Edge Function and the IBKR worker collect. Signed-in users only read them; only the service role
-- writes (no insert/update/delete policies). Per-user tables (lt_criteria, lt_inputs, lt_sector_medians) are scoped
-- by RLS user_id = auth.uid(); user_id defaults to auth.uid(), so inserts leave it out.
-- Retention (run by the long-term jobs, not here): universe leavers are deleted 90 days after removed_at (cascades
-- to facts and metrics); lt_prices keeps 10 years for priority 0 and 40 days for the rest. The store stays under 40 MB.
-- Every check these tables feed is a rule check from the course lessons, not a recommendation.

-- ---------------------------------------------------------------------------
-- Shared market data
-- ---------------------------------------------------------------------------

-- One row per company in the screened universe (S&P 500/400/600 + QQQ, held, Top 10 and extra symbols).
create table if not exists public.lt_companies (
  symbol          text primary key check (symbol ~ '^[A-Z0-9.\-]{1,12}$'),   -- app form: BRK.B
  cik             text check (cik is null or cik ~ '^[0-9]{1,10}$'),
  name            text check (name is null or length(name) <= 200),
  sector          text check (sector is null or length(sector) <= 80),
  sub_industry    text check (sub_industry is null or length(sub_industry) <= 120),
  sector_src      text check (sector_src is null or sector_src in ('gics', 'sic')),
  sic             int,
  indexes         text[] not null default '{}'
                  check (indexes <@ array['sp500', 'sp400', 'sp600', 'qqq', 'held', 'top10', 'extra']::text[]),
  in_universe     boolean not null default true,
  removed_at      timestamptz,
  -- 0 held / Top 10 / extra / QQQ top 15, 1 last pass or near, 2 the rest (spec §2.1).
  priority        smallint not null default 2 check (priority between 0 and 2),
  facts_status    text not null default 'due' check (facts_status in ('due', 'ok', 'missing', 'failed', 'too_large')),
  facts_at        timestamptz,
  facts_next_at   timestamptz not null default now(),
  facts_attempts  int not null default 0 check (facts_attempts >= 0),
  claimed_at      timestamptz,
  price           numeric check (price is null or price > 0),
  price_day       date,
  price_err_until timestamptz
);
create index if not exists lt_companies_due on public.lt_companies (priority, facts_next_at) where in_universe and cik is not null;

-- SEC companyfacts reduced to ltFacts.Series (about 3 KB each).
create table if not exists public.lt_facts (
  symbol     text primary key references public.lt_companies on delete cascade,
  cik        text,
  series     jsonb not null check (jsonb_typeof(series) = 'object'),
  fetched_at timestamptz not null default now()
);

-- ltMetrics.computeMetrics output (about 0.8 KB each).
create table if not exists public.lt_metrics (
  symbol     text primary key references public.lt_companies on delete cascade,
  sector     text,
  m          jsonb not null check (jsonb_typeof(m) = 'object'),
  updated_at timestamptz not null default now()
);

-- Daily closes from the IBKR worker. No foreign key: the core ETFs (QQQ, SPY, IWM, SMH) are priced but are not
-- universe companies.
create table if not exists public.lt_prices (
  symbol text not null check (symbol ~ '^[A-Z0-9.\-]{1,12}$'),
  day    date not null,
  close  numeric not null check (close > 0),
  primary key (symbol, day)
);
create index if not exists lt_prices_day on public.lt_prices (day desc);

-- Reference documents: qqq_nport (QQQ N-PORT holdings), digest_last, ai_usage:YYYY-MM-DD (kept 30 days).
create table if not exists public.lt_reference (
  key   text primary key check (length(key) <= 80),
  as_of date,
  data  jsonb not null default '{}'::jsonb
);

-- Last run of each job; metrics.ran_at is the app's cache version for lt_metrics.
create table if not exists public.lt_jobs (
  job    text primary key check (length(job) <= 40),
  ran_at timestamptz not null default now(),
  ok     boolean not null default true,
  detail jsonb not null default '{}'::jsonb
);

alter table public.lt_companies enable row level security;
alter table public.lt_facts     enable row level security;
alter table public.lt_metrics   enable row level security;
alter table public.lt_prices    enable row level security;
alter table public.lt_reference enable row level security;
alter table public.lt_jobs      enable row level security;

-- Read-only for signed-in users; no write policies, so only the service role writes.
drop policy if exists "signed-in users read lt_companies" on public.lt_companies;
create policy "signed-in users read lt_companies" on public.lt_companies for select to authenticated using (true);
drop policy if exists "signed-in users read lt_facts" on public.lt_facts;
create policy "signed-in users read lt_facts" on public.lt_facts for select to authenticated using (true);
drop policy if exists "signed-in users read lt_metrics" on public.lt_metrics;
create policy "signed-in users read lt_metrics" on public.lt_metrics for select to authenticated using (true);
drop policy if exists "signed-in users read lt_prices" on public.lt_prices;
create policy "signed-in users read lt_prices" on public.lt_prices for select to authenticated using (true);
drop policy if exists "signed-in users read lt_reference" on public.lt_reference;
create policy "signed-in users read lt_reference" on public.lt_reference for select to authenticated using (true);
drop policy if exists "signed-in users read lt_jobs" on public.lt_jobs;
create policy "signed-in users read lt_jobs" on public.lt_jobs for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- Per-user tables
-- ---------------------------------------------------------------------------

-- Rule-set versions (ltCriteria). Append-only like research_policies: the highest version wins; none → LT_CRITERIA_V1.
create table if not exists public.lt_criteria (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  version    int not null check (version >= 1),
  config     jsonb not null check (jsonb_typeof(config) = 'object'),
  note       text check (note is null or length(note) <= 2000),
  created_at timestamptz not null default now(),
  unique (user_id, version)
);

-- Calculator inputs (ltTypes.LtInputs) typed by the user or saved from an AI preview. The newest row per symbol wins.
create table if not exists public.lt_inputs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  symbol      text not null check (symbol ~ '^[A-Z0-9.\-]{1,12}$'),
  data        jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 16384),
  source_kind text not null default 'manual' check (source_kind in ('manual', 'ai')),
  as_of       date not null,
  created_at  timestamptz not null default now()
);
create index if not exists lt_inputs_user_symbol on public.lt_inputs (user_id, symbol, created_at desc);

-- Sector medians the user copies from Seeking Alpha (replace the computed median for "better than the sector").
create table if not exists public.lt_sector_medians (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  sector     text not null check (length(sector) between 1 and 80),
  metric     text not null check (metric in ('gm', 'om', 'nm', 'revY', 'pe', 'fwdPe')),
  value      numeric not null,
  as_of      date not null,
  url        text not null check (url ~ '^https://' and length(url) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists lt_sector_medians_user on public.lt_sector_medians (user_id, sector, metric, as_of desc);

alter table public.lt_criteria       enable row level security;
alter table public.lt_inputs         enable row level security;
alter table public.lt_sector_medians enable row level security;

-- lt_criteria: read and add only (no update, no delete).
drop policy if exists "read own lt_criteria" on public.lt_criteria;
drop policy if exists "add own lt_criteria" on public.lt_criteria;
create policy "read own lt_criteria" on public.lt_criteria for select using (user_id = auth.uid());
create policy "add own lt_criteria" on public.lt_criteria for insert with check (user_id = auth.uid());

-- lt_inputs and lt_sector_medians: read, add and delete (a change is a new row).
drop policy if exists "read own lt_inputs" on public.lt_inputs;
drop policy if exists "add own lt_inputs" on public.lt_inputs;
drop policy if exists "delete own lt_inputs" on public.lt_inputs;
create policy "read own lt_inputs" on public.lt_inputs for select using (user_id = auth.uid());
create policy "add own lt_inputs" on public.lt_inputs for insert with check (user_id = auth.uid());
create policy "delete own lt_inputs" on public.lt_inputs for delete using (user_id = auth.uid());

drop policy if exists "read own lt_sector_medians" on public.lt_sector_medians;
drop policy if exists "add own lt_sector_medians" on public.lt_sector_medians;
drop policy if exists "delete own lt_sector_medians" on public.lt_sector_medians;
create policy "read own lt_sector_medians" on public.lt_sector_medians for select using (user_id = auth.uid());
create policy "add own lt_sector_medians" on public.lt_sector_medians for insert with check (user_id = auth.uid());
create policy "delete own lt_sector_medians" on public.lt_sector_medians for delete using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Work queue for the facts job
-- ---------------------------------------------------------------------------

-- Claims up to p_limit companies whose SEC facts are due (claims expire after 10 minutes), highest priority first.
-- skip locked lets two overlapping calls take different rows. Service role only.
create or replace function public.lt_claim_due(p_limit int)
returns setof public.lt_companies
language sql
security definer
set search_path = public
as $$
  with due as (
    select symbol from public.lt_companies
    where in_universe and cik is not null and facts_next_at <= now()
      and (claimed_at is null or claimed_at < now() - interval '10 minutes')
    order by priority, facts_next_at
    limit greatest(0, least(coalesce(p_limit, 12), 100))
    for update skip locked
  )
  update public.lt_companies c set claimed_at = now()
  from due where c.symbol = due.symbol
  returning c.*;
$$;

revoke execute on function public.lt_claim_due(int) from public;
do $$ begin
  revoke execute on function public.lt_claim_due(int) from anon, authenticated;
exception when undefined_object then null;   -- roles exist on Supabase; skip elsewhere
end $$;
do $$ begin
  grant execute on function public.lt_claim_due(int) to service_role;
exception when undefined_object then null;
end $$;
