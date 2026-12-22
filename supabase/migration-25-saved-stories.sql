-- Migration 25: member saved articles / cross-device reading list.
-- Run once in Supabase SQL Editor after migration 24.

create table if not exists public.saved_stories (
  user_id uuid not null references public.profiles(id) on delete cascade,
  story_id uuid not null references public.stories(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, story_id)
);

create index if not exists saved_stories_user_created_idx
  on public.saved_stories (user_id, created_at desc);

alter table public.saved_stories enable row level security;

drop policy if exists "saved stories: read own" on public.saved_stories;
create policy "saved stories: read own"
  on public.saved_stories for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "saved stories: save published" on public.saved_stories;
create policy "saved stories: save published"
  on public.saved_stories for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.has_reading_access()
    and exists (
      select 1 from public.published_briefs b
      where b.id = saved_stories.story_id
    )
  );

drop policy if exists "saved stories: remove own" on public.saved_stories;
create policy "saved stories: remove own"
  on public.saved_stories for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.saved_stories from anon, authenticated;
grant select, insert, delete on public.saved_stories to authenticated;
