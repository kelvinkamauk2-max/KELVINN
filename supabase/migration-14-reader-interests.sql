-- Migration 14: reader interests for the personalized "For you" page.
-- Adds the interests column and lets each reader update only their own row.
-- Run once in Supabase -> SQL Editor, after migration 13.

alter table public.reader_memberships
  add column if not exists interests text[] not null default '{}';

drop policy if exists "memberships: update own interests" on public.reader_memberships;
create policy "memberships: update own interests"
  on public.reader_memberships for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and status = 'active'
    and interests <@ array['World', 'Business', 'Technology', 'Football', 'Health', 'Music', 'Arts']::text[]
  );

comment on column public.reader_memberships.interests is
  'Beats a reader chose for the personalized For you page.';
