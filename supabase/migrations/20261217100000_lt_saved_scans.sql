-- Saved long-term scans (saved-scan-and-dcf-spec.md part 2): a scan definition the user keeps, and its runs.
-- A run is a rule check from the course lessons ("pass X of Y" for each stock), not a recommendation.
-- Idempotent: safe to run more than once. Needs 20261117000000_init.sql (set_updated_at).
--
-- lt_saved_scans: the user's own scans (RLS by user_id), up to 20 a user (a trigger refuses the 21st). The definition
-- (def: universe, filters, sort) is checked in full by the app's lib; here only its shape and size are capped.
-- schedule: 'manual' or 'weekly' (with the Saturday digest). 'after_filing' comes later, in its own migration.
--
-- lt_scan_runs: written only by the long-term function with the service role (so a run's results cannot be forged by
-- the client), read by the scan's owner. Append-only apart from the function deleting a scan's runs beyond the newest
-- 52. A run belongs to its scan's owner: (scan_id, user_id) references the scan, so the two cannot disagree.

create table if not exists public.lt_saved_scans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  def         jsonb not null check (
                jsonb_typeof(def) = 'object'
                and octet_length(def::text) <= 16384
                and coalesce(jsonb_typeof(def->'universe') = 'object', false)   -- a missing key is null, and a check passes null
                and (case when jsonb_typeof(def->'universe'->'tickers') = 'array'
                          then jsonb_array_length(def->'universe'->'tickers') <= 200 else true end)),
  criteria_v  int not null check (criteria_v >= 1),
  schedule    text not null default 'manual' check (schedule in ('manual', 'weekly')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, name),
  unique (id, user_id)
);
create index if not exists lt_saved_scans_weekly on public.lt_saved_scans (schedule) where schedule = 'weekly';

drop trigger if exists lt_saved_scans_updated_at on public.lt_saved_scans;
create trigger lt_saved_scans_updated_at before update on public.lt_saved_scans
  for each row execute function public.set_updated_at();

-- At most 20 scans a user. The lock per user makes two concurrent inserts count one after the other.
create or replace function public.lt_saved_scans_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('lt_saved_scans:' || new.user_id::text));
  if (select count(*) from public.lt_saved_scans where user_id = new.user_id) >= 20 then
    raise exception 'lt_saved_scans: at most 20 saved scans' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists lt_saved_scans_cap on public.lt_saved_scans;
create trigger lt_saved_scans_cap before insert on public.lt_saved_scans
  for each row execute function public.lt_saved_scans_cap();

create table if not exists public.lt_scan_runs (
  scan_id     uuid not null,
  user_id     uuid not null references auth.users(id) on delete cascade,
  id          uuid not null default gen_random_uuid(),
  ran_at      timestamptz not null default now(),
  source      text not null check (source in ('manual', 'weekly')),
  criteria_v  int not null check (criteria_v >= 1),
  results     jsonb not null check (jsonb_typeof(results) = 'array' and octet_length(results::text) <= 262144),
  primary key (scan_id, id),
  foreign key (scan_id, user_id) references public.lt_saved_scans (id, user_id) on delete cascade
);
create index if not exists lt_scan_runs_recent on public.lt_scan_runs (scan_id, ran_at desc);

-- No update for anyone, the owner included (a run is a record). Deletes stay possible: the function's prune to 52 runs
-- and the cascade when a scan or a user is deleted.
create or replace function public.lt_scan_runs_no_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'lt_scan_runs is append-only (update refused)';
end $$;
drop trigger if exists lt_scan_runs_no_update on public.lt_scan_runs;
create trigger lt_scan_runs_no_update before update on public.lt_scan_runs
  for each row execute function public.lt_scan_runs_no_update();

alter table public.lt_saved_scans enable row level security;
alter table public.lt_scan_runs enable row level security;

do $$ begin
  revoke all on table public.lt_saved_scans, public.lt_scan_runs from public, anon, authenticated;
  -- the user: own scans in full (columns that can be set), own runs read only
  grant select, delete on table public.lt_saved_scans to authenticated;
  grant insert (name, def, criteria_v, schedule), update (name, def, criteria_v, schedule) on table public.lt_saved_scans to authenticated;
  grant select on table public.lt_scan_runs to authenticated;
  -- the long-term function: reads the scans, writes runs and prunes them (Supabase's default privileges give it all)
  revoke insert, update, delete, truncate, references, trigger on table public.lt_saved_scans from service_role;
  grant select on table public.lt_saved_scans to service_role;
  revoke update, truncate, references, trigger on table public.lt_scan_runs from service_role;
  grant select, insert, delete on table public.lt_scan_runs to service_role;
exception when undefined_object then null;   -- roles exist on Supabase; skip elsewhere
end $$;

drop policy if exists lt_saved_scans_read on public.lt_saved_scans;
drop policy if exists lt_saved_scans_insert on public.lt_saved_scans;
drop policy if exists lt_saved_scans_update on public.lt_saved_scans;
drop policy if exists lt_saved_scans_delete on public.lt_saved_scans;
drop policy if exists lt_scan_runs_read on public.lt_scan_runs;
do $$ begin
  create policy lt_saved_scans_read on public.lt_saved_scans for select to authenticated using (user_id = (select auth.uid()));
  create policy lt_saved_scans_insert on public.lt_saved_scans for insert to authenticated with check (user_id = (select auth.uid()));
  create policy lt_saved_scans_update on public.lt_saved_scans for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  create policy lt_saved_scans_delete on public.lt_saved_scans for delete to authenticated using (user_id = (select auth.uid()));
  create policy lt_scan_runs_read on public.lt_scan_runs for select to authenticated using (user_id = (select auth.uid()));
exception when undefined_object then null;
end $$;
