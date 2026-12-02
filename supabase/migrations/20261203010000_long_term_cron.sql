-- Schedules for the long-term Edge Function (lt spec §2.2). Idempotent: safe to run more than once.
--
-- pg_cron calls public.lt_invoke(mode), which posts {mode} to <project>/functions/v1/long-term through pg_net with the
-- headers Authorization: Bearer <anon key>, apikey and x-cron-secret. The three values come from Supabase Vault and are
-- never written in SQL; until all three exist lt_invoke does nothing, so the schedules are harmless before setup:
--   select vault.create_secret('https://<ref>.supabase.co', 'lt_project_url');
--   select vault.create_secret('<anon key>', 'lt_anon_key');
--   select vault.create_secret('<same value as the function secret LT_CRON_SECRET, ≥ 24 chars>', 'lt_cron_secret');
-- Schedules (UTC): lt-universe Sunday 09:15; lt-facts every 2 minutes (the function returns at once when nothing is
-- due); lt-digest Saturday 19:00 (after Shabbat in Israel, A); lt-cron-prune daily 03:30 (cron run history > 7 days).
-- Every output of these jobs is a rule check from the course lessons, not a recommendation.

do $$ begin
  create extension if not exists pg_cron with schema pg_catalog;
exception when others then raise notice 'pg_cron is not available here: %', sqlerrm;
end $$;
do $$ begin
  create extension if not exists pg_net with schema extensions;
exception when others then raise notice 'pg_net is not available here: %', sqlerrm;
end $$;

-- Posts one long-term mode; returns the pg_net request id, or null when a Vault secret, Vault or pg_net is missing.
create or replace function public.lt_invoke(p_mode text)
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
  if p_mode is null or p_mode not in ('universe', 'facts', 'digest') then
    raise exception 'lt_invoke: mode must be universe, facts or digest';
  end if;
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
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 120000)'
      into v_id
      using rtrim(v_url, '/') || '/functions/v1/long-term',
            jsonb_build_object('mode', p_mode),
            jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_anon, 'apikey', v_anon, 'x-cron-secret', v_secret);
  exception when undefined_function or invalid_schema_name or undefined_table then
    return null;   -- no pg_net here
  end;
  return v_id;
end;
$$;

revoke execute on function public.lt_invoke(text) from public;
do $$ begin
  revoke execute on function public.lt_invoke(text) from anon, authenticated;
exception when undefined_object then null;   -- roles exist on Supabase; skip elsewhere
end $$;
do $$ begin
  grant execute on function public.lt_invoke(text) to service_role;
exception when undefined_object then null;
end $$;

-- (Re)create the four jobs by name, so a second run replaces them instead of adding copies.
do $$
declare
  j record;
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron is not installed: no long-term schedules created';
    return;
  end if;
  for j in
    select * from (values
      ('lt-universe',   '15 9 * * 0',  'select public.lt_invoke(''universe'')'),
      ('lt-facts',      '*/2 * * * *', 'select public.lt_invoke(''facts'')'),
      ('lt-digest',     '0 19 * * 6',  'select public.lt_invoke(''digest'')'),
      ('lt-cron-prune', '30 3 * * *',  'delete from cron.job_run_details where end_time < now() - interval ''7 days''')
    ) as t(name, schedule, command)
  loop
    perform cron.unschedule(jobid) from cron.job where jobname = j.name;
    perform cron.schedule(j.name, j.schedule, j.command);
  end loop;
end $$;
