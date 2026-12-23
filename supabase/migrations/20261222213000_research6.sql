-- Public company data only. Reuse the existing lt-facts schedule.
create table public.lt_briefs6 (
 symbol text not null references public.lt_facts(symbol) on delete cascade,
 period_end date not null,
 revision integer not null default 1,
 observed_at timestamptz not null,
 report jsonb not null,
 primary key(symbol,period_end)
);
alter table public.lt_briefs6 enable row level security;
revoke all on public.lt_briefs6 from public,anon,authenticated;
grant select on public.lt_briefs6 to authenticated;
create policy read_company_briefs on public.lt_briefs6 for select to authenticated using(true);

create function public.research6(s jsonb) returns jsonb language sql immutable strict
set search_path='' as $$
with q as (
 select s#>'{q,cur}' c,s#>'{q,yearAgo}' p,s#>>'{q,cur,end}' e
), pair as (
 select k,e,
 case when k='debt' then case when s#>>'{bal,end}'=e then s#>'{bal,debt}' end else c->k end a,
 case when k='debt' then case when s#>>'{bal,end}'=e and
    (e::date-(s#>>'{balPrev,end}')::date) between 350 and 380 then s#>'{balPrev,debt}' end else p->k end b
 from q cross join unnest(array['rev','op','ocf','capex','debt']) k
), vals as (
 select k,e,case when jsonb_typeof(a)='number' then a::numeric end x,
 case when jsonb_typeof(b)='number' then b::numeric end y from pair
), aggregate_values as (
 select jsonb_object_agg(k,jsonb_build_object('current',x,'previous',y,
 'pct',case when y>0 then round(100*(x-y)/y,1) end,
 'filing',case when x is not null and s->'src'->k->>'end'=e then s->'src'->k end)) f,
 bool_or(x is null or y is null) partial,
 max(x) filter(where k='rev') r,max(y) filter(where k='rev') r0,
 max(x) filter(where k='op') o,max(y) filter(where k='op') o0,
 max(x-y) filter(where k='ocf') cf,max(x-y) filter(where k='debt') debt_delta
 from vals
)
select jsonb_build_object('currency',s->>'currency','cik',s->>'cik','period_end',e,
 'derived',s#>'{q,cur,derived}','flags',s->'flags','facts',f,'partial',partial,
 'margin_delta_pp',case when r>0 and r0>0 then round(100*(o/r-o0/r0),2) end,
 'questions',to_jsonb(array_remove(array[
 case when r>r0 and cf<0 then 'cash_gap' end,
 case when r>0 and r0>0 and o/r<o0/r0 then 'margin_down' end,
 case when debt_delta>0 then 'debt_up' end,
 case when partial then 'missing' end
 ],null)))
from q,aggregate_values where s->>'v'='1' and e ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 and s->>'currency' ~ '^[A-Z]{3}$' and s->>'cik' ~ '^[0-9]{1,10}$'
$$;
revoke all on function public.research6(jsonb) from public,anon,authenticated;

create function public.refresh_research6() returns trigger language plpgsql security definer set search_path='' as $$
declare brief jsonb;
begin
 brief:=public.research6(new.series);
 if brief is null or (brief->>'period_end')::date > (new.fetched_at at time zone 'UTC')::date then return new;end if;
 insert into public.lt_briefs6 as t(symbol,period_end,observed_at,report)
 values(new.symbol,(brief->>'period_end')::date,new.fetched_at,brief)
 on conflict(symbol,period_end) do update set
 observed_at=excluded.observed_at,report=excluded.report,
 revision=t.revision+case when t.report is distinct from excluded.report then 1 else 0 end
 where excluded.observed_at>=t.observed_at;
 return new;
exception when others then
 -- A malformed record must not interrupt the existing ingestion job.
 raise warning 'research6 skipped % (%)',new.symbol,sqlstate;
 return new;
end $$;
revoke all on function public.refresh_research6() from public,anon,authenticated;
create trigger refresh_research6 after insert or update of series,fetched_at on public.lt_facts
for each row execute function public.refresh_research6();
