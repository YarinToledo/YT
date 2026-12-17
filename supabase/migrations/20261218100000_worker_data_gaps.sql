-- worker_data_gaps: minutes without data in each regular session (the worker's 31.12 measure: under 5 a session).
--
-- One row per NYSE session, written by the watchdog Edge Function (service role) once the session has closed, from the
-- heartbeats the IBKR worker wrote to market_signals, before ingest deletes them (3 days). The count is in
-- supabase/functions/watchdog/gaps.ts: each minute of the regular session takes the state of the newest heartbeat; no
-- heartbeat for more than 17 minutes (the 15-minute cycle plus 2) is silent, otherwise a bad connection counts under its
-- cause (tws_down, ibkr_link, other_ip, live_account). The causes add up to gap_min.
--
-- Access like worker_watchdog: operational data of the system, not per user, so only the service role reads it (the
-- site gets it through an Edge Function if it ever shows it). Append-only: no role may update, delete or truncate it, and
-- a trigger refuses those even to the owner and to roles that bypass RLS. No secret is stored.
-- Idempotent: safe to run more than once.

create table if not exists public.worker_data_gaps (
  trading_day      date primary key,
  session_min      integer not null check (session_min between 1 and 390),   -- 390, or 210 on an early close
  gap_min          integer not null,
  silent_min       integer not null check (silent_min >= 0),
  tws_down_min     integer not null check (tws_down_min >= 0),
  ibkr_link_min    integer not null check (ibkr_link_min >= 0),
  other_ip_min     integer not null check (other_ip_min >= 0),
  live_account_min integer not null check (live_account_min >= 0),
  beats            integer not null check (beats >= 0),                      -- heartbeats read, as a sanity check
  computed_at      timestamptz not null default now(),
  constraint worker_data_gaps_sum check (gap_min = silent_min + tws_down_min + ibkr_link_min + other_ip_min + live_account_min),
  constraint worker_data_gaps_within check (gap_min between 0 and session_min)
);

alter table public.worker_data_gaps enable row level security;
revoke all on table public.worker_data_gaps from public;
do $$ begin
  revoke all on table public.worker_data_gaps from anon, authenticated;
  revoke all on table public.worker_data_gaps from service_role;
  grant select, insert on table public.worker_data_gaps to service_role;
exception when undefined_object then null;   -- roles exist on Supabase; skip elsewhere
end $$;

-- Append-only for every role, the owner and roles that bypass RLS included: an update, delete or truncate raises.
create or replace function public.worker_data_gaps_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'worker_data_gaps is append-only (% refused)', tg_op;
end $$;
drop trigger if exists worker_data_gaps_no_update_delete on public.worker_data_gaps;
create trigger worker_data_gaps_no_update_delete before update or delete on public.worker_data_gaps
  for each row execute function public.worker_data_gaps_append_only();
drop trigger if exists worker_data_gaps_no_truncate on public.worker_data_gaps;
create trigger worker_data_gaps_no_truncate before truncate on public.worker_data_gaps
  for each statement execute function public.worker_data_gaps_append_only();
