-- Read access for the "Alerts sent" screen: signed-in users may SELECT plan_alerts (the day-plan alerts and message
-- slots) and worker_watchdog (the watchdog's current state). Idempotent: safe to run more than once.
--
-- This is a single-user app with sign-ups disabled, and neither table has a user column, so read access follows
-- market_signals ("signed-in users read signals", using (true)). Writes stay with the service role only: there are no
-- insert/update/delete policies, and the write privileges of anon and authenticated are revoked. Neither table holds a
-- secret: plan_alerts has (plan_key, event, trading_day, sent_at); worker_watchdog has status, times and a day.

-- plan_alerts -------------------------------------------------------------------------------------------------------
alter table public.plan_alerts enable row level security;
do $$ begin
  revoke all on table public.plan_alerts from anon;
  revoke insert, update, delete, truncate, references, trigger on table public.plan_alerts from authenticated;
  grant select on table public.plan_alerts to authenticated;
exception when undefined_object then null;   -- roles exist on Supabase; skip elsewhere
end $$;
drop policy if exists "signed-in users read plan alerts" on public.plan_alerts;
do $$ begin
  create policy "signed-in users read plan alerts" on public.plan_alerts for select to authenticated using (true);
exception when undefined_object then null;
end $$;

-- worker_watchdog ---------------------------------------------------------------------------------------------------
alter table public.worker_watchdog enable row level security;
do $$ begin
  revoke all on table public.worker_watchdog from anon;
  revoke insert, update, delete, truncate, references, trigger on table public.worker_watchdog from authenticated;
  grant select on table public.worker_watchdog to authenticated;
exception when undefined_object then null;
end $$;
drop policy if exists "signed-in users read watchdog state" on public.worker_watchdog;
do $$ begin
  create policy "signed-in users read watchdog state" on public.worker_watchdog for select to authenticated using (true);
exception when undefined_object then null;
end $$;
