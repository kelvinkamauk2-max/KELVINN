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

drop policy if exists "living globe discussions: eligible members post" on public.living_globe_discussions;
create policy "living globe discussions: eligible members post"
  on public.living_globe_discussions for insert to authenticated
  with check (author_id = auth.uid() and public.has_reading_access() and status = 'visible');

drop policy if exists "living globe discussions: author or moderator delete" on public.living_globe_discussions;
create policy "living globe discussions: author or moderator delete"
  on public.living_globe_discussions for delete to authenticated
  using (
    (author_id = auth.uid() and created_at > now() - interval '15 minutes')
    or public.current_role() in ('editor','admin')
  );

drop policy if exists "living globe discussions: moderators review" on public.living_globe_discussions;
create policy "living globe discussions: moderators review"
  on public.living_globe_discussions for update to authenticated
  using (public.current_role() in ('editor','admin'))
  with check (public.current_role() in ('editor','admin'));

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
    user_id = auth.uid()
    and public.has_reading_access()
    and exists (
      select 1 from public.living_globe_discussions d
      where d.id = discussion_id and d.status = 'visible'
    )
  );

drop policy if exists "living globe reactions: remove own" on public.living_globe_discussion_reactions;
create policy "living globe reactions: remove own"
  on public.living_globe_discussion_reactions for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists "living globe reports: submit own" on public.living_globe_discussion_reports;
create policy "living globe reports: submit own"
  on public.living_globe_discussion_reports for insert to authenticated
  with check (
    reporter_id = auth.uid()
    and public.has_reading_access()
    and exists (
      select 1 from public.living_globe_discussions d
      where d.id = discussion_id and d.status = 'visible'
    )
  );

drop policy if exists "living globe reports: reporter or moderator read" on public.living_globe_discussion_reports;
create policy "living globe reports: reporter or moderator read"
  on public.living_globe_discussion_reports for select to authenticated
  using (reporter_id = auth.uid() or public.current_role() in ('editor','admin'));

drop policy if exists "living globe reports: moderators review" on public.living_globe_discussion_reports;
create policy "living globe reports: moderators review"
  on public.living_globe_discussion_reports for update to authenticated
  using (public.current_role() in ('editor','admin'))
  with check (public.current_role() in ('editor','admin'));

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

commit;
