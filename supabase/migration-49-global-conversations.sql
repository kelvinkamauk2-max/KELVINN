-- Migration 49: authenticated, moderated public conversations for the Living Globe.
-- Additive only: preserves private member messaging and all newsroom workflows.
-- Apply to a disposable local Supabase stack first. Do not apply to production
-- until the migration PR and account/moderation checks are explicitly approved.

begin;

create table if not exists public.global_conversation_rooms (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name text not null,
  description text not null default '',
  room_type text not null check (room_type in ('global','region','topic')),
  region_key text,
  sort_order integer not null default 100,
  is_active boolean not null default true,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (room_type = 'global' and region_key is null)
    or (room_type = 'region' and region_key is not null)
    or (room_type = 'topic' and region_key is null)
  )
);

create table if not exists public.global_conversation_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.global_conversation_rooms(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  status text not null default 'visible'
    check (status in ('visible','hidden','removed')),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  moderated_at timestamptz,
  moderated_by uuid references auth.users(id) on delete set null,
  moderation_reason text not null default ''
);

create index if not exists global_conversation_messages_room_created_idx
  on public.global_conversation_messages (room_id, created_at desc);
create index if not exists global_conversation_messages_author_created_idx
  on public.global_conversation_messages (author_id, created_at desc);
create index if not exists global_conversation_messages_status_created_idx
  on public.global_conversation_messages (status, created_at desc);

create table if not exists public.global_conversation_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.global_conversation_messages(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('spam','harassment','hate_or_discrimination','threats','privacy','misleading_content','other')),
  details text not null default '' check (char_length(details) <= 1000),
  status text not null default 'open' check (status in ('open','reviewed','dismissed','actioned')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  unique (message_id, reporter_id)
);

create index if not exists global_conversation_reports_status_created_idx
  on public.global_conversation_reports (status, created_at desc);

create table if not exists public.global_conversation_moderation_events (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.global_conversation_messages(id) on delete cascade,
  moderator_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('hidden','restored','removed')),
  previous_status text not null,
  new_status text not null,
  reason text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists global_conversation_moderation_events_message_idx
  on public.global_conversation_moderation_events (message_id, created_at desc);

alter table public.global_conversation_rooms enable row level security;
alter table public.global_conversation_messages enable row level security;
alter table public.global_conversation_reports enable row level security;
alter table public.global_conversation_moderation_events enable row level security;

create or replace function public.global_conversation_can_moderate()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_reading_access()
     and coalesce(public.current_role() in ('admin','editor'), false);
$$;

revoke all on function public.global_conversation_can_moderate() from public, anon;
grant execute on function public.global_conversation_can_moderate() to authenticated;

create or replace function public.global_conversation_validate_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recent_count integer;
begin
  if auth.uid() is null or new.author_id <> auth.uid() then
    raise exception 'Messages must be sent by the signed-in account.';
  end if;
  if not public.has_reading_access() then
    raise exception 'Approved IronTeal member access is required.';
  end if;
  if new.status <> 'visible' then
    raise exception 'New messages must enter the visible state.';
  end if;
  if char_length(btrim(coalesce(new.body,''))) < 1
     or char_length(btrim(new.body)) > 2000 then
    raise exception 'Messages must contain 1 to 2000 characters.';
  end if;
  if not exists (
    select 1 from public.global_conversation_rooms r
    where r.id = new.room_id and r.is_active
  ) then
    raise exception 'This conversation room is not available.';
  end if;

  -- Serialize per-member inserts so concurrent requests cannot bypass the limit.
  perform pg_advisory_xact_lock(hashtext(new.author_id::text));
  select count(*)::integer into recent_count
  from public.global_conversation_messages m
  where m.author_id = new.author_id
    and m.created_at > now() - interval '1 minute';

  if recent_count >= 8 then
    raise exception 'Message rate limit reached. Please wait before posting again.';
  end if;

  if exists (
    select 1 from public.global_conversation_messages m
    where m.author_id = new.author_id
      and lower(btrim(m.body)) = lower(btrim(new.body))
      and m.created_at > now() - interval '30 seconds'
  ) then
    raise exception 'Duplicate message. Please wait before sending it again.';
  end if;

  new.body := btrim(new.body);
  return new;
end;
$$;

revoke all on function public.global_conversation_validate_message() from public, anon, authenticated;

drop trigger if exists global_conversation_messages_validate on public.global_conversation_messages;
create trigger global_conversation_messages_validate
before insert on public.global_conversation_messages
for each row execute function public.global_conversation_validate_message();

create or replace function public.global_conversation_guard_message_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.author_id <> old.author_id
     or new.room_id <> old.room_id
     or new.created_at <> old.created_at then
    raise exception 'Message ownership and room placement cannot be changed.';
  end if;

  if new.body is distinct from old.body then
    if old.author_id <> auth.uid()
       or old.status <> 'visible'
       or old.created_at < now() - interval '10 minutes' then
      raise exception 'Only the author can edit a visible message within 10 minutes.';
    end if;
    if new.status is distinct from old.status
       or new.moderation_reason is distinct from old.moderation_reason
       or new.moderated_by is distinct from old.moderated_by
       or new.moderated_at is distinct from old.moderated_at then
      raise exception 'Authors may edit message text only.';
    end if;
    if char_length(btrim(coalesce(new.body,''))) < 1
       or char_length(btrim(new.body)) > 2000 then
      raise exception 'Messages must contain 1 to 2000 characters.';
    end if;
    new.body := btrim(new.body);
    new.edited_at := now();
  end if;

  if new.status is distinct from old.status
     or new.moderation_reason is distinct from old.moderation_reason then
    if not public.global_conversation_can_moderate() then
      raise exception 'Only IronTeal moderators may change moderation state.';
    end if;
    if new.status not in ('visible','hidden','removed') then
      raise exception 'Unknown moderation state.';
    end if;
    new.moderated_by := auth.uid();
    new.moderated_at := now();
    new.moderation_reason := left(btrim(coalesce(new.moderation_reason,'')),1000);
  end if;

  return new;
end;
$$;

revoke all on function public.global_conversation_guard_message_update() from public, anon, authenticated;

drop trigger if exists global_conversation_messages_update_guard on public.global_conversation_messages;
create trigger global_conversation_messages_update_guard
before update on public.global_conversation_messages
for each row execute function public.global_conversation_guard_message_update();

create or replace function public.global_conversation_touch_room()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.global_conversation_rooms
     set last_message_at = new.created_at, updated_at = now()
   where id = new.room_id;
  return new;
end;
$$;

revoke all on function public.global_conversation_touch_room() from public, anon, authenticated;

drop trigger if exists global_conversation_messages_touch_room on public.global_conversation_messages;
create trigger global_conversation_messages_touch_room
after insert on public.global_conversation_messages
for each row execute function public.global_conversation_touch_room();

create or replace function public.global_conversation_log_moderation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  action_name text;
begin
  if old.status is distinct from new.status then
    action_name := case
      when new.status = 'hidden' then 'hidden'
      when new.status = 'removed' then 'removed'
      when old.status = 'hidden' and new.status = 'visible' then 'restored'
      else 'restored'
    end;
    insert into public.global_conversation_moderation_events
      (message_id, moderator_id, action, previous_status, new_status, reason)
    values
      (new.id, auth.uid(), action_name, old.status, new.status, new.moderation_reason);
  end if;
  return new;
end;
$$;

revoke all on function public.global_conversation_log_moderation() from public, anon, authenticated;

drop trigger if exists global_conversation_messages_moderation_audit on public.global_conversation_messages;
create trigger global_conversation_messages_moderation_audit
after update of status on public.global_conversation_messages
for each row execute function public.global_conversation_log_moderation();

create or replace function public.global_conversation_guard_report_review()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status is distinct from old.status then
    if not public.global_conversation_can_moderate() then
      raise exception 'Only IronTeal moderators may review reports.';
    end if;
    if new.status not in ('open','reviewed','dismissed','actioned') then
      raise exception 'Unknown report status.';
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  if new.message_id <> old.message_id or new.reporter_id <> old.reporter_id
     or new.reason <> old.reason or new.details <> old.details then
    raise exception 'Submitted report details are immutable.';
  end if;
  return new;
end;
$$;

revoke all on function public.global_conversation_guard_report_review() from public, anon, authenticated;

drop trigger if exists global_conversation_reports_review_guard on public.global_conversation_reports;
create trigger global_conversation_reports_review_guard
before update on public.global_conversation_reports
for each row execute function public.global_conversation_guard_report_review();

create or replace function public.global_moderate_conversation_message(
  p_message_id uuid,
  p_action text,
  p_reason text default ''
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_status text;
  next_status text;
begin
  if not public.global_conversation_can_moderate() then
    raise exception 'Only IronTeal moderators may moderate public conversations.';
  end if;
  if p_action is null or p_action not in ('hide','restore','remove') then
    raise exception 'Unknown moderation action.';
  end if;
  if p_action in ('hide','remove') and char_length(btrim(coalesce(p_reason,''))) < 3 then
    raise exception 'A short moderation reason is required for hide and remove actions.';
  end if;

  select status into current_status
  from public.global_conversation_messages
  where id = p_message_id
  for update;

  if not found then
    raise exception 'Message not found.';
  end if;

  if p_action = 'hide' and current_status <> 'visible' then
    raise exception 'Only visible messages can be hidden.';
  elsif p_action = 'restore' and current_status <> 'hidden' then
    raise exception 'Only hidden messages can be restored.';
  elsif p_action = 'remove' and current_status not in ('visible','hidden') then
    raise exception 'This message cannot be removed again.';
  end if;

  next_status := case p_action when 'hide' then 'hidden' when 'remove' then 'removed' else 'visible' end;
  update public.global_conversation_messages
     set status = next_status, moderation_reason = left(btrim(coalesce(p_reason,'')),1000)
   where id = p_message_id;
end;
$$;

create or replace function public.global_review_conversation_report(
  p_report_id uuid,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.global_conversation_can_moderate() then
    raise exception 'Only IronTeal moderators may review reports.';
  end if;
  if p_status is null or p_status not in ('reviewed','dismissed','actioned') then
    raise exception 'Unknown report review status.';
  end if;
  update public.global_conversation_reports
     set status = p_status
   where id = p_report_id and status = 'open';
  if not found then
    raise exception 'Open report not found.';
  end if;
end;
$$;

revoke all on function public.global_moderate_conversation_message(uuid,text,text) from public, anon;
revoke all on function public.global_review_conversation_report(uuid,text) from public, anon;
grant execute on function public.global_moderate_conversation_message(uuid,text,text) to authenticated;
grant execute on function public.global_review_conversation_report(uuid,text) to authenticated;

drop policy if exists "global rooms: approved members read" on public.global_conversation_rooms;
create policy "global rooms: approved members read"
  on public.global_conversation_rooms for select to authenticated
  using (is_active and public.has_reading_access());

drop policy if exists "global messages: approved members read visible" on public.global_conversation_messages;
create policy "global messages: approved members read visible"
  on public.global_conversation_messages for select to authenticated
  using (
    public.has_reading_access()
    and (
      public.global_conversation_can_moderate()
      or (
        status = 'visible'
        and not exists (
          select 1 from public.member_blocks b
          where b.blocker_id = auth.uid() and b.blocked_id = author_id
        )
      )
    )
  );

drop policy if exists "global messages: members send own" on public.global_conversation_messages;
create policy "global messages: members send own"
  on public.global_conversation_messages for insert to authenticated
  with check (
    author_id = auth.uid()
    and status = 'visible'
    and public.has_reading_access()
    and exists (
      select 1 from public.global_conversation_rooms r
      where r.id = room_id and r.is_active
    )
  );

drop policy if exists "global messages: authors edit own recent" on public.global_conversation_messages;
create policy "global messages: authors edit own recent"
  on public.global_conversation_messages for update to authenticated
  using (
    author_id = auth.uid()
    and status = 'visible'
    and created_at > now() - interval '10 minutes'
    and public.has_reading_access()
  )
  with check (
    author_id = auth.uid()
    and status = 'visible'
    and created_at > now() - interval '10 minutes'
    and public.has_reading_access()
  );

drop policy if exists "global reports: reporter or moderator read" on public.global_conversation_reports;
create policy "global reports: reporter or moderator read"
  on public.global_conversation_reports for select to authenticated
  using (
    public.has_reading_access()
    and (reporter_id = auth.uid() or public.global_conversation_can_moderate())
  );

drop policy if exists "global reports: members submit own" on public.global_conversation_reports;
create policy "global reports: members submit own"
  on public.global_conversation_reports for insert to authenticated
  with check (
    reporter_id = auth.uid()
    and public.has_reading_access()
    and exists (
      select 1 from public.global_conversation_messages m
      where m.id = message_id
        and m.status = 'visible'
        and m.author_id <> auth.uid()
    )
  );

drop policy if exists "global moderation events: moderators read" on public.global_conversation_moderation_events;
create policy "global moderation events: moderators read"
  on public.global_conversation_moderation_events for select to authenticated
  using (public.has_reading_access() and public.global_conversation_can_moderate());

revoke all on public.global_conversation_rooms from public, anon, authenticated;
revoke all on public.global_conversation_messages from public, anon, authenticated;
revoke all on public.global_conversation_reports from public, anon, authenticated;
revoke all on public.global_conversation_moderation_events from public, anon, authenticated;

grant select on public.global_conversation_rooms to authenticated;
grant select on public.global_conversation_messages to authenticated;
grant insert (room_id, author_id, body) on public.global_conversation_messages to authenticated;
grant update (body) on public.global_conversation_messages to authenticated;
grant select on public.global_conversation_reports to authenticated;
grant insert (message_id, reporter_id, reason, details) on public.global_conversation_reports to authenticated;
grant select on public.global_conversation_moderation_events to authenticated;

insert into public.global_conversation_rooms
  (slug,name,description,room_type,region_key,sort_order)
values
  ('world','World Square','A shared room for conversations that cross borders.','global',null,10),
  ('africa','Africa','Reporting, ideas and perspectives from across Africa.','region','africa',20),
  ('kenya','Kenya','Local conversations connected to reporting across Kenya.','region','kenya',30),
  ('europe','Europe','News, culture and perspectives from Europe.','region','europe',40),
  ('asia','Asia','News, culture and perspectives from across Asia.','region','asia',50),
  ('middle-east','Middle East','Regional reporting and perspectives from the Middle East.','region','middle-east',60),
  ('americas','Americas','Conversations from North, Central and South America.','region','americas',70),
  ('oceania','Oceania','News and perspectives from Australia and the Pacific.','region','oceania',80),
  ('technology','Technology','Technology, science and the digital world.','topic',null,90),
  ('business','Business','Markets, work, enterprise and the global economy.','topic',null,100),
  ('climate','Climate','Climate, environment and sustainability.','topic',null,110)
on conflict (slug) do update
set name = excluded.name,
    description = excluded.description,
    room_type = excluded.room_type,
    region_key = excluded.region_key,
    sort_order = excluded.sort_order,
    updated_at = now();

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'global_conversation_messages'
    ) then
      alter publication supabase_realtime add table public.global_conversation_messages;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'global_conversation_reports'
    ) then
      alter publication supabase_realtime add table public.global_conversation_reports;
    end if;
  end if;
end;
$$;

commit;
