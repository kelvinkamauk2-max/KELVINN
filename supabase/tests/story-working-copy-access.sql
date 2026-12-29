-- Migration 48 access-control regression checks.
-- Run after migrations 45, 47 and 48 on the disposable local Supabase database.
begin;

do $$
begin
  if has_column_privilege('anon', 'public.stories', 'body', 'SELECT') then
    raise exception 'anon can still select stories.body';
  end if;
  if has_column_privilege('authenticated', 'public.stories', 'body', 'SELECT') then
    raise exception 'authenticated readers can still select stories.body';
  end if;
  if has_column_privilege('anon', 'public.stories', 'editor_note', 'SELECT') then
    raise exception 'anon can select stories.editor_note';
  end if;
  if has_column_privilege('authenticated', 'public.stories', 'editor_note', 'SELECT') then
    raise exception 'authenticated readers can select stories.editor_note';
  end if;
  if not has_column_privilege('anon', 'public.stories', 'title', 'SELECT') then
    raise exception 'anon lost public story metadata access';
  end if;
  if not has_column_privilege('authenticated', 'public.stories', 'title', 'SELECT') then
    raise exception 'authenticated readers lost public story metadata access';
  end if;
  if has_table_privilege('anon', 'public.stories', 'INSERT')
    or has_table_privilege('anon', 'public.stories', 'UPDATE')
    or has_table_privilege('anon', 'public.stories', 'DELETE') then
    raise exception 'anon retains a write privilege on stories';
  end if;
  if has_table_privilege('authenticated', 'public.stories', 'TRUNCATE')
    or has_table_privilege('authenticated', 'public.stories', 'TRIGGER')
    or has_table_privilege('authenticated', 'public.stories', 'REFERENCES') then
    raise exception 'authenticated role retains unnecessary table-wide maintenance privileges';
  end if;
  if has_function_privilege('anon', 'public.get_editorial_queue()', 'EXECUTE') then
    raise exception 'anon can execute editorial queue RPC';
  end if;
  if has_function_privilege('anon', 'public.get_author_story_working_copy(uuid)', 'EXECUTE') then
    raise exception 'anon can execute working-copy RPC';
  end if;
  if not has_function_privilege('authenticated', 'public.get_author_story_working_copy(uuid)', 'EXECUTE') then
    raise exception 'authenticated role cannot call working-copy RPC';
  end if;
end $$;

-- RPC definitions must keep role/ownership checks and never expose public body
-- through a working-copy function without authorization.
do $$
declare
  queue_def text;
  author_def text;
  source_def text;
begin
  select pg_get_functiondef('public.get_editorial_queue()'::regprocedure) into queue_def;
  select pg_get_functiondef('public.get_author_story_working_copy(uuid)'::regprocedure) into author_def;
  select pg_get_functiondef('public.get_editorial_source_story_list()'::regprocedure) into source_def;
  if position('current_role' in queue_def) = 0 then
    raise exception 'editorial queue RPC lacks role check';
  end if;
  if position('auth.uid()' in author_def) = 0 or position('current_role' in author_def) = 0 then
    raise exception 'working-copy RPC lacks author/staff ownership check';
  end if;
  if position('current_role' in source_def) = 0 then
    raise exception 'source list RPC lacks editor/admin role check';
  end if;
end $$;

rollback;
