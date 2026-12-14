-- app_alerts: a plain-text copy of each Telegram alert, for JARVIS (macOS notification and read-aloud).
-- Written only by the Edge Functions with the service role, right after a successful Telegram send
-- (supabase/functions/_shared/appAlerts.ts); read by the signed-in user. Idempotent: safe to run more than once.
--
-- Why not plan_alerts: plan_alerts is day-plan's dedupe ledger, keyed (plan_key, event), with message-slot rows
-- ('msg') for the daily cap and no message text. Storing message bodies there would mix two jobs in one primary key
-- and make every reader filter out ledger rows. app_alerts is append-only with an increasing id, which is what a
-- poller needs (id > last_id).
--
-- This is a single-user app with sign-ups disabled and the alerts are not per user, so read access follows
-- market_signals (using (true)). No secret is stored: titles and bodies are the Telegram texts.
-- Retention: rows older than 30 days are deleted daily by pg_cron (job 'app-alerts-prune'), when pg_cron is installed.

create table if not exists public.app_alerts (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind       text not null check (kind ~ '^[a-z_]{1,32}$'),
  title      text not null check (length(title) between 1 and 200),
  body       text not null default '' check (length(body) <= 4000),
  url        text check (url is null or (url ~ '^https://' and length(url) <= 500))
);
create index if not exists app_alerts_created_at on public.app_alerts (created_at);

alter table public.app_alerts enable row level security;
do $$ begin
  revoke all on table public.app_alerts from anon;
  revoke insert, update, delete, truncate, references, trigger on table public.app_alerts from authenticated;
  grant select on table public.app_alerts to authenticated;
  grant select, insert, delete on table public.app_alerts to service_role;
exception when undefined_object then null;   -- roles exist on Supabase; skip elsewhere
end $$;
drop policy if exists "signed-in users read app alerts" on public.app_alerts;
do $$ begin
  create policy "signed-in users read app alerts" on public.app_alerts for select to authenticated using (true);
exception when undefined_object then null;
end $$;

do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron is not installed: app_alerts retention not scheduled';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'app-alerts-prune';
  perform cron.schedule('app-alerts-prune', '45 3 * * *', 'delete from public.app_alerts where created_at < now() - interval ''30 days''');
end $$;
