-- Migration 48: isolated, account-connected public global discussions.
-- Additive only: does not alter private member messaging, publishing, subscribers,
-- authentication flows, story records, or the daily news schedule.
begin;

create table if not exists public.global_discussion_rooms (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,48}$'),
  title text not null check (char_length(btrim(title)) between 2 and 60),
  description text not null default '' check (char_length(description) <= 240),
  sort_order integer not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.global_discussion_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.global_discussion_rooms(id) on delete restrict,
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_display_name text not null default 'IronTeal member',
  author_username text not null default '',
  author_avatar_url text not null default '',
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  moderation_status text not null default 'visible'
    check (moderation_status in ('visible', 'hidden', 'removed')),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz
);

create index if not exists global_discussion_messages_room_created_idx
  on public.global_discussion_messages (room_id, created_at desc)
  where moderation_status = 'visible';
create index if not exists global_discussion_messages_author_created_idx
  on public.global_discussion_messages (author_id, created_at desc);
create index if not exists global_discussion_messages_moderation_idx
  on public.global_discussion_messages (moderation_status, created_at desc)
  where moderation_status <> 'visible';

create table if not exists public.global_discussion_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint global_discussion_blocks_no_self check (blocker_id <> blocked_id)
);
create index if not exists global_discussion_blocks_blocked_idx
  on public.global_discussion_blocks (blocked_id, blocker_id);

create table if not exists public.global_discussion_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.global_discussion_messages(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (reason in ('spam', 'harassment', 'hate', 'misinformation', 'threat', 'other')),
  details text not null default '' check (char_length(details) <= 1000),
  status text not null default 'open'
    check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (message_id, reporter_id)
);
create index if not exists global_discussion_reports_status_created_idx
  on public.global_discussion_reports (status, created_at desc);

create table if not exists public.global_discussion_moderation_actions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.global_discussion_messages(id) on delete cascade,
  moderator_id uuid not null references public.profiles(id) on delete restrict,
  action text not null check (action in ('hide', 'restore', 'remove')),
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists global_discussion_moderation_message_idx
  on public.global_discussion_moderation_actions (message_id, created_at desc);

alter table public.global_discussion_rooms enable row level security;
alter table public.global_discussion_messages enable row level security;
alter table public.global_discussion_blocks enable row level security;
alter table public.global_discussion_reports enable row level security;
alter table public.global_discussion_moderation_actions enable row level security;

-- RLS helper: read only the caller's own block relationship. Anonymous visitors
-- never learn block data; the helper returns false when auth.uid() is null.
create or replace function public.global_discussion_is_blocked(target_author uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select auth.uid() is not null and exists (
    select 1 from public.global_discussion_blocks b
    where b.blocker_id = auth.uid() and b.blocked_id = target_author
  );
$fn$;
revoke all on function public.global_discussion_is_blocked(uuid) from public;
grant execute on function public.global_discussion_is_blocked(uuid) to anon, authenticated;

drop policy if exists "global discussion rooms: read active" on public.global_discussion_rooms;
create policy "global discussion rooms: read active"
  on public.global_discussion_rooms for select to anon, authenticated
  using (is_active);

drop policy if exists "global discussion messages: read visible or admin" on public.global_discussion_messages;
create policy "global discussion messages: read visible or admin"
  on public.global_discussion_messages for select to anon, authenticated
  using (
    (moderation_status = 'visible'
      and exists (select 1 from public.global_discussion_rooms r
                  where r.id = room_id and r.is_active)
      and not public.global_discussion_is_blocked(author_id))
    or (auth.uid() is not null and public.current_role() = 'admin')
  );

drop policy if exists "global discussion messages: approved member post" on public.global_discussion_messages;
create policy "global discussion messages: approved member post"
  on public.global_discussion_messages for insert to authenticated
  with check (
    author_id = auth.uid()
    and public.has_reading_access()
    and moderation_status = 'visible'
    and deleted_at is null
    and exists (select 1 from public.global_discussion_rooms r
                where r.id = room_id and r.is_active)
  );

drop policy if exists "global discussion messages: author edit own" on public.global_discussion_messages;
create policy "global discussion messages: author edit own"
  on public.global_discussion_messages for update to authenticated
  using (
    author_id = auth.uid()
    and moderation_status = 'visible'
    and deleted_at is null
    and created_at > now() - interval '15 minutes'
  )
  with check (
    author_id = auth.uid()
    and moderation_status = 'visible'
    and char_length(btrim(body)) between 1 and 2000
  );

drop policy if exists "global discussion messages: admin moderation" on public.global_discussion_messages;
create policy "global discussion messages: admin moderation"
  on public.global_discussion_messages for update to authenticated
  using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');

drop policy if exists "global discussion blocks: read own" on public.global_discussion_blocks;
create policy "global discussion blocks: read own"
  on public.global_discussion_blocks for select to authenticated
  using (blocker_id = auth.uid());
drop policy if exists "global discussion blocks: create own" on public.global_discussion_blocks;
create policy "global discussion blocks: create own"
  on public.global_discussion_blocks for insert to authenticated
  with check (
    blocker_id = auth.uid()
    and blocked_id <> auth.uid()
    and public.has_reading_access()
  ); -- the foreign key verifies that the target profile exists
drop policy if exists "global discussion blocks: remove own" on public.global_discussion_blocks;
create policy "global discussion blocks: remove own"
  on public.global_discussion_blocks for delete to authenticated
  using (blocker_id = auth.uid());

drop policy if exists "global discussion reports: submit own" on public.global_discussion_reports;
create policy "global discussion reports: submit own"
  on public.global_discussion_reports for insert to authenticated
  with check (
    reporter_id = auth.uid()
    and public.has_reading_access()
    and exists (select 1 from public.global_discussion_messages m
                where m.id = message_id and m.moderation_status = 'visible')
  );
drop policy if exists "global discussion reports: reporter or admin read" on public.global_discussion_reports;
create policy "global discussion reports: reporter or admin read"
  on public.global_discussion_reports for select to authenticated
  using (reporter_id = auth.uid() or public.current_role() = 'admin');
drop policy if exists "global discussion reports: admin review" on public.global_discussion_reports;
create policy "global discussion reports: admin review"
  on public.global_discussion_reports for update to authenticated
  using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');

drop policy if exists "global discussion moderation: admin read" on public.global_discussion_moderation_actions;
create policy "global discussion moderation: admin read"
  on public.global_discussion_moderation_actions for select to authenticated
  using (public.current_role() = 'admin');

-- Snapshot only explicitly public profile fields; enforce membership, blocks and
-- a modest server-side posting rate limit before accepting a new public message.
create or replace function public.global_discussion_prepare_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  member_profile public.profiles%rowtype;
  recent_count integer;
begin
  if auth.uid() is null or new.author_id <> auth.uid() or not public.has_reading_access() then
    raise exception 'An approved IronTeal account is required to post.';
  end if;

  select * into member_profile from public.profiles where id = new.author_id;
  if not found then
    raise exception 'Member profile not found.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.author_id::text, 481206));

  select count(*) into recent_count
    from public.global_discussion_messages m
   where m.author_id = new.author_id
     and m.created_at > now() - interval '1 minute'
     and m.moderation_status <> 'removed';
  if recent_count >= 5 then
    raise exception 'Please wait a moment before posting again.';
  end if;

  new.author_display_name := coalesce(nullif(btrim(member_profile.full_name), ''),
                                      nullif(btrim(member_profile.username), ''),
                                      'IronTeal member');
  new.author_username := coalesce(member_profile.username, '');
  new.author_avatar_url := case
    when member_profile.avatar_url ~ '^https://' then member_profile.avatar_url
    else ''
  end;
  new.moderation_status := 'visible';
  new.deleted_at := null;
  return new;
end;
$fn$;
revoke all on function public.global_discussion_prepare_message() from public, anon, authenticated;

create or replace function public.global_discussion_touch_edited_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if new.body is distinct from old.body then
    new.edited_at := now();
  end if;
  return new;
end;
$fn$;
revoke all on function public.global_discussion_touch_edited_at() from public, anon, authenticated;

drop trigger if exists global_discussion_prepare_message on public.global_discussion_messages;
create trigger global_discussion_prepare_message
  before insert on public.global_discussion_messages
  for each row execute function public.global_discussion_prepare_message();

drop trigger if exists global_discussion_touch_edited_at on public.global_discussion_messages;
create trigger global_discussion_touch_edited_at
  before update of body on public.global_discussion_messages
  for each row execute function public.global_discussion_touch_edited_at();

create or replace function public.moderate_global_discussion_message(
  target_message uuid, next_status text, moderation_note text default ''
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  mapped_action text;
begin
  if auth.uid() is null or public.current_role() <> 'admin' then
    raise exception 'Administrator access is required.';
  end if;
  if next_status not in ('visible', 'hidden', 'removed') then
    raise exception 'Unsupported moderation status.';
  end if;
  mapped_action := case next_status when 'visible' then 'restore'
                    when 'hidden' then 'hide' else 'remove' end;
  update public.global_discussion_messages
     set moderation_status = next_status
   where id = target_message;
  if not found then return false; end if;
  insert into public.global_discussion_moderation_actions
    (message_id, moderator_id, action, note)
  values (target_message, auth.uid(), mapped_action, left(coalesce(moderation_note, ''), 1000));
  return true;
end;
$fn$;
revoke all on function public.moderate_global_discussion_message(uuid, text, text) from public, anon;
grant execute on function public.moderate_global_discussion_message(uuid, text, text) to authenticated;

create or replace function public.review_global_discussion_report(
  target_report uuid, next_status text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  if auth.uid() is null or public.current_role() <> 'admin' then
    raise exception 'Administrator access is required.';
  end if;
  if next_status not in ('reviewing', 'resolved', 'dismissed') then
    raise exception 'Unsupported report status.';
  end if;
  update public.global_discussion_reports
     set status = next_status, reviewed_by = auth.uid(), reviewed_at = now()
   where id = target_report;
  return found;
end;
$fn$;
revoke all on function public.review_global_discussion_report(uuid, text) from public, anon;
grant execute on function public.review_global_discussion_report(uuid, text) to authenticated;

revoke all on public.global_discussion_rooms from anon, authenticated;
revoke all on public.global_discussion_messages from anon, authenticated;
revoke all on public.global_discussion_blocks from anon, authenticated;
revoke all on public.global_discussion_reports from anon, authenticated;
revoke all on public.global_discussion_moderation_actions from anon, authenticated;

grant select on public.global_discussion_rooms to anon, authenticated;
grant select on public.global_discussion_messages to anon, authenticated;
grant insert (room_id, author_id, body) on public.global_discussion_messages to authenticated;
grant update (body, deleted_at) on public.global_discussion_messages to authenticated;
grant update (moderation_status) on public.global_discussion_messages to authenticated;
grant select, delete on public.global_discussion_blocks to authenticated;
grant insert (blocker_id, blocked_id) on public.global_discussion_blocks to authenticated;
grant select on public.global_discussion_reports to authenticated;
grant insert (message_id, reporter_id, reason, details) on public.global_discussion_reports to authenticated;
grant update (status, reviewed_by, reviewed_at) on public.global_discussion_reports to authenticated;
grant select on public.global_discussion_moderation_actions to authenticated;

insert into public.global_discussion_rooms (slug, title, description, sort_order)
values
  ('world-desk', 'World Desk', 'Global affairs, diplomacy and the stories shaping our world.', 10),
  ('kenya', 'Kenya', 'News, ideas and everyday life from across Kenya.', 20),
  ('africa', 'Africa', 'Reporting, culture, policy and innovation across the continent.', 30),
  ('technology', 'Technology', 'Digital life, science, business and emerging technology.', 40),
  ('culture-sport', 'Culture & Sport', 'Arts, identity, entertainment and sport around the world.', 50)
on conflict (slug) do nothing;

-- Realtime is additive: only the new public-discussion stream is added.
do $publication$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'global_discussion_messages'
  ) then
    alter publication supabase_realtime add table public.global_discussion_messages;
  end if;
end;
$publication$;

commit;
