-- Only opaque change notices are published. The authenticated caller re-reads via RLS.
create table public.account_changes_v5(
 user_id uuid primary key references auth.users on delete cascade,
 changed timestamptz not null default clock_timestamp()
);
alter table public.account_changes_v5 enable row level security;
revoke all on public.account_changes_v5 from public,anon,authenticated;
grant select on public.account_changes_v5 to authenticated;
create policy own_changes_v5 on public.account_changes_v5 for select to authenticated using (user_id=(select auth.uid()));
create function public.mark_account_v5() returns trigger language plpgsql security definer set search_path='' as $$
declare who uuid;
begin
 if tg_op='DELETE' then who:=old.user_id; else who:=new.user_id;end if;
 insert into public.account_changes_v5(user_id) select who where exists(select 1 from auth.users where id=who)
 on conflict(user_id) do update set changed=clock_timestamp();
 return null;
end $$;
revoke all on function public.mark_account_v5() from public,anon,authenticated;
create trigger t5_trade after insert or update or delete on public.trades for each row execute function public.mark_account_v5();
create trigger t5_flow after insert or update or delete on public.cash_flows for each row execute function public.mark_account_v5();
create trigger t5_settings after insert or update or delete on public.account_settings for each row execute function public.mark_account_v5();
create trigger t5_watch after insert or update or delete on public.watchlist for each row execute function public.mark_account_v5();
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime' and not puballtables) then
   alter publication supabase_realtime add table public.account_changes_v5;
 end if;
end $$;
