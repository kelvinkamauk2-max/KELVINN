-- Migration 30: secure member-to-member messaging foundation.
-- Run once in Supabase SQL Editor after migration 29.
-- Phase 1 provides private text conversations, read receipts, member blocking,
-- message reporting and realtime delivery. Media attachments are added later.

create table if not exists public.member_conversations (
  id uuid primary key default gen_random_uuid(),
  member_one_id uuid not null references public.profiles(id) on delete cascade,
  member_two_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz,
  constraint member_conversations_distinct_members check (member_one_id <> member_two_id),
  constraint member_conversations_canonical_pair check (member_one_id < member_two_id),
  constraint member_conversations_pair_unique unique (member_one_id, member_two_id)
);

create index if not exists member_conversations_member_one_idx
  on public.member_conversations (member_one_id, last_message_at desc nulls last);
create index if not exists member_conversations_member_two_idx
  on public.member_conversations (member_two_id, last_message_at desc nulls last);

create table if not exists public.member_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.member_conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists member_messages_conversation_created_idx
  on public.member_messages (conversation_id, created_at asc);
create index if not exists member_messages_unread_idx
  on public.member_messages (conversation_id, read_at)
  where read_at is null;

create table if not exists public.member_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint member_blocks_no_self check (blocker_id <> blocked_id)
);

create table if not exists public.member_message_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.member_messages(id) on delete cascade,
  reason text not null check (reason in ('harassment', 'spam', 'threat', 'inappropriate', 'other')),
  details text not null default '' check (char_length(details) <= 1000),
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);

create index if not exists member_message_reports_status_created_idx
  on public.member_message_reports (status, created_at desc);

alter table public.member_conversations enable row level security;
alter table public.member_messages enable row level security;
alter table public.member_blocks enable row level security;
alter table public.member_message_reports enable row level security;

-- Conversations can only be discovered by their two participants.
drop policy if exists "member conversations: read own" on public.member_conversations;
create policy "member conversations: read own"
  on public.member_conversations for select to authenticated
  using (public.has_reading_access() and (auth.uid() = member_one_id or auth.uid() = member_two_id));

-- Messages are visible only to participants in the associated conversation.
-- Re-check the recipient's current membership/approval state on every send.
create or replace function public.member_messaging_eligible(target_member uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $elig$
  select exists (
    select 1 from public.profiles p
    where p.id = target_member
      and (
        p.role = 'admin'
        or (p.role = 'reader' and p.account_status = 'approved'
            and exists (select 1 from public.reader_memberships rm
                        where rm.user_id = p.id and rm.status = 'active'))
        or (p.role in ('journalist', 'editor') and p.account_status = 'approved')
      )
  );
$elig$;
revoke all on function public.member_messaging_eligible(uuid) from public, anon;
grant execute on function public.member_messaging_eligible(uuid) to authenticated;

-- SECURITY DEFINER is used so the block check can see blocks created by
-- either participant, without exposing another member's block list.
create or replace function public.can_message_conversation(target_conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select public.has_reading_access()
    and exists (
      select 1 from public.member_conversations c
      where c.id = target_conversation
        and auth.uid() in (c.member_one_id, c.member_two_id)
        and public.member_messaging_eligible(c.member_one_id)
        and public.member_messaging_eligible(c.member_two_id)
        and not exists (
          select 1 from public.member_blocks b
          where (b.blocker_id = c.member_one_id and b.blocked_id = c.member_two_id)
             or (b.blocker_id = c.member_two_id and b.blocked_id = c.member_one_id)
        )
    );
$fn$;
revoke all on function public.can_message_conversation(uuid) from public, anon;
grant execute on function public.can_message_conversation(uuid) to authenticated;

drop policy if exists "member messages: read own conversations" on public.member_messages;
create policy "member messages: read own conversations"
  on public.member_messages for select to authenticated
  using (
    public.has_reading_access()
    and exists (
      select 1 from public.member_conversations c
      where c.id = conversation_id
        and auth.uid() in (c.member_one_id, c.member_two_id)
    )
  );

-- A member may send only as themselves, to a conversation they belong to,
-- while both members remain eligible and neither has blocked the other.
drop policy if exists "member messages: send to own conversations" on public.member_messages;
create policy "member messages: send to own conversations"
  on public.member_messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.has_reading_access()
    and exists (
      select 1
      from public.member_conversations c
      where c.id = conversation_id
        and auth.uid() in (c.member_one_id, c.member_two_id)
        and public.can_message_conversation(c.id)
    )
  );

-- Only the recipient of a message may mark it read. Column-level grants below
-- prevent changing its sender, body or conversation through this policy.
drop policy if exists "member messages: recipient marks read" on public.member_messages;
create policy "member messages: recipient marks read"
  on public.member_messages for update to authenticated
  using (
    public.has_reading_access()
    and sender_id <> auth.uid()
    and exists (
      select 1 from public.member_conversations c
      where c.id = conversation_id
        and auth.uid() in (c.member_one_id, c.member_two_id)
    )
  )
  with check (
    public.has_reading_access()
    and sender_id <> auth.uid()
    and read_at is not null
    and exists (
      select 1 from public.member_conversations c
      where c.id = conversation_id
        and auth.uid() in (c.member_one_id, c.member_two_id)
    )
  );

-- Members can see and manage only blocks they created.
drop policy if exists "member blocks: read own" on public.member_blocks;
create policy "member blocks: read own"
  on public.member_blocks for select to authenticated
  using (public.has_reading_access() and blocker_id = auth.uid());
drop policy if exists "member blocks: create own" on public.member_blocks;
create policy "member blocks: create own"
  on public.member_blocks for insert to authenticated
  with check (
    blocker_id = auth.uid()
    and blocked_id <> auth.uid()
    and public.has_reading_access()
    and exists (select 1 from public.profiles p where p.id = blocked_id)
  );
drop policy if exists "member blocks: remove own" on public.member_blocks;
create policy "member blocks: remove own"
  on public.member_blocks for delete to authenticated
  using (blocker_id = auth.uid());

-- Members may report a message only if it belongs to a conversation they can
-- access. Reports are private to the reporter and editorial administrators.
drop policy if exists "member message reports: submit own" on public.member_message_reports;
create policy "member message reports: submit own"
  on public.member_message_reports for insert to authenticated
  with check (
    reporter_id = auth.uid()
    and public.has_reading_access()
    and exists (
      select 1
      from public.member_messages m
      join public.member_conversations c on c.id = m.conversation_id
      where m.id = message_id
        and auth.uid() in (c.member_one_id, c.member_two_id)
    )
  );
drop policy if exists "member message reports: reporter or admin read" on public.member_message_reports;
create policy "member message reports: reporter or admin read"
  on public.member_message_reports for select to authenticated
  using ((public.has_reading_access() and reporter_id = auth.uid()) or public.current_role() = 'admin');
drop policy if exists "member message reports: admin review" on public.member_message_reports;
create policy "member message reports: admin review"
  on public.member_message_reports for update to authenticated
  using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');

revoke all on public.member_conversations from anon, authenticated;
revoke all on public.member_messages from anon, authenticated;
revoke all on public.member_blocks from anon, authenticated;
revoke all on public.member_message_reports from anon, authenticated;

grant select on public.member_conversations to authenticated;
grant select on public.member_messages to authenticated;
grant insert (conversation_id, sender_id, body) on public.member_messages to authenticated;
grant update (read_at) on public.member_messages to authenticated;
grant select, delete on public.member_blocks to authenticated;
grant insert (blocker_id, blocked_id) on public.member_blocks to authenticated;
grant select on public.member_message_reports to authenticated;
grant insert (reporter_id, message_id, reason, details) on public.member_message_reports to authenticated;
grant update (status) on public.member_message_reports to authenticated;

-- No direct conversation inserts are granted. The RPC validates the target,
-- canonicalizes the member pair and refuses conversations across a block.
create or replace function public.create_direct_conversation(target_user uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  caller uuid := auth.uid();
  first_member uuid;
  second_member uuid;
  conversation_id uuid;
  target_ok boolean;
begin
  if caller is null then
    raise exception 'Sign in to start a conversation';
  end if;
  if target_user is null or target_user = caller then
    raise exception 'Choose another member';
  end if;
  if not public.has_reading_access() then
    raise exception 'Your account does not have messaging access';
  end if;

  target_ok := public.member_messaging_eligible(target_user);

  if not target_ok then
    raise exception 'That member is not available for messaging';
  end if;

  if exists (
    select 1 from public.member_blocks b
    where (b.blocker_id = caller and b.blocked_id = target_user)
       or (b.blocker_id = target_user and b.blocked_id = caller)
  ) then
    raise exception 'Messaging is unavailable between these accounts';
  end if;

  first_member := least(caller, target_user);
  second_member := greatest(caller, target_user);

  insert into public.member_conversations (member_one_id, member_two_id)
  values (first_member, second_member)
  on conflict (member_one_id, member_two_id) do nothing;

  select id into conversation_id
  from public.member_conversations
  where member_one_id = first_member and member_two_id = second_member;

  return conversation_id;
end;
$$;

revoke all on function public.create_direct_conversation(uuid) from public, anon;
grant execute on function public.create_direct_conversation(uuid) to authenticated;

-- Update conversation ordering automatically whenever a message is sent.
create or replace function public.touch_member_conversation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.member_conversations
     set last_message_at = new.created_at,
         updated_at = now()
   where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists member_messages_touch_conversation on public.member_messages;
create trigger member_messages_touch_conversation
after insert on public.member_messages
for each row execute function public.touch_member_conversation();

revoke all on function public.touch_member_conversation() from public, anon, authenticated;

-- Realtime is safe to enable because row-level security is enforced on reads.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'member_messages'
     ) then
    alter publication supabase_realtime add table public.member_messages;
  end if;
end;
$$;
