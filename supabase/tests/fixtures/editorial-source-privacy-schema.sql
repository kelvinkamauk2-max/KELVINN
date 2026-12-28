-- TEST FIXTURE ONLY: mirrors the already-applied IronTeal Migration 45 schema.
-- Never apply this fixture to production; it exists only for disposable local CI.
-- Migration 45: editorial source privacy (additive preparation).
-- Apply ONLY to a dedicated preview database after the historical URL review.
-- Do not apply to production as part of this PR.
--
-- This migration deliberately does not rewrite stories.body, alter publication
-- status, or change the existing public reader. public_body is populated only
-- after an editor has classified historical URLs and approved reader-safe text.
-- Production cutover is a later, separately approved step.

create table if not exists public.story_editorial_sources (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  source_url text not null check (source_url ~* '^https?://'),
  source_title text not null default '',
  source_type text not null check (source_type in (
    'internal_reporting', 'background_research', 'public_citation',
    'image_credit', 'legal_reference'
  )),
  verification_note text not null default '',
  -- Human-approved attribution text only; never expose the source URL.
  public_credit_text text not null default '',
  credit_is_public boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint story_editorial_sources_public_credit_type_check
    check (not credit_is_public or (
      source_type = 'image_credit' and length(btrim(public_credit_text)) > 0
    ))
);

create index if not exists story_editorial_sources_story_idx
  on public.story_editorial_sources (story_id, created_at);

alter table public.story_editorial_sources enable row level security;
alter table public.story_editorial_sources force row level security;

drop policy if exists "story editorial sources: editor admin only"
  on public.story_editorial_sources;
create policy "story editorial sources: editor admin only"
  on public.story_editorial_sources for all to authenticated
  using (public.current_role() in ('editor', 'admin'))
  with check (public.current_role() in ('editor', 'admin'));

revoke all on public.story_editorial_sources from public, anon, authenticated;
grant select, insert, update, delete
  on public.story_editorial_sources to authenticated;

-- NULL means "not reviewed"; never fall back to stories.body in the safe RPC.
alter table public.stories
  add column if not exists public_body text,
  add column if not exists source_privacy_reviewed_at timestamptz,
  add column if not exists source_privacy_reviewed_by uuid
    references auth.users(id) on delete set null;

alter table public.stories
  drop constraint if exists stories_source_privacy_review_consistency;
alter table public.stories
  add constraint stories_source_privacy_review_consistency
  check (
    (source_privacy_reviewed_at is null and source_privacy_reviewed_by is null)
    or (source_privacy_reviewed_at is not null
      and source_privacy_reviewed_by is not null and public_body is not null)
  );

create or replace function public.get_public_story_content(p_story_id uuid)
returns table (
  id uuid, title text, dek text, body text, category text,
  author_id uuid, author_name text, published_at timestamptz,
  cover_url text, sponsored boolean, sponsor_name text
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select s.id, s.title, s.dek, s.public_body, s.category,
         s.author_id, s.author_name, s.published_at, s.cover_url,
         s.sponsored, s.sponsor_name
    from public.stories s
   where s.id = p_story_id
     and s.status = 'published'
     and s.source_privacy_reviewed_at is not null
     and s.source_privacy_reviewed_by is not null
     and s.public_body is not null;
$$;

revoke all on function public.get_public_story_content(uuid)
  from public, anon, authenticated;
grant execute on function public.get_public_story_content(uuid)
  to anon, authenticated;

create or replace function public.get_public_story_image_credits(p_story_id uuid)
returns table (credit_text text)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select distinct btrim(es.public_credit_text)
    from public.story_editorial_sources es
    join public.stories s on s.id = es.story_id
   where es.story_id = p_story_id
     and s.status = 'published'
     and es.source_type = 'image_credit'
     and es.credit_is_public = true
     and length(btrim(es.public_credit_text)) > 0;
$$;

revoke all on function public.get_public_story_image_credits(uuid)
  from public, anon, authenticated;
grant execute on function public.get_public_story_image_credits(uuid)
  to anon, authenticated;

comment on table public.story_editorial_sources is
  'Private editorial source register. URLs are editor/admin-only; approved image-credit text can be exposed without its source URL.';
comment on column public.stories.public_body is
  'Reader-safe body populated only after human review of embedded URLs. Never auto-copy stories.body here.';
comment on function public.get_public_story_content(uuid) is
  'Returns only a published story body explicitly reviewed for source privacy. No row is returned until review is complete; never falls back to the editorial body.';
