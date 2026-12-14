-- Trade review in the journal: mistake tags, emotion tags and a rules checklist on each trade.
-- The columns belong to trades rows, which RLS already scopes to their owner (user_id = auth.uid()): no policy change.
-- The allowed ids are the site's fixed lists (apps/web); the checks keep the database and the site in step: a new id
-- needs a migration here and the site's list together. Idempotent: safe to run more than once.
-- Existing rows get empty tags and no checklist. Every review is the user's own record, not a recommendation.

alter table public.trades add column if not exists mistakes  text[] not null default '{}';
alter table public.trades add column if not exists emotions  text[] not null default '{}';
alter table public.trades add column if not exists checklist jsonb;

-- Mistake ids.
alter table public.trades drop constraint if exists trades_mistakes_known;
alter table public.trades add constraint trades_mistakes_known check (
  mistakes <@ array['early_entry', 'late_entry', 'chased', 'no_stop', 'moved_stop', 'oversized', 'early_exit', 'late_exit', 'off_plan', 'revenge']::text[]
  and cardinality(mistakes) <= 10
);

-- Emotion ids.
alter table public.trades drop constraint if exists trades_emotions_known;
alter table public.trades add constraint trades_emotions_known check (
  emotions <@ array['calm', 'confident', 'hesitant', 'fearful', 'greedy', 'fomo', 'frustrated', 'bored']::text[]
  and cardinality(emotions) <= 8
);

-- Checklist: {"v": 1, "items": {"<rule_id>": true | false, ...}} with known rule ids only.
create or replace function public.trades_checklist_ok(c jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select c is null or (
    jsonb_typeof(c) = 'object'
    and c->'v' = '1'::jsonb
    and jsonb_typeof(c->'items') = 'object'
    and (select coalesce(bool_and(
          e.key in ('stop_set', 'risk_ok', 'rr_ok', 'in_plan', 'setup_rules', 'no_chase', 'size_ok')
          and jsonb_typeof(e.value) = 'boolean'), true)
         from jsonb_each(c->'items') as e)
    and (select count(*) from jsonb_object_keys(c)) = 2
  )
$$;
revoke all on function public.trades_checklist_ok(jsonb) from public;
do $$ begin
  grant execute on function public.trades_checklist_ok(jsonb) to authenticated, service_role;
exception when undefined_object then null;   -- roles exist on Supabase; skip elsewhere
end $$;

alter table public.trades drop constraint if exists trades_checklist_shape;
alter table public.trades add constraint trades_checklist_shape check (public.trades_checklist_ok(checklist));

-- Size cap (qa): a checklist object stays small; the tag arrays are capped above by their id lists (10 and 8).
alter table public.trades drop constraint if exists trades_checklist_size;
alter table public.trades add constraint trades_checklist_size check (
  checklist is null or (jsonb_typeof(checklist) = 'object' and pg_column_size(checklist) < 2000)
);
