-- Append-only user records. No trade or portfolio changes.
create table public.decision_records (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 payload jsonb not null check(jsonb_typeof(payload)='object' and octet_length(payload::text)<16384)
);
create index decision_user_time on public.decision_records(user_id,created_at desc);
alter table public.decision_records enable row level security;
revoke all on public.decision_records from public,anon,authenticated;
grant select,insert(payload) on public.decision_records to authenticated;
create policy decision_read on public.decision_records for select to authenticated using(auth.uid()=user_id);
create policy decision_create on public.decision_records for insert to authenticated with check(auth.uid()=user_id);
