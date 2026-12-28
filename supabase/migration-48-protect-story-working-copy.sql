-- Migration 48: final protection cutover for working-copy columns and direct REST access.
-- Apply only after historical source review is complete and the safe static exporter is ready.
-- Test on a disposable Supabase database first. Production rollout requires explicit approval.
-- Published public metadata remains queryable. Article working text is served only
-- through role-checked editorial RPCs or the reviewed public-story RPC.

begin;

-- Remove the broad anon table grant (including accidental write privileges).
revoke all privileges on table public.stories from anon;
-- Ordinary authenticated members must not inherit working-copy or editorial columns.
revoke select on table public.stories from authenticated;
-- Authenticated newsroom users need normal row-scoped DML, not table-wide
-- maintenance privileges that bypass RLS.
revoke truncate, references, trigger on table public.stories from authenticated;

-- Remove any older column-level grants for sensitive fields as well.
revoke select (body, editor_note, fee_cents, fee_paid, fee_paid_at, fee_method,
  scheduled_at, public_body, source_privacy_reviewed_at, source_privacy_reviewed_by,
  created_at, updated_at)
  on table public.stories from anon, authenticated;

-- These fields are already used by the public newsroom, archive, search,
-- saved-story cards and the security-invoker published_briefs view.
grant select (id, title, dek, category, author_id, author_name, published_at,
  cover_url, sponsored, sponsor_name, status)
  on table public.stories to anon, authenticated;

create or replace function public.get_editorial_queue()
returns table (
  id uuid, title text, dek text, author_id uuid, author_name text,
  category text, status text, editor_note text, updated_at timestamptz,
  body text, cover_url text, fee_cents integer, fee_paid boolean,
  scheduled_at timestamptz
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select s.id, s.title, s.dek, s.author_id, s.author_name, s.category,
         s.status, s.editor_note, s.updated_at, s.body, s.cover_url,
         s.fee_cents, s.fee_paid, s.scheduled_at
    from public.stories s
   where s.status in ('submitted', 'approved')
     and public.current_role() in ('editor', 'admin')
   order by s.updated_at asc;
$$;

create or replace function public.get_editorial_published_stories()
returns table (
  id uuid, title text, author_name text, category text,
  published_at timestamptz, cover_url text, sponsored boolean,
  sponsor_name text, fee_cents integer, fee_paid boolean, fee_method text
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select s.id, s.title, s.author_name, s.category, s.published_at,
         s.cover_url, s.sponsored, s.sponsor_name, s.fee_cents,
         s.fee_paid, s.fee_method
    from public.stories s
   where s.status = 'published'
     and public.current_role() in ('editor', 'admin')
   order by s.published_at desc;
$$;

create or replace function public.get_editorial_fee_ledger()
returns table (
  id uuid, title text, author_id uuid, author_name text, status text,
  fee_cents integer, fee_paid boolean, fee_paid_at timestamptz,
  fee_method text, updated_at timestamptz
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select s.id, s.title, s.author_id, s.author_name, s.status,
         s.fee_cents, s.fee_paid, s.fee_paid_at, s.fee_method, s.updated_at
    from public.stories s
   where s.status in ('approved', 'published')
     and public.current_role() in ('editor', 'admin')
   order by s.updated_at desc;
$$;

create or replace function public.get_author_desk_stories()
returns table (
  id uuid, title text, dek text, category text, status text,
  editor_note text, updated_at timestamptz, published_at timestamptz,
  cover_url text, fee_cents integer, fee_paid boolean, scheduled_at timestamptz
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select s.id, s.title, s.dek, s.category, s.status, s.editor_note,
         s.updated_at, s.published_at, s.cover_url, s.fee_cents,
         s.fee_paid, s.scheduled_at
    from public.stories s
   where s.author_id = auth.uid()
   order by s.updated_at desc;
$$;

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

-- No function exposing working-copy content is executable by anon.
revoke all on function public.get_editorial_queue() from public, anon, authenticated;
revoke all on function public.get_editorial_published_stories() from public, anon, authenticated;
revoke all on function public.get_editorial_fee_ledger() from public, anon, authenticated;
revoke all on function public.get_author_desk_stories() from public, anon, authenticated;
revoke all on function public.get_author_story_working_copy(uuid) from public, anon, authenticated;
revoke all on function public.get_editorial_source_story_list() from public, anon, authenticated;

grant execute on function public.get_editorial_queue() to authenticated;
grant execute on function public.get_editorial_published_stories() to authenticated;
grant execute on function public.get_editorial_fee_ledger() to authenticated;
grant execute on function public.get_author_desk_stories() to authenticated;
grant execute on function public.get_author_story_working_copy(uuid) to authenticated;
grant execute on function public.get_editorial_source_story_list() to authenticated;

commit;
