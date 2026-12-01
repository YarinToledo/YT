-- handle_new_user runs only from the on_auth_user_created trigger. Nobody outside the database needs to call it,
-- so remove the default EXECUTE grant (Supabase advisor lints 0028/0029). The trigger keeps working.
-- Applied in production on 2026-12-01.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
