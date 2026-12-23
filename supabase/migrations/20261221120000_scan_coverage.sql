-- Preserve the exact request even when the provider returns no bars.
create table public.scan_coverage (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  requested_at timestamptz not null,
  origin text not null check(origin in ('manual','scheduled')),
  session_day date not null, closed_at timestamptz not null check(closed_at<=requested_at),
  symbols text[] not null check(cardinality(symbols) between 1 and 30),
  denied text[] not null check(denied <@ symbols),
  unique(owner_id,requested_at,origin)
);
alter table public.scan_coverage enable row level security;
revoke all on public.scan_coverage from public,anon,authenticated;
grant select on public.scan_coverage to authenticated;
grant insert on public.scan_coverage to service_role;
create policy own_coverage on public.scan_coverage for select to authenticated using(owner_id=(select auth.uid()));
-- Reference the IBKR observation, never append another signal with FMP provenance.
create function public.latest_scan_coverage() returns jsonb language sql stable security definer set search_path='' as $$
with batch as (
 select * from public.scan_coverage where owner_id=(select auth.uid()) order by requested_at desc,id desc limit 1
), resolved as (
 select s.symbol,b.session_day,b.origin,b.requested_at,
 case when exists(select 1 from public.observer_events f where f.owner_id=b.owner_id and f.day=b.session_day and f.kind='daily_scan' and f.symbol=s.symbol and f.at=b.requested_at and f.at>=b.closed_at and jsonb_array_length(f.bars)>0 and f.bars->-1->>0=b.session_day::text) then 'FMP'
 when s.symbol=any(b.denied) and exists(
 select 1 from public.observer_events e join public.observer_reports r on r.day=e.day and r.scope=e.scope
 where e.scope='IBKR' and e.kind='daily_scan' and e.day=b.session_day and e.symbol=s.symbol
 and r.updated_at>=e.stamp and (r.report->>'invalid')::int=0 and jsonb_array_length(e.bars)>=53
 and e.bars->-1->>0=e.day::text
 and e.at >= b.closed_at
 and e.stamp >= b.closed_at
 ) then 'IBKR' else 'missing' end as source
 from batch b cross join lateral unnest(b.symbols) s(symbol)
)
select jsonb_build_object('day',session_day,'origin',origin,'at',requested_at,
 'rows',jsonb_agg(jsonb_build_object('symbol',symbol,'source',source) order by symbol))
from resolved group by session_day,origin,requested_at
$$;
revoke all on function public.latest_scan_coverage() from public,anon;
grant execute on function public.latest_scan_coverage() to authenticated;
