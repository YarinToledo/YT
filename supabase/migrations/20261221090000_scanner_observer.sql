-- Capture the same shared IBKR feed as market_signals. Each private FMP feed belongs to one user.
create table public.observer_events (
 id bigint generated always as identity primary key,
 owner_id uuid references auth.users(id) on delete cascade,
 scope text generated always as (coalesce(owner_id::text,'IBKR')) stored,
 day date not null, symbol text not null, kind text not null check(kind in ('daily_scan','opening_bars')),
 stamp timestamptz not null default clock_timestamp(), at timestamptz not null,
 bars jsonb not null check(jsonb_typeof(bars)='array'),
 unique(scope,day,symbol,kind,at)
);
create index observer_events_window on public.observer_events(scope,day,id);
create sequence public.observer_revision;
create table public.observer_jobs (
 scope text not null, day date not null, revision bigint not null default nextval('public.observer_revision'),
 owner_id uuid references auth.users(id) on delete cascade,
 changed timestamptz not null default now(),primary key(scope,day)
);
create table public.observer_reports (
 scope text not null, day date not null, owner_id uuid references auth.users(id) on delete cascade,
 report jsonb not null, updated_at timestamptz not null default now(),primary key(scope,day),
 check(scope=coalesce(owner_id::text,'IBKR'))
);
alter table public.observer_events enable row level security;
alter table public.observer_jobs enable row level security;
alter table public.observer_reports enable row level security;
revoke all on public.observer_events,public.observer_jobs,public.observer_reports from public,anon,authenticated;
grant select on public.observer_reports to authenticated;
grant select,insert on public.observer_events to service_role;
grant select on public.observer_jobs to service_role;
create policy observer_read on public.observer_reports for select to authenticated
 using (owner_id is null or owner_id=(select auth.uid()));

-- A batch reopens earlier reports, so a late bar can fill an actual gap.
create function public.observer_queue() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.observer_jobs(scope,day,owner_id)
 select distinct e.scope,e.day,e.owner_id from inserted n join public.observer_events e
 on e.scope=n.scope and e.day between n.day-15 and n.day and e.kind='daily_scan'
 order by 1,2
 on conflict(scope,day) do update set revision=excluded.revision,changed=now();
 return null;
end $$;
create trigger observer_queue after insert on public.observer_events referencing new table as inserted
 for each statement execute function public.observer_queue();

create function public.capture_observer() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind in ('daily_scan','opening_bars') and new.symbol is not null and jsonb_typeof(new.payload->'bars')='array' then
   insert into public.observer_events(day,symbol,kind,at,bars)
   values(new.trading_day,new.symbol,new.kind,coalesce((new.payload->>'at')::timestamptz,new.created_at),
     jsonb_path_query_array(new.payload,'$.bars[last - 56 to last]'))
   on conflict do nothing;
 end if;
 return new;
exception when invalid_datetime_format or datetime_field_overflow then
 raise warning 'Observer ignored invalid market timestamp';
 return new;
when others then
 raise warning 'Observer capture deferred %',sqlstate;
 return new;
end $$;
create trigger capture_observer after insert or update of payload on public.market_signals
 for each row execute function public.capture_observer();

-- Lock the batch until publication. A stale job must not overwrite a newer revision.
create function public.finish_observation(p_scope text,p_day date,p_revision bigint,p_report jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare owned uuid;
begin
 delete from public.observer_jobs where scope=p_scope and day=p_day and revision=p_revision returning owner_id into owned;
 if not found then return false; end if;
 insert into public.observer_reports(scope,day,owner_id,report) values(p_scope,p_day,owned,p_report)
 on conflict(scope,day) do update set report=excluded.report,updated_at=now();
 return true;
end $$;
revoke execute on function public.capture_observer(), public.observer_queue(),public.finish_observation(text,date,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.finish_observation(text,date,bigint,jsonb) to service_role;

create table public.observer_ticks (
 token uuid primary key default gen_random_uuid(), dispatched timestamptz not null default clock_timestamp(),
 request_id bigint, claimed timestamptz
);
alter table public.observer_ticks enable row level security;
revoke all on public.observer_ticks from public,anon,authenticated;
create function public.claim_observer_tick(ticket uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update public.observer_ticks set claimed=clock_timestamp() where token=ticket and claimed is null and dispatched>now()-interval '2 minutes';
 return found;
end $$;
revoke all on function public.claim_observer_tick(uuid) from public,anon,authenticated;
grant execute on function public.claim_observer_tick(uuid) to service_role;
create function public.refresh_observer_events() returns void language sql security definer set search_path='' as $$
 insert into public.observer_events(day,symbol,kind,at,stamp,bars)
 select m.trading_day,m.symbol,m.kind,(m.payload->>'at')::timestamptz,coalesce(m.updated_at,m.created_at),
 jsonb_path_query_array(m.payload,'$.bars[last - 56 to last]')
 from public.market_signals m where kind in ('daily_scan','opening_bars') and symbol is not null
 and trading_day>=current_date-15 and jsonb_typeof(payload->'bars')='array'
 and pg_catalog.pg_input_is_valid(payload->>'at','timestamp with time zone')
 and not exists(select 1 from public.observer_events e where e.scope='IBKR' and e.day=m.trading_day and e.symbol=m.symbol and e.kind=m.kind and e.at=(m.payload->>'at')::timestamptz)
 on conflict do nothing;
$$;
revoke all on function public.refresh_observer_events() from public,anon,authenticated;
