-- Migration 48: isolated, account-connected public Living Globe discussions.
-- Additive only: this does not alter story_comments, private member_messages,
-- editorial publishing, newsletter delivery, existing member data or schedules.
-- Review and apply separately in Supabase SQL Editor before enabling the UI.

begin;

create table if not exists public.living_globe_discussions (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.living_globe_discussions(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null default 'IronTeal reader',
  region_key text not null default 'world'
    check (char_length(region_key) between 1 and 80),
  region_label text not null default 'Global'
    check (char_length(region_label) between 1 and 120),
  topic text not null default 'General'
    check (topic in ('General','World','Kenya','Business','Technology','Climate','Sport','Culture')),
  body text not null
    check (char_length(btrim(body)) between 1 and 1600),
  status text not null default 'visible'
    check (status in ('visible','hidden','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint living_globe_discussions_not_self check (parent_id is null or parent_id <> id)
);

create index if not exists living_globe_discussions_feed_idx
  on public.living_globe_discussions (created_at desc)
  where parent_id is null and status = 'visible';
create index if not exists living_globe_discussions_thread_idx
  on public.living_globe_discussions (parent_id, created_at asc)
  where status = 'visible';
create index if not exists living_globe_discussions_region_idx
  on public.living_globe_discussions (region_key, created_at desc)
  where status = 'visible';

create table if not exists public.living_globe_discussion_reactions (
  id uuid primary key default gen_random_uuid(),
  discussion_id uuid not null references public.living_globe_discussions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('👍','❤️','😂','😮','👏','💡')),
  created_at timestamptz not null default now(),
  constraint living_globe_discussion_reactions_unique unique (discussion_id,user_id,emoji)
);
create index if not exists living_globe_discussion_reactions_post_idx
  on public.living_globe_discussion_reactions (discussion_id,created_at);

create table if not exists public.living_globe_discussion_reports (
  id uuid primary key default gen_random_uuid(),
  discussion_id uuid not null references public.living_globe_discussions(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (reason in ('harassment','spam','misinformation','hate','other')),
  details text not null default '' check (char_length(details) <= 1000),
  status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  created_at timestamptz not null default now()
);
create index if not exists living_globe_discussion_reports_queue_idx
  on public.living_globe_discussion_reports (status,created_at desc);

-- Private, append-only record of moderation decisions.
create table if not exists public.living_globe_discussion_moderation_actions (
  id uuid primary key default gen_random_uuid(),
  discussion_id uuid references public.living_globe_discussions(id) on delete set null,
  report_id uuid references public.living_globe_discussion_reports(id) on delete set null,
  moderator_id uuid not null,
  action text not null check (action in ('review_report','resolve_report','dismiss_report','hide_post','restore_post','remove_post')),
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists living_globe_discussion_moderation_actions_created_idx
  on public.living_globe_discussion_moderation_actions (created_at desc);

alter table public.living_globe_discussion_moderation_actions enable row level security;
drop policy if exists "living globe moderation actions: moderators read" on public.living_globe_discussion_moderation_actions;
create policy "living globe moderation actions: moderators read"
  on public.living_globe_discussion_moderation_actions for select to authenticated
  using ((select public.current_role()) in ('editor','admin'));
revoke all on public.living_globe_discussion_moderation_actions from anon,authenticated;
grant select on public.living_globe_discussion_moderation_actions to authenticated;

-- Snapshot only a safe display name. No email, private profile fields or
-- private-message records are exposed through the public discussion feed.
create or replace function public.set_living_globe_discussion_author()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  display_name text;
  parent_status text;
  parent_parent uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to join the Living Globe discussion';
  end if;

  select coalesce(nullif(btrim(p.username),''),nullif(btrim(p.full_name),''),'IronTeal reader')
    into display_name
    from public.profiles p
   where p.id = auth.uid();

  if display_name is null then
    raise exception 'A valid IronTeal member profile is required';
  end if;

  new.author_id := auth.uid();
  new.author_name := left(display_name,80);

  if new.parent_id is not null then
    select d.status,d.parent_id into parent_status,parent_parent
      from public.living_globe_discussions d
     where d.id = new.parent_id;
    if parent_status is distinct from 'visible' or parent_parent is not null then
      raise exception 'Replies must belong to a visible top-level discussion';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists living_globe_discussions_set_author on public.living_globe_discussions;
create trigger living_globe_discussions_set_author
before insert on public.living_globe_discussions
for each row execute function public.set_living_globe_discussion_author();

create or replace function public.touch_living_globe_discussion()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists living_globe_discussions_touch on public.living_globe_discussions;
create trigger living_globe_discussions_touch
before update on public.living_globe_discussions
for each row execute function public.touch_living_globe_discussion();

alter table public.living_globe_discussions enable row level security;
alter table public.living_globe_discussion_reactions enable row level security;
alter table public.living_globe_discussion_reports enable row level security;

drop policy if exists "living globe discussions: public visible feed" on public.living_globe_discussions;
create policy "living globe discussions: public visible feed"
  on public.living_globe_discussions for select to anon,authenticated
  using (status = 'visible');

-- Editors and admins may inspect hidden or removed posts while handling reports.
drop policy if exists "living globe discussions: moderator inspection" on public.living_globe_discussions;
create policy "living globe discussions: moderator inspection"
  on public.living_globe_discussions for select to authenticated
  using ((select public.current_role()) in ('editor','admin'));

drop policy if exists "living globe discussions: eligible members post" on public.living_globe_discussions;
create policy "living globe discussions: eligible members post"
  on public.living_globe_discussions for insert to authenticated
  with check (author_id = (select auth.uid()) and (select public.has_reading_access()) and status = 'visible');

drop policy if exists "living globe discussions: author or moderator delete" on public.living_globe_discussions;
drop policy if exists "living globe discussions: author delete" on public.living_globe_discussions;
create policy "living globe discussions: author delete"
  on public.living_globe_discussions for delete to authenticated
  using (author_id = (select auth.uid()) and created_at > now() - interval '15 minutes');
-- Moderators remove posts with the audited status transition RPC, not DELETE.

drop policy if exists "living globe discussions: moderators review" on public.living_globe_discussions;
create policy "living globe discussions: moderators review"
  on public.living_globe_discussions for update to authenticated
  using ((select public.current_role()) in ('editor','admin'))
  with check ((select public.current_role()) in ('editor','admin'));

drop policy if exists "living globe reactions: public visible counts" on public.living_globe_discussion_reactions;
create policy "living globe reactions: public visible counts"
  on public.living_globe_discussion_reactions for select to anon,authenticated
  using (exists (
    select 1 from public.living_globe_discussions d
    where d.id = discussion_id and d.status = 'visible'
  ));

drop policy if exists "living globe reactions: eligible members react" on public.living_globe_discussion_reactions;
create policy "living globe reactions: eligible members react"
  on public.living_globe_discussion_reactions for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select public.has_reading_access())
    and exists (
      select 1 from public.living_globe_discussions d
      where d.id = discussion_id and d.status = 'visible'
    )
  );

drop policy if exists "living globe reactions: remove own" on public.living_globe_discussion_reactions;
create policy "living globe reactions: remove own"
  on public.living_globe_discussion_reactions for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "living globe reports: submit own" on public.living_globe_discussion_reports;
create policy "living globe reports: submit own"
  on public.living_globe_discussion_reports for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and (select public.has_reading_access())
    and exists (
      select 1 from public.living_globe_discussions d
      where d.id = discussion_id and d.status = 'visible'
    )
  );

drop policy if exists "living globe reports: reporter or moderator read" on public.living_globe_discussion_reports;
create policy "living globe reports: reporter or moderator read"
  on public.living_globe_discussion_reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (select public.current_role()) in ('editor','admin'));

drop policy if exists "living globe reports: moderators review" on public.living_globe_discussion_reports;
create policy "living globe reports: moderators review"
  on public.living_globe_discussion_reports for update to authenticated
  using ((select public.current_role()) in ('editor','admin'))
  with check ((select public.current_role()) in ('editor','admin'));

revoke all on public.living_globe_discussions from anon,authenticated;
revoke all on public.living_globe_discussion_reactions from anon,authenticated;
revoke all on public.living_globe_discussion_reports from anon,authenticated;

grant select on public.living_globe_discussions to anon,authenticated;
grant insert (parent_id,region_key,region_label,topic,body) on public.living_globe_discussions to authenticated;
grant delete on public.living_globe_discussions to authenticated;
grant update (status) on public.living_globe_discussions to authenticated;

grant select on public.living_globe_discussion_reactions to anon,authenticated;
grant insert (discussion_id,user_id,emoji) on public.living_globe_discussion_reactions to authenticated;
grant delete on public.living_globe_discussion_reactions to authenticated;

grant select on public.living_globe_discussion_reports to authenticated;
grant insert (discussion_id,reporter_id,reason,details) on public.living_globe_discussion_reports to authenticated;
grant update (status) on public.living_globe_discussion_reports to authenticated;

revoke all on function public.set_living_globe_discussion_author() from public,anon,authenticated;
revoke all on function public.touch_living_globe_discussion() from public,anon,authenticated;

-- Public posts and public reaction counts can be live-updated. Reports remain
-- private and are deliberately excluded from Realtime.
do $$
begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='living_globe_discussions') then
      alter publication supabase_realtime add table public.living_globe_discussions;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='living_globe_discussion_reactions') then
      alter publication supabase_realtime add table public.living_globe_discussion_reactions;
    end if;
  end if;
end;
$$;


-- A trigger writes an audit row for every status transition, including direct
-- moderator REST updates. The trigger function is not executable as an RPC.
create or replace function public.log_living_globe_moderation_action()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  action_name text;
  target_discussion uuid;
  target_report uuid;
  moderator uuid := auth.uid();
  note_text text := left(coalesce(current_setting('it.living_globe_moderation_note', true),''),1000);
begin
  if moderator is null or public.current_role() not in ('editor','admin') then
    raise exception 'Only editors and admins may change Living Globe moderation status';
  end if;

  if tg_table_name = 'living_globe_discussions' then
    target_discussion := new.id;
    if old.status = 'visible' and new.status = 'hidden' then action_name := 'hide_post';
    elsif old.status in ('hidden','removed') and new.status = 'visible' then action_name := 'restore_post';
    elsif old.status in ('visible','hidden') and new.status = 'removed' then action_name := 'remove_post';
    end if;
  elsif tg_table_name = 'living_globe_discussion_reports' then
    target_discussion := new.discussion_id;
    target_report := new.id;
    if old.status = 'open' and new.status = 'reviewing' then action_name := 'review_report';
    elsif old.status in ('open','reviewing') and new.status = 'resolved' then action_name := 'resolve_report';
    elsif old.status in ('open','reviewing') and new.status = 'dismissed' then action_name := 'dismiss_report';
    end if;
  end if;

  if action_name is not null then
    insert into public.living_globe_discussion_moderation_actions
      (discussion_id,report_id,moderator_id,action,note)
    values (target_discussion,target_report,moderator,action_name,note_text);
  end if;
  return new;
end;
$$;

drop trigger if exists living_globe_discussions_audit_status on public.living_globe_discussions;
create trigger living_globe_discussions_audit_status
after update of status on public.living_globe_discussions
for each row when (old.status is distinct from new.status)
execute function public.log_living_globe_moderation_action();

drop trigger if exists living_globe_discussion_reports_audit_status on public.living_globe_discussion_reports;
create trigger living_globe_discussion_reports_audit_status
after update of status on public.living_globe_discussion_reports
for each row when (old.status is distinct from new.status)
execute function public.log_living_globe_moderation_action();

revoke all on function public.log_living_globe_moderation_action() from public,anon,authenticated;

-- The RPC runs with caller privileges; moderator-only UPDATE grants and RLS
-- policies still apply. The trigger above guarantees the audit entry.
create or replace function public.moderate_living_globe_discussion(
  p_discussion_id uuid,
  p_report_id uuid,
  p_action text,
  p_note text default ''
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  target_discussion uuid;
  affected integer := 0;
begin
  if auth.uid() is null or public.current_role() not in ('editor','admin') then
    raise exception 'Only editors and admins may moderate Living Globe discussions';
  end if;
  if p_action is null or p_action not in ('review_report','resolve_report','dismiss_report','hide_post','restore_post','remove_post') then
    raise exception 'Unsupported moderation action';
  end if;

  target_discussion := p_discussion_id;
  if p_report_id is not null then
    select r.discussion_id into target_discussion
      from public.living_globe_discussion_reports r
     where r.id = p_report_id;
    if target_discussion is null or target_discussion <> p_discussion_id then
      raise exception 'Report does not belong to the selected discussion';
    end if;
  end if;
  if target_discussion is null then
    raise exception 'A discussion is required';
  end if;
  if p_action in ('review_report','resolve_report','dismiss_report') and p_report_id is null then
    raise exception 'A report is required for this action';
  end if;

  perform set_config('it.living_globe_moderation_note',left(coalesce(p_note,''),1000),true);

  if p_action = 'review_report' then
    update public.living_globe_discussion_reports set status='reviewing'
     where id=p_report_id and status='open';
  elsif p_action = 'resolve_report' then
    update public.living_globe_discussion_reports set status='resolved'
     where id=p_report_id and status in ('open','reviewing');
  elsif p_action = 'dismiss_report' then
    update public.living_globe_discussion_reports set status='dismissed'
     where id=p_report_id and status in ('open','reviewing');
  elsif p_action = 'hide_post' then
    update public.living_globe_discussions set status='hidden'
     where id=target_discussion and status='visible';
  elsif p_action = 'restore_post' then
    update public.living_globe_discussions set status='visible'
     where id=target_discussion and status in ('hidden','removed');
  elsif p_action = 'remove_post' then
    update public.living_globe_discussions set status='removed'
     where id=target_discussion and status in ('visible','hidden');
  end if;

  get diagnostics affected = row_count;
  if affected = 0 then
    raise exception 'No matching report or discussion was updated; refresh the queue and try again';
  end if;
end;
$$;
revoke all on function public.moderate_living_globe_discussion(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.moderate_living_globe_discussion(uuid,uuid,text,text) to authenticated;

commit;
