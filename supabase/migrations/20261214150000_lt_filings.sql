-- New SEC filings of the long-term holdings (long-term mode 'filings', supabase/functions/long-term/filings.ts).
-- Idempotent: safe to run more than once. Needs 20261202000000_long_term.sql and 20261203010000_long_term_cron.sql.
--
-- lt_filings_seen: the accession numbers already sent to Telegram, so each filing is announced once. Written only by
-- the long-term function with the service role (no policies; anon and authenticated have no access). Rows older than
-- 180 days by filing date are deleted by the function.
-- lt_invoke: the same function as in 20261203010000_long_term_cron.sql, with 'filings' added to the allowed modes.
-- Schedule 'lt-filings': every 30 minutes, Monday to Friday (UTC). It reports that a filing exists, not a recommendation.

create table if not exists public.lt_filings_seen (
  accession text primary key check (accession ~ '^[0-9]{10}-[0-9]{2}-[0-9]{6}$'),
  cik       text not null check (cik ~ '^[0-9]{10}$'),
  symbol    text not null check (symbol ~ '^[A-Z0-9.\-]{1,12}$'),
  form      text not null check (length(form) <= 12),
  filed     date not null,
  sent_at   timestamptz not null default now()
);
create index if not exists lt_filings_seen_cik on public.lt_filings_seen (cik);

alter table public.lt_filings_seen enable row level security;
revoke all on table public.lt_filings_seen from public;
do $$ begin
  revoke all on table public.lt_filings_seen from anon, authenticated;
  grant select, insert, delete on table public.lt_filings_seen to service_role;
exception when undefined_object then null;   -- roles exist on Supabase; skip elsewhere
end $$;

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
  if p_mode is null or p_mode not in ('universe', 'facts', 'digest', 'filings') then
    raise exception 'lt_invoke: mode must be universe, facts, digest or filings';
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


do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron is not installed: lt-filings not scheduled';
    return;
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'lt-filings';
  perform cron.schedule('lt-filings', '*/30 * * * 1-5', 'select public.lt_invoke(''filings'')');
end $$;
