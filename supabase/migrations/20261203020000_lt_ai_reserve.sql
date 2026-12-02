-- The daily cap on paid long-term AI calls (design-longSpec §2.6): one statement reads and raises the counter, so two
-- requests that arrive together cannot both pass the cap (market-data reserveLtAiUse calls it through rpc).
-- Idempotent: safe to run more than once. Needs 20261202000000_long_term.sql (lt_reference). Service role only.

-- Counts one call for p_key (ai_usage:<day>) and returns the new count; no row when p_max calls are already counted.
create or replace function public.lt_ai_reserve(p_key text, p_day date, p_max int)
returns int
language sql
security definer
set search_path = public
as $$
  insert into public.lt_reference as r (key, as_of, data)
  values (p_key, p_day, jsonb_build_object('count', 1))
  on conflict (key) do update
    set data = jsonb_build_object('count', coalesce((r.data->>'count')::int, 0) + 1), as_of = excluded.as_of
    where coalesce((r.data->>'count')::int, 0) < p_max
  returning (data->>'count')::int;
$$;

revoke execute on function public.lt_ai_reserve(text, date, int) from public;
do $$ begin
  revoke execute on function public.lt_ai_reserve(text, date, int) from anon, authenticated;
exception when undefined_object then null;   -- roles exist on Supabase; skip elsewhere
end $$;
do $$ begin
  grant execute on function public.lt_ai_reserve(text, date, int) to service_role;
exception when undefined_object then null;
end $$;
