create schema ttt_r1;
revoke all on schema ttt_r1 from public,anon,authenticated;
create table ttt_r1.watch(symbol text primary key, evidence jsonb not null, history jsonb not null, report jsonb, checked timestamptz,revision int not null default 0);
create table ttt_r1.jobs(id bigint primary key, symbol text, started timestamptz default now(), finished timestamptz, coverage int, source_day date, mode text);
revoke all on all tables in schema ttt_r1 from public,anon,authenticated;
do $$begin perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'ttt_r1_cron');end$$;
create function public.ttt_r1_input(symbol_in text) returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $fn$
 select jsonb_build_object('x',(
select to_jsonb(snapshot) from (select c.symbol,c.cik,c.name,m.m,
  (select jsonb_agg(array[z.day::text,z.close::text]) from (select day,close from lt_prices where symbol=c.symbol and day<=(m.m->>'day')::date order by day desc limit 21) z) prices,(select jsonb_build_object('n',count(*),'growth',percentile_cont(0.5) within group(order by (p.m->>'revY')::float),'nm',percentile_cont(0.5) within group(order by (p.m->>'nm')::float),'pe',percentile_cont(0.5) within group(order by (p.m->>'pe')::float) filter(where (p.m->>'pe')::float>0)) from lt_metrics p where p.sector=m.sector and p.symbol<>c.symbol and p.m->>'cur'='USD' and p.m->>'basis'='ttm' and (m.m->>'day')::date-(p.m->>'day')::date between 0 and 7 and (p.m->>'end')::date >= (m.m->>'day')::date-200) peers from lt_companies c join lt_metrics m using(symbol) where c.symbol=upper(symbol_in)) snapshot
),'e',evidence,'h',history,'revision',revision) from ttt_r1.watch where symbol=symbol_in
$fn$;
create function public.ttt_r1_finish(sym text,rev int,job bigint,source jsonb,memory jsonb,result jsonb,kind text) returns boolean language plpgsql security definer set search_path=pg_catalog,pg_temp as $fn$
begin
 if result->>'symbol' is distinct from sym or jsonb_array_length(result->'rows') is distinct from 12 or source->>'day' is distinct from result->>'day' or (result->>'day')::date>current_date then return false;end if;
 update ttt_r1.watch set evidence=source,history=memory,report=result,checked=clock_timestamp(),revision=revision+1 where symbol=sym and revision=rev and history->0=memory->0 and evidence->>'day'<=source->>'day' and exists(select 1 from ttt_r1.jobs where id=job and symbol=sym and finished is null and started>now()-interval '4 minutes');
 if not found then return false;end if;
 update ttt_r1.jobs set finished=clock_timestamp(),coverage=(select count(*) from jsonb_array_elements(result->'rows') r where r->>'partial'='false'),source_day=(result->>'day')::date,mode=kind where id=job;
 return true;
end $fn$;
revoke all on function public.ttt_r1_input(text), public.ttt_r1_finish(text,int,bigint,jsonb,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.ttt_r1_input(text),public.ttt_r1_finish(text,int,bigint,jsonb,jsonb,jsonb,text) to service_role;
