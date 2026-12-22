-- Migration 26: private member notifications.
-- Alerts members when someone follows them or comments on one of their stories.
-- Run once in Supabase SQL Editor after migration 25.

create table if not exists public.member_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  kind text not null check (kind in ('new_follower', 'story_comment')),
  story_id uuid references public.stories(id) on delete set null,
  comment_id uuid references public.story_comments(id) on delete set null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists member_notifications_recipient_created_idx
  on public.member_notifications (recipient_id, created_at desc);

alter table public.member_notifications enable row level security;

drop policy if exists "member notifications: read own" on public.member_notifications;
create policy "member notifications: read own"
  on public.member_notifications for select to authenticated
  using (recipient_id = auth.uid());

drop policy if exists "member notifications: mark own read" on public.member_notifications;
create policy "member notifications: mark own read"
  on public.member_notifications for update to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

revoke all on public.member_notifications from anon, authenticated;
grant select on public.member_notifications to authenticated;
grant update (read_at) on public.member_notifications to authenticated;

-- Only database triggers can create notifications. The trigger functions run
-- with their owner's privileges and never accept a caller-supplied recipient.
create or replace function public.notify_member_new_follower()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.follower_id <> new.followed_id then
    insert into public.member_notifications (recipient_id, actor_id, kind)
    values (new.followed_id, new.follower_id, 'new_follower');
  end if;
  return new;
end;
$$;

drop trigger if exists member_follows_notify on public.member_follows;
create trigger member_follows_notify
after insert on public.member_follows
for each row execute function public.notify_member_new_follower();

create or replace function public.notify_story_author_new_comment()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  story_author uuid;
begin
  select s.author_id into story_author
  from public.stories s
  where s.id = new.story_id
  limit 1;

  if story_author is not null and story_author <> new.author_id then
    insert into public.member_notifications
      (recipient_id, actor_id, kind, story_id, comment_id)
    values
      (story_author, new.author_id, 'story_comment', new.story_id, new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists story_comments_notify_author on public.story_comments;
create trigger story_comments_notify_author
after insert on public.story_comments
for each row execute function public.notify_story_author_new_comment();

revoke all on function public.notify_member_new_follower() from public;
revoke all on function public.notify_story_author_new_comment() from public;
