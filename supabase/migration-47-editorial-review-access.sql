-- Migration 47: add editor/admin review RPCs without changing public permissions.
-- This migration enables the historical source-review workspace only.
-- It does NOT revoke anon/authenticated access to public.stories, change public
-- reader routes, alter publication state, or regenerate static article pages.
-- The final permission cutover is a separate Migration 48 after all stories
-- have been human-reviewed and the static exporter is ready.

begin;

create or replace function public.get_author_story_working_copy(p_story_id uuid)
returns table (id uuid, title text, dek text, category text, body text, cover_url text)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select s.id, s.title, s.dek, s.category, s.body, s.cover_url
    from public.stories s
   where s.id = p_story_id
     and (
       s.author_id = auth.uid()
       or public.current_role() in ('editor', 'admin')
     );
$$;

create or replace function public.get_editorial_source_story_list()
returns table (
  id uuid, title text, status text, author_name text, updated_at timestamptz,
  public_body text, source_privacy_reviewed_at timestamptz,
  source_privacy_reviewed_by uuid
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select s.id, s.title, s.status, s.author_name, s.updated_at,
         s.public_body, s.source_privacy_reviewed_at, s.source_privacy_reviewed_by
    from public.stories s
   where s.status in ('submitted', 'approved', 'published', 'returned')
     and public.current_role() in ('editor', 'admin')
   order by s.updated_at desc
   limit 500;
$$;

-- No anonymous or PUBLIC execution. Authenticated calls are still constrained
-- by the role/ownership predicates inside each SECURITY DEFINER function.
revoke all on function public.get_author_story_working_copy(uuid)
  from public, anon, authenticated;
revoke all on function public.get_editorial_source_story_list()
  from public, anon, authenticated;

grant execute on function public.get_author_story_working_copy(uuid) to authenticated;
grant execute on function public.get_editorial_source_story_list() to authenticated;

commit;
