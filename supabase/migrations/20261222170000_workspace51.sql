-- Per-account changes stay private. Public market updates have no account identifiers.
alter table public.account_changes_v5 add column token uuid not null default gen_random_uuid();
create function public.change_token51() returns trigger language plpgsql set search_path='' as $$
begin new.token:=gen_random_uuid(); return new; end $$;
create trigger token51 before update on public.account_changes_v5 for each row execute function public.change_token51();
create trigger research51 after insert or update or delete on public.research_theses for each row execute function public.mark_account_v5();

create table public.market_change51(kind text primary key, token uuid not null default gen_random_uuid());
insert into public.market_change51(kind) values ('lt_prices'),('plan_results'),('IBKR');
alter table public.market_change51 enable row level security;
revoke all on public.market_change51 from public,anon,authenticated;
grant select on public.market_change51 to authenticated;
create policy market_read51 on public.market_change51 for select to authenticated using(true);
create function public.market_notify51() returns trigger language plpgsql security definer set search_path='' as $$
declare owner uuid;
begin
 if tg_table_name='observer_reports' then
   if tg_op='DELETE' then owner:=old.owner_id; else owner:=new.owner_id;end if;
   if owner is null then update public.market_change51 set token=gen_random_uuid() where kind='IBKR';
   else
     insert into public.account_changes_v5(user_id) select owner where exists(select 1 from auth.users where id=owner)
     on conflict(user_id) do update set changed=clock_timestamp();
   end if;
 else
   update public.market_change51 set token=gen_random_uuid() where kind=tg_table_name;
 end if;
 return null;
end $$;
revoke all on function public.market_notify51() from public,anon,authenticated;
create trigger price51 after insert or update or delete or truncate on public.lt_prices for each statement execute function public.market_notify51();
create trigger results51 after insert or update or delete or truncate on public.plan_results for each statement execute function public.market_notify51();
create trigger report51 after insert or update or delete on public.observer_reports for each row execute function public.market_notify51();
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime' and not puballtables) then
  alter publication supabase_realtime add table public.market_change51;
 end if;
end $$;

-- Keep the previous RPC usable by old clients. One MVCC snapshot covers both checks and reads.
create function public.account_v51(known_version text default null,local_zone text default 'Asia/Jerusalem')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare who uuid:=auth.uid(); stamp text; snapshot jsonb; summary jsonb;
begin
 if who is null then raise exception 'Authentication required';end if;
 select md5(concat_ws('|','51',who,local_zone,(now() at time zone local_zone)::date,
  (now() at time zone 'America/New_York')::date,
  (select token from public.account_changes_v5 where user_id=who),
  (select string_agg(token::text,',' order by kind) from public.market_change51))) into stamp;
 if stamp=known_version then return jsonb_build_object('revision',stamp,'unchanged',true);end if;
 snapshot:=public.account_v5(null,local_zone);
 with journal as (
  select symbol,closed_at,abs(entry_price-stop_loss)*quantity risk,
    case when exit_price>0 then (case when direction='LONG' then 1 else -1 end)*(exit_price-entry_price)*quantity-fees end pnl
  from public.trades where user_id=who and status='CLOSED' and investment_horizon is distinct from 'LONG_TERM'
 ), totals as (
  select count(pnl) n,count(*)-count(pnl) missing,count(*) filter(where pnl>0) wins,count(*) filter(where pnl<0) losses,
   coalesce(sum(pnl) filter(where pnl>0),0) gp,coalesce(-sum(pnl) filter(where pnl<0),0) gl,
   avg(pnl/nullif(risk,0)) avgr, avg(pnl) expectancy, max(pnl) best,min(pnl) worst,coalesce(sum(pnl),0) net,
   count(*) filter(where pnl is not null and (risk is null or risk=0)) undefined_r,
   count(*) filter(where risk>0 and pnl < -risk) over_r
  from journal
 ), watch as (
  select w.symbol,p.day,round(100*(p.last_close/nullif(p.prev,0)-1),2) move
  from public.watchlist w left join lateral (
    select max(day) as day,(array_agg(close order by day desc))[1] last_close,(array_agg(close order by day desc))[2] prev
    from (select day,close from public.lt_prices where symbol=w.symbol order by day desc limit 2) px
  ) p on true where w.user_id=who
 ), investments as (
  select symbol,sum(quantity) qty from public.trades where user_id=who and status='OPEN' and investment_horizon='LONG_TERM' and direction='LONG' group by symbol
 ), exposure as (
  select i.symbol,i.qty*(h->>'price')::numeric v from investments i join jsonb_array_elements(snapshot#>'{closing,rows}') h on h->>'sym'=i.symbol
 ), results as (
  select strategy,count(*) n,round(avg(r_gross),2) mean_r,max(result_day) last_day
  from public.plan_results where filled and status in ('stopped','target','eod') and abs(r_gross)<=20
  group by strategy
 ), research as (
  select ticker,max(created_at) latest,count(*) reports from public.research_theses where user_id=who group by ticker
 )
 select jsonb_build_object(
  'stats',jsonb_build_object('closed',n,'missingExit',missing,'wins',wins,'losses',losses,'winRate',wins::numeric/nullif(wins+losses,0),
   'grossProfit',gp,'grossLoss',gl,'profitFactor',gp/nullif(gl,0),'avgWin',gp/nullif(wins,0),'avgLoss',-gl/nullif(losses,0),
   'expectancy',expectancy,'avgR',avgr,'best',best,'worst',worst,'net',net),
  'overRisk',over_r,'missingRisk',undefined_r,
  'watch',coalesce((select jsonb_agg(to_jsonb(watch) order by abs(move) desc nulls last,symbol) from watch),'[]'),
  'weights',coalesce((select jsonb_agg(jsonb_build_object('symbol',symbol,'pct',round(100*v/nullif((select sum(v) from exposure),0),1)) order by v desc,symbol) from exposure),'[]'),
  'forward',coalesce((select jsonb_agg(to_jsonb(results) order by n desc,strategy) from results),'[]'),
  'research',coalesce((select jsonb_agg(to_jsonb(research) order by latest desc,ticker) from research),'[]')
 ) into summary from totals;
 return snapshot||jsonb_build_object('revision',stamp,'summary51',summary);
end $$;
revoke all on function public.account_v51(text,text) from public,anon;
grant execute on function public.account_v51(text,text) to authenticated;
