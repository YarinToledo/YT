create table public.observer_subscriptions(owner_id uuid primary key references auth.users(id) on delete cascade, enabled boolean not null default true, single_account boolean unique default true check(single_account));
alter table public.observer_subscriptions enable row level security;
revoke all on public.observer_subscriptions from public,anon,authenticated;
insert into public.observer_subscriptions(owner_id) select id from auth.users where (select count(*) from auth.users)=1;
create table public.observer_fmp_runs(
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id) on delete cascade,
 day date not null, dispatched timestamptz not null default now(), claimed timestamptz,
 request_id bigint, result jsonb, unique(owner_id,day)
);
alter table public.observer_fmp_runs enable row level security;
revoke all on public.observer_fmp_runs from public,anon,authenticated;
grant select,update(result) on public.observer_fmp_runs to service_role;
create function public.claim_fmp_run(ticket uuid) returns table(owner_id uuid,day date)
language sql security definer set search_path='' as $$
 update public.observer_fmp_runs f set claimed=clock_timestamp() where f.id=ticket and claimed is null
 and dispatched>now()-interval '2 minutes' returning f.owner_id,f.day;
$$;
revoke all on function public.claim_fmp_run(uuid) from public,anon,authenticated;
grant execute on function public.claim_fmp_run(uuid) to service_role;
create function public.dispatch_fmp(d date default (now() at time zone 'America/New_York')::date)
returns void language plpgsql security definer set search_path='' as $$
declare base text; api text; ticket uuid; rid bigint;
begin
 select max(decrypted_secret) filter(where name='lt_project_url'),max(decrypted_secret) filter(where name='lt_anon_key')
 into base,api from vault.decrypted_secrets where name in ('lt_project_url','lt_anon_key');
 if base is null or api is null then raise exception 'Observer configuration missing';end if;
 insert into public.observer_fmp_runs(owner_id,day)
 select owner_id,d from public.observer_subscriptions where enabled
 on conflict do nothing returning id into ticket;
 if ticket is null then return; end if;
 rid:=net.http_post(url:=rtrim(base,'/')||'/functions/v1/observer-fmp',body:='{}'::jsonb,
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||api,'apikey',api,'x-observer-ticket',ticket::text),timeout_milliseconds:=120000);
 update public.observer_fmp_runs set request_id=rid where id=ticket;
end $$;
revoke all on function public.dispatch_fmp(date) from public,anon,authenticated;
select cron.schedule('ttt-observer-fmp','10 22 * * 1-5','select public.dispatch_fmp()');
