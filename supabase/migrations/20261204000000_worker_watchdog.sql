-- Worker watchdog (audit reliability finding 1). Idempotent: safe to run more than once.
--
-- pg_cron calls public.worker_watchdog_invoke() every 5 minutes; it posts to <project>/functions/v1/watchdog through
-- pg_net with the same three Vault secrets as public.lt_invoke (20261203010000_long_term_cron.sql): lt_project_url,
-- lt_anon_key and lt_cron_secret (= the function secret LT_CRON_SECRET, ≥ 24 chars). Until all three exist it does
-- nothing, so the schedule is harmless before setup. The function reads the newest heartbeat in market_signals and sends
-- one Telegram message when the IBKR worker goes silent or TWS disconnects, and one when it is back.
-- worker_watchdog holds that state (one row, id = 'worker'): service role only (RLS on, no policies).

do $$ begin
  create extension if not exists pg_cron with schema pg_catalog;
exception when others then raise notice 'pg_cron is not available here: %', sqlerrm;
end $$;
do $$ begin
  create extension if not exists pg_net with schema extensions;
exception when others then raise notice 'pg_net is not available here: %', sqlerrm;
end $$;

create table if not exists public.worker_watchdog (
  id           text primary key default 'worker' check (id = 'worker'),
  status       text not null default 'ok' check (status in ('ok', 'silent', 'disconnected')),
  since        timestamptz,            -- start of the current bad state; null when ok
  last_sent    timestamptz,            -- last Telegram message
  last_beat_at timestamptz,            -- newest heartbeat seen (heartbeat rows are pruned after 3 days)
  checked_at   timestamptz,
  updated_at   timestamptz not null default now()
);

alter table public.worker_watchdog enable row level security;
revoke all on table public.worker_watchdog from public;
do $$ begin
  revoke all on table public.worker_watchdog from anon, authenticated;
exception when undefined_object then null;   -- roles exist on Supabase; skip elsewhere
end $$;
do $$ begin
  grant select, insert, update, delete on table public.worker_watchdog to service_role;
exception when undefined_object then null;
end $$;

-- Posts one watchdog check; returns the pg_net request id, or null when a Vault secret, Vault or pg_net is missing.
create or replace function public.worker_watchdog_invoke()
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url    text;
  v_anon   text;
  v_secret text;
  v_id     bigint;
begin
  begin
    execute $q$
      select max(decrypted_secret) filter (where name = 'lt_project_url'),
             max(decrypted_secret) filter (where name = 'lt_anon_key'),
             max(decrypted_secret) filter (where name = 'lt_cron_secret')
      from vault.decrypted_secrets
      where name in ('lt_project_url', 'lt_anon_key', 'lt_cron_secret')
    $q$ into v_url, v_anon, v_secret;
  exception when others then
    return null;   -- no Vault here
  end;
  if v_url is null or v_anon is null or v_secret is null or v_url !~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?/?$' or length(v_secret) < 24 then
    return null;
  end if;
  begin
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 60000)'
      into v_id
      using rtrim(v_url, '/') || '/functions/v1/watchdog',
            '{}'::jsonb,
            jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_anon, 'apikey', v_anon, 'x-cron-secret', v_secret);
  exception when undefined_function or invalid_schema_name or undefined_table then
    return null;   -- no pg_net here
  end;
  return v_id;
end;
$$;

revoke execute on function public.worker_watchdog_invoke() from public;
do $$ begin
  revoke execute on function public.worker_watchdog_invoke() from anon, authenticated;
exception when undefined_object then null;
end $$;
do $$ begin
  grant execute on function public.worker_watchdog_invoke() to service_role;
exception when undefined_object then null;
end $$;

-- (Re)create the job by name, so a second run replaces it instead of adding a copy.
do $$ begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron is not installed: no worker-watchdog schedule created';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'worker-watchdog';
  perform cron.schedule('worker-watchdog', '*/5 * * * *', 'select public.worker_watchdog_invoke()');
end $$;
