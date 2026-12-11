-- Corrections and updates: a public, dated log attached to a published story.
-- Editors record what was wrong and what is correct now; every note shows
-- under the story (live page and archived copy) with its date. Original text
-- is never silently rewritten.
-- Run this once in Supabase → SQL Editor after migration-7.

create table if not exists public.story_updates (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories (id) on delete cascade,
  kind text not null default 'correction'
    check (kind in ('correction', 'clarification', 'update')),
  note text not null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint story_updates_note_len check (char_length(note) between 1 and 1000)
);

create index if not exists story_updates_story_idx
  on public.story_updates (story_id, created_at);

alter table public.story_updates enable row level security;

create policy "story updates: public read published"
  on public.story_updates for select
  using (exists (
    select 1 from public.stories s
    where s.id = story_id and s.status = 'published'
  ));

create policy "story updates: staff read all"
  on public.story_updates for select
  using (public.current_role() in ('editor', 'admin'));

create policy "story updates: staff insert"
  on public.story_updates for insert
  with check (public.current_role() in ('editor', 'admin'));

create policy "story updates: admin delete"
  on public.story_updates for delete
  using (public.current_role() = 'admin');

grant select on public.story_updates to anon;
grant select, insert, delete on public.story_updates to authenticated;
