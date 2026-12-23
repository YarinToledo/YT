-- Single consistent snapshot, caller permissions only. No scheduled jobs or writes.
create or replace function public.account_v5(known_version text default null,local_zone text default 'Asia/Jerusalem')
returns jsonb language sql stable security invoker set search_path='' as $$
with me as (select auth.uid() as uid),
s as (select * from public.account_settings where user_id=(select uid from me)),
t as materialized (select * from public.trades where user_id=(select uid from me)),
f as (select id,flow_date,amount,note,created_at from public.cash_flows where user_id=(select uid from me)),
w as (select symbol,company,note,created_at from public.watchlist where user_id=(select uid from me)),
lots as (
 select symbol, sum(quantity) qty, sum(entry_price*quantity+fees) cost,
 (array_agg(company order by created_at desc,id))[1] as company
 from t where status='OPEN' group by symbol
), prices as (
 select l.*,p.history,p.price,p.prev,p.last_day,p.n from lots l
 cross join lateral (
  select jsonb_agg(jsonb_build_array(day,close) order by day) history,
    (array_agg(close order by day desc))[1] price,(array_agg(close order by day desc))[2] prev,
    max(day) last_day,count(*) n
  from (select day,close from public.lt_prices where symbol=l.symbol order by day desc limit 77) q
 ) p
), totals as (
 select count(*) filter(where status='CLOSED') closed,
 coalesce(sum((case when direction='LONG' then 1 else -1 end)*(exit_price-entry_price)*quantity-fees)
 filter(where status='CLOSED'),0) as realized,
 count(*) filter(where (status='CLOSED' and coalesce(exit_price,0)<=0) or (status='OPEN' and direction='SHORT'))=0 ok
 from t
), positions as (
 select count(*)>=2 and min(n)>=22 and count(distinct last_day)=1 and bool_and(symbol ~ '^[-A-Z0-9.^]+$') valid,
 max(last_day) last_day,sum(price*qty) invested,sum(cost) basis,sum(qty*(price-prev)) daily,
 jsonb_agg(jsonb_build_object('sym',symbol,'name',company,'qty',qty,'cost',cost,'price',price,'value',price*qty,
 'gain',price*qty-cost,'history',history,'day',100*(price/nullif(prev,0)-1)) order by price*qty desc,symbol) as holdings
 from prices
), base as (
 select s.starting_capital+coalesce((select sum(amount) from f),0) capital,totals.*,positions.*
 from s cross join totals cross join positions
), calc as (
 select *, capital+realized-basis cash from base
), bounds as (
 select date_trunc('day',now() at time zone local_zone) at time zone local_zone d,
 date_trunc('week',now() at time zone local_zone) at time zone local_zone w
), journal as (
 select t.*, case when status='CLOSED' and exit_price>0 and closed_at is not null then
 (case when direction='LONG' then 1 else -1 end)*(exit_price-entry_price)*quantity-fees else 0 end pnl,
 investment_horizon is distinct from 'LONG_TERM' trading from t
), periods as (
 select coalesce(sum(pnl),0) net,coalesce(sum(pnl) filter(where closed_at>=b.d),0) day_net,
 coalesce(sum(pnl) filter(where closed_at>=b.w),0) week_net,
 greatest(0,-sum(pnl) filter(where trading and closed_at>=b.d)) dl,
 greatest(0,-sum(pnl) filter(where trading and closed_at>=b.w)) wl,
 count(*) filter(where trading and status='OPEN') slots,
 coalesce(sum(abs(entry_price-stop_loss)*quantity) filter(where trading and status='OPEN'),0) exposure
 from journal cross join bounds b
), limits as (
 select (capital+net) equity,(capital+net)*0.25 trading_capital,
 (capital+net-day_net)*0.25*s.daily_loss_limit_pct/100 daily_limit,
 (capital+net-week_net)*0.25*s.weekly_loss_limit_pct/100 weekly_limit,
 dl,wl,slots,exposure,s.max_open_positions,s.risk_per_trade_pct
 from calc cross join periods cross join s
), risk_json as (
 select jsonb_build_object('equity',equity,'tradingCapital',trading_capital,'riskPerTrade',trading_capital*risk_per_trade_pct/100,
 'dailyLimit',daily_limit,'weeklyLimit',weekly_limit,'dailyLoss',dl,'weeklyLoss',wl,'openRisk',exposure,'openCount',slots,
 'dailyLocked',dl>=daily_limit and daily_limit>0,'weeklyLocked',wl>=weekly_limit and weekly_limit>0,
 'noCapital',trading_capital<=0 or daily_limit<=0 or weekly_limit<=0,'positionsFull',slots>=max_open_positions) result from limits
), briefs as (
 select distinct on (scope) case when owner_id is null then 'IBKR' else 'FMP' end source,
 report->'brief' summary,updated_at
 from public.observer_reports where (owner_id is null or owner_id=(select uid from me))
 and report ? 'brief' order by scope,day desc
), payload as (
 select jsonb_build_object(
 'risk',(select result from risk_json),
 'briefs',coalesce((select jsonb_agg(to_jsonb(briefs) order by source) from briefs),'[]'::jsonb),
 'settings',(select to_jsonb(s)-'user_id'-'prefs' from s),
 'trades',coalesce((select jsonb_agg(to_jsonb(t)-'user_id' order by created_at desc,id) from t),'[]'::jsonb),
 'flows',coalesce((select jsonb_agg(to_jsonb(f)-'created_at' order by flow_date,created_at,id) from f),'[]'::jsonb),
 'watch',coalesce((select jsonb_agg(to_jsonb(w) order by created_at,symbol) from w),'[]'::jsonb),
 'closing',case when ok and valid and cash+invested>0 then jsonb_build_object(
 'cash',cash,'capital',capital,'real',realized,'closed',closed,'invested',invested,'total',cash+invested,
 'daily',daily,'date',to_char(last_day,'DD.MM.YYYY'),'rows',holdings) end) body
 from calc
), versioned as materialized (select body,md5(body::text) revision from payload)
select case when known_version=revision then jsonb_build_object('unchanged',true,'revision',revision)
 else body||jsonb_build_object('revision',revision) end from versioned
$$;
revoke all on function public.account_v5(text,text) from public,anon;
grant execute on function public.account_v5(text,text) to authenticated;
