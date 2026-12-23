create table ttt_r1.owner_lock(singleton boolean primary key default true check(singleton),owner_id uuid not null references auth.users(id) on delete cascade);
revoke all on ttt_r1.owner_lock from public,anon,authenticated;
insert into ttt_r1.owner_lock(owner_id) select t.user_id from public.trades t join ttt_r1.watch w using(symbol) where t.status='OPEN' and t.direction='LONG' and t.investment_horizon='LONG_TERM' group by t.user_id having count(distinct t.symbol)=(select count(*) from ttt_r1.watch);
do $$begin if (select count(*) from ttt_r1.owner_lock)<>1 then raise exception 'owner not unique';end if;end$$;
create function public.ttt_r1_reports() returns jsonb language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select coalesce(jsonb_agg(w.report||jsonb_build_object('checked',w.checked) order by w.symbol),'[]'::jsonb) from ttt_r1.watch w where w.report is not null and exists(select 1 from ttt_r1.owner_lock o where o.owner_id=auth.uid())
$$;
revoke all on function public.ttt_r1_reports() from public,anon;
grant execute on function public.ttt_r1_reports() to authenticated;
