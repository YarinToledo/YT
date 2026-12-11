-- New, private, append-only thesis versions. Existing research drafts and policies are unchanged.
create table public.research_theses (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ticker text not null check (ticker ~ '^[A-Z0-9][A-Z0-9.-]{0,19}$'),
  id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  report jsonb not null check (jsonb_typeof(report) = 'object' and report->>'ticker' is not null and report->>'ticker' = ticker and octet_length(report::text) <= 50000),
  primary key (user_id, ticker, id)
);
create index research_theses_recent on public.research_theses (user_id, ticker, created_at desc, id desc);
alter table public.research_theses enable row level security;
revoke all on public.research_theses from public, anon, authenticated;
grant select on public.research_theses to authenticated;
grant insert (ticker, report) on public.research_theses to authenticated;
create policy research_theses_read on public.research_theses for select to authenticated using (user_id = (select auth.uid()));
create policy research_theses_insert on public.research_theses for insert to authenticated with check (user_id = (select auth.uid()));
