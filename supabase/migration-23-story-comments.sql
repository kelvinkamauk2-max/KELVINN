-- Migration 23: member comments with safe public author identity.
-- Run once in Supabase SQL Editor after migration 22.

create table if not exists public.story_comments (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists story_comments_story_created_idx
  on public.story_comments (story_id, created_at asc);

alter table public.story_comments enable row level security;

drop policy if exists "story comments: read published" on public.story_comments;
create policy "story comments: read published"
  on public.story_comments for select to anon, authenticated
  using (
    exists (
      select 1 from public.published_briefs b
      where b.id = story_comments.story_id
    )
  );

drop policy if exists "story comments: members comment" on public.story_comments;
create policy "story comments: members comment"
  on public.story_comments for insert to authenticated
  with check (
    author_id = auth.uid()
    and public.has_reading_access()
    and exists (
      select 1 from public.published_briefs b
      where b.id = story_comments.story_id
    )
  );

drop policy if exists "story comments: author or admin delete" on public.story_comments;
create policy "story comments: author or admin delete"
  on public.story_comments for delete to authenticated
  using (author_id = auth.uid() or public.current_role() = 'admin');

revoke all on public.story_comments from anon, authenticated;
grant select on public.story_comments to anon, authenticated;
grant insert, delete on public.story_comments to authenticated;
