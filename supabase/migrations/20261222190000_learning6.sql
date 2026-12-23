-- Recompute one small aggregate only when that day's scanner report changes.
create function public.scanner_stats6(payload jsonb, feed text, dt date) returns jsonb
language sql immutable set search_path='' as $$
with events as (
 select distinct on (r->>'key') r->>'strategy' strategy,r->>'outcome' outcome,
  r->>'late'='false' and payload->>'invalid'='0' as eligible
 from jsonb_array_elements(case when jsonb_typeof(payload->'records')='array' then payload->'records' else '[]' end)
 with ordinality a(r,seq)
 where r->>'date'=to_char(dt,'YYYY-MM-DD') and r->>'source'=feed and length(r->>'strategy') between 1 and 64
 and length(r->>'symbol')>0 and r->>'key'=concat_ws('|',feed,r->>'date',r->>'symbol',r->>'strategy')
 order by r->>'key',seq desc
), totals as (
 select strategy,count(*) n,count(*) filter(where eligible and outcome='target') targets,
 count(*) filter(where eligible and outcome='stop') stops from events group by strategy
) select coalesce(jsonb_agg(to_jsonb(totals) order by strategy),'[]') from totals
$$;
revoke all on function public.scanner_stats6(jsonb,text,date) from public,anon;
grant execute on function public.scanner_stats6(jsonb,text,date) to authenticated,service_role;
alter table public.observer_reports add column stats6 jsonb generated always as
 (public.scanner_stats6(report,case when owner_id is null then 'IBKR' else 'FMP' end,day)) stored;

create function public.account_v6(known_version text default null,local_zone text default 'Asia/Jerusalem')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare who uuid:=auth.uid(); snapshot jsonb; learning jsonb; stamp text;
begin
 if who is null then raise exception 'Sign-in required'; end if;
 snapshot:=public.account_v51(case when left(known_version,2)='6:' then substr(known_version,3) end,local_zone);
 stamp:='6:'||(snapshot->>'revision');
 if snapshot->>'unchanged'='true' then return jsonb_build_object('revision',stamp,'unchanged',true);end if;
 with samples as (
 select case when owner_id is null then 'IBKR' else 'FMP' end feed,day,s.*
 from public.observer_reports cross join lateral jsonb_to_recordset(stats6) s(strategy text,n int,targets int,stops int)
 where (owner_id is null or owner_id=who) and day between (now() at time zone 'America/New_York')::date-89 and (now() at time zone 'America/New_York')::date
 ), grouped as (
 select feed,strategy,sum(n) n,sum(targets) targets,sum(stops) stops,count(distinct day) filter(where targets+stops>0) days,max(day) latest
 from samples group by feed,strategy
 ), monthlies as (
 select to_char(closed_at at time zone local_zone,'YYYY-MM') period,count(*) n,
 round(sum((case when direction='LONG' then 1 else -1 end)*(exit_price-entry_price)*quantity-fees)::numeric,2) net
 from public.trades where user_id=who and status='CLOSED' and closed_at is not null and exit_price>0 and investment_horizon is distinct from 'LONG_TERM'
 group by 1 order by 1 desc limit 12
 )
 select jsonb_build_object('signals',coalesce((select jsonb_agg(to_jsonb(g) order by feed,strategy) from grouped g),'[]'),
 'months',coalesce((select jsonb_agg(to_jsonb(m) order by period desc) from monthlies m),'[]')) into learning;
 return jsonb_set(snapshot,'{summary51,learning}',learning)||jsonb_build_object('revision',stamp);
end $$;
revoke all on function public.account_v6(text,text) from public,anon;
grant execute on function public.account_v6(text,text) to authenticated;
