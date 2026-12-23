create function public.tick_observer() returns void language plpgsql security definer set search_path='' as $$
declare base text; api text; ticket uuid; rid bigint;
begin
 perform public.refresh_observer_events();
 if not exists(select from public.observer_jobs) then return; end if;
 select max(decrypted_secret) filter(where name='lt_project_url'),max(decrypted_secret) filter(where name='lt_anon_key')
 into base,api from vault.decrypted_secrets where name in ('lt_project_url','lt_anon_key');
 if base is null or api is null then raise exception 'Observer configuration missing';end if;
 insert into public.observer_ticks default values returning token into ticket;
 rid:=net.http_post(url:=rtrim(base,'/')||'/functions/v1/observer',body:='{}'::jsonb,
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||api,'apikey',api,'x-observer-ticket',ticket::text),timeout_milliseconds:=120000);
 update public.observer_ticks set request_id=rid where token=ticket;
end $$;
revoke all on function public.tick_observer() from public,anon,authenticated;
select cron.schedule('ttt-scan-observer','*/5 * * * *','select public.tick_observer()');
