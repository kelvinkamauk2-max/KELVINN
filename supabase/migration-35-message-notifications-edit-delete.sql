-- Migration 35: private message notifications, unread conversation count,
-- and sender-controlled edit / soft-delete support.
-- Run once in Supabase SQL Editor after migration 34.

alter table public.member_messages
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz;

drop policy if exists "member messages: sender edits own" on public.member_messages;
create policy "member messages: sender edits own"
  on public.member_messages for update to authenticated
  using (
    sender_id = auth.uid()
    and deleted_at is null
    and public.can_message_conversation(conversation_id)
  )
  with check (
    sender_id = auth.uid()
    and public.can_message_conversation(conversation_id)
  );

grant update (body, edited_at, deleted_at) on public.member_messages to authenticated;

alter table public.member_notifications
  add column if not exists conversation_id uuid
    references public.member_conversations(id) on delete cascade;

alter table public.member_notifications
  drop constraint if exists member_notifications_kind_check;
alter table public.member_notifications
  add constraint member_notifications_kind_check
  check (kind in ('new_follower', 'story_comment', 'new_message'));

create index if not exists member_notifications_conversation_idx
  on public.member_notifications (conversation_id, created_at desc)
  where conversation_id is not null;

create or replace function public.notify_member_new_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recipient uuid;
  muted boolean := false;
begin
  select case when c.member_one_id = new.sender_id then c.member_two_id else c.member_one_id end
    into recipient
  from public.member_conversations c
  where c.id = new.conversation_id;

  if recipient is null or recipient = new.sender_id then
    return new;
  end if;

  select coalesce(p.is_muted, false) into muted
  from (select 1) seed
  left join public.member_conversation_preferences p
    on p.conversation_id = new.conversation_id and p.user_id = recipient;

  if not muted then
    insert into public.member_notifications
      (recipient_id, actor_id, kind, conversation_id)
    values
      (recipient, new.sender_id, 'new_message', new.conversation_id);
  end if;
  return new;
end;
$$;

drop trigger if exists member_messages_notify_recipient on public.member_messages;
create trigger member_messages_notify_recipient
after insert on public.member_messages
for each row execute function public.notify_member_new_message();

revoke all on function public.notify_member_new_message() from public, anon, authenticated;

create or replace function public.member_unread_conversation_count()
returns integer
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select count(distinct m.conversation_id)::integer
  from public.member_messages m
  where auth.uid() is not null
    and m.sender_id <> auth.uid()
    and m.read_at is null;
$$;

revoke all on function public.member_unread_conversation_count() from public, anon;
grant execute on function public.member_unread_conversation_count() to authenticated;
