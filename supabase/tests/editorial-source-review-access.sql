-- Migration 47 review-only access contract.
-- Run after the local Migration 45 schema fixture and Migration 47 on disposable Supabase.
begin;

do $$
begin
  -- Review preparation must not change legacy public story permissions.
  if not has_column_privilege('anon', 'public.stories', 'body', 'SELECT') then
    raise exception 'review-only migration unexpectedly revoked anon stories.body access';
  end if;
  if not has_column_privilege('authenticated', 'public.stories', 'body', 'SELECT') then
    raise exception 'review-only migration unexpectedly revoked authenticated stories.body access';
  end if;

  -- Only authenticated roles may execute the review RPCs.
  if has_function_privilege('anon', 'public.get_author_story_working_copy(uuid)', 'EXECUTE') then
    raise exception 'anon can execute the working-copy RPC';
  end if;
  if has_function_privilege('anon', 'public.get_editorial_source_story_list()', 'EXECUTE') then
    raise exception 'anon can execute the source-story-list RPC';
  end if;
  if not has_function_privilege('authenticated', 'public.get_author_story_working_copy(uuid)', 'EXECUTE') then
    raise exception 'authenticated role cannot execute the working-copy RPC';
  end if;
  if not has_function_privilege('authenticated', 'public.get_editorial_source_story_list()', 'EXECUTE') then
    raise exception 'authenticated role cannot execute the source-story-list RPC';
  end if;
end $$;

do $$
declare
  author_def text;
  source_def text;
begin
  select pg_get_functiondef('public.get_author_story_working_copy(uuid)'::regprocedure) into author_def;
  select pg_get_functiondef('public.get_editorial_source_story_list()'::regprocedure) into source_def;
  if position('auth.uid()' in author_def) = 0 or position('current_role' in author_def) = 0 then
    raise exception 'working-copy RPC lacks author/staff ownership checks';
  end if;
  if position('current_role' in source_def) = 0 then
    raise exception 'source story list RPC lacks editor/admin role check';
  end if;
end $$;

rollback;
