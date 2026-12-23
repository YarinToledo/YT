-- Keep the existing response compatible. Older clients count partial rows as missing.
create or replace function public.latest_scan_coverage() returns jsonb language sql stable security definer set search_path='' as $$
with batch as (
 select * from public.scan_coverage where owner_id=(select auth.uid()) order by requested_at desc,id desc limit 1
), candidates as (
 select s.symbol,b.session_day,b.origin,b.requested_at,
   max(jsonb_array_length(e.bars)) filter(where e.owner_id=b.owner_id and e.at=b.requested_at) as fmp,
   max(jsonb_array_length(e.bars)) filter(where e.scope='IBKR' and e.stamp>=b.closed_at
    and r.updated_at>=e.stamp and (r.report->>'invalid')::int=0 and s.symbol=any(b.denied)) as ibkr
 from batch b cross join lateral unnest(b.symbols) s(symbol)
 left join public.observer_events e on e.day=b.session_day and e.symbol=s.symbol and e.kind='daily_scan'
  and e.at>=b.closed_at and e.bars->-1->>0=b.session_day::text and (e.owner_id=b.owner_id or e.scope='IBKR')
 left join public.observer_reports r on r.day=e.day and r.scope=e.scope
 group by s.symbol,b.session_day,b.origin,b.requested_at
)
select jsonb_build_object('day',session_day,'origin',origin,'at',requested_at,'depth',53,
 'rows',jsonb_agg(jsonb_build_object('symbol',symbol,
 'source',case when fmp>=53 then 'FMP' when ibkr>=53 then 'IBKR' else 'missing' end,
 'bars',coalesce(greatest(fmp,ibkr),0),
 'partialSource',case when greatest(fmp,ibkr) between 1 and 52 then case when fmp>0 then 'FMP' else 'IBKR' end end)
 order by symbol))
from candidates group by session_day,origin,requested_at
$$;
revoke all on function public.latest_scan_coverage() from public,anon;
grant execute on function public.latest_scan_coverage() to authenticated;
