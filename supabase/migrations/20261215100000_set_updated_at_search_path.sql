-- qa security review 2026-Q4, L-1 (Supabase linter: function_search_path_mutable). set_updated_at() is the
-- updated_at trigger on trades and account_settings (20261117000000_init.sql). It is security invoker and only calls
-- now(), so the risk is low; pinning an empty search_path removes the warning and any lookup through the caller's path.
-- now() is pg_catalog, which is always searched, so the body needs no change. Idempotent; the triggers are kept.
alter function public.set_updated_at() set search_path = '';
