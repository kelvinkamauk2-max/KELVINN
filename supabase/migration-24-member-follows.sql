-- Migration 24: member-to-member author following.
-- Run once in Supabase SQL Editor after migration 23.

create table if not exists public.member_follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  followed_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  constraint member_follows_no_self check (follower_id <> followed_id)
);

create index if not exists member_follows_followed_idx
  on public.member_follows (followed_id, created_at desc);

alter table public.member_follows enable row level security;

drop policy if exists "member follows: read own connections" on public.member_follows;
create policy "member follows: read own connections"
  on public.member_follows for select to authenticated
  using (follower_id = auth.uid() or followed_id = auth.uid());

drop policy if exists "member follows: follow members" on public.member_follows;
create policy "member follows: follow members"
  on public.member_follows for insert to authenticated
  with check (
    follower_id = auth.uid()
    and follower_id <> followed_id
    and public.has_reading_access()
    and exists (
      select 1 from public.profiles p
      where p.id = followed_id
        and p.role in ('reader', 'journalist', 'editor', 'admin')
    )
  );

drop policy if exists "member follows: unfollow own" on public.member_follows;
create policy "member follows: unfollow own"
  on public.member_follows for delete to authenticated
  using (follower_id = auth.uid());

revoke all on public.member_follows from anon, authenticated;
grant select, insert, delete on public.member_follows to authenticated;
