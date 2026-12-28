-- Read-only regression checks for migration 45.
-- Run against a disposable Supabase preview database:
-- psql "$PREVIEW_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/editorial-source-privacy.sql
begin;
do $$
declare
  rls_enabled boolean;
  rls_forced boolean;
  anon_select boolean;
  auth_select boolean;
  policy_count integer;
  rpc_definition text;
  credit_definition text;
begin
  select c.relrowsecurity, c.relforcerowsecurity
    into rls_enabled, rls_forced
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'story_editorial_sources';
  if rls_enabled is distinct from true or rls_forced is distinct from true then
    raise exception 'FAIL: source table must enable and force RLS';
  end if;

  select has_table_privilege('anon', 'public.story_editorial_sources', 'SELECT')
    into anon_select;
  select has_table_privilege('authenticated', 'public.story_editorial_sources', 'SELECT')
    into auth_select;
  if anon_select then raise exception 'FAIL: anon can SELECT editorial source URLs'; end if;
  if not auth_select then raise exception 'FAIL: authenticated editor policy cannot be evaluated'; end if;

  select count(*) into policy_count from pg_policies
   where schemaname = 'public'
     and tablename = 'story_editorial_sources'
     and policyname = 'story editorial sources: editor admin only'
     and roles @> ARRAY['authenticated']::name[]
     and cmd = 'ALL'
     -- pg_policies renders expressions with version-dependent parentheses,
     -- casts and whitespace. Check the required policy predicates independently.
     and qual ~* 'current_role'
     and qual ~* 'editor'
     and qual ~* 'admin'
     and with_check ~* 'current_role'
     and with_check ~* 'editor'
     and with_check ~* 'admin';
  if policy_count <> 1 then raise exception 'FAIL: editor/admin RLS policy missing'; end if;

  select pg_get_functiondef('public.get_public_story_content(uuid)'::regprocedure)
    into rpc_definition;
  if position('s.public_body' in rpc_definition) = 0
     or position('s.body' in rpc_definition) > 0
     or position('editor_note' in rpc_definition) > 0 then
    raise exception 'FAIL: public reader RPC exposes a working/private field';
  end if;
  if has_function_privilege('anon', 'public.get_public_story_content(uuid)', 'EXECUTE') is not true then
    raise exception 'FAIL: public reader RPC grant missing';
  end if;

  select pg_get_functiondef('public.get_public_story_image_credits(uuid)'::regprocedure)
    into credit_definition;
  if position('source_url' in credit_definition) > 0
     or position('public_credit_text' in credit_definition) = 0 then
    raise exception 'FAIL: public credit RPC must return attribution text only';
  end if;
  if has_function_privilege('anon', 'public.get_public_story_image_credits(uuid)', 'EXECUTE') is not true then
    raise exception 'FAIL: public credit RPC grant missing';
  end if;
  raise notice 'PASS: editorial source privacy schema and privilege checks';
end
$$;
rollback;
