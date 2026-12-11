-- Private members edition: reader accounts, free subscriptions, sign-in log,
-- and a locked-down stories table. Run once in Supabase -> SQL Editor.

-- ---------------------------------------------------------------- reader role
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.profiles drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('admin', 'editor', 'journalist', 'applicant', 'reader'));

-- New signups: account_type "reader" -> reader, anything else -> applicant.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, about, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'about', ''),
    case when new.raw_user_meta_data ->> 'account_type' = 'reader'
      then 'reader' else 'applicant' end
  );
  return new;
end $$;

create or replace function public.set_role(target uuid, new_role text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if public.current_role() <> 'admin' then
    raise exception 'Only admins can change roles';
  end if;
  if new_role not in ('admin', 'editor', 'journalist', 'applicant', 'reader') then
    raise exception 'Unknown role: %', new_role;
  end if;
  update public.profiles set role = new_role where id = target;
end $$;

revoke execute on function public.set_role(uuid, text) from anon;
grant execute on function public.set_role(uuid, text) to authenticated;

-- ---------------------------------------------------------------- memberships
create table if not exists public.reader_memberships (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  email text not null default coalesce(auth.jwt() ->> 'email', ''),
  status text not null default 'active'
    check (status in ('active', 'blocked')),
  source text not null default 'free',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.reader_memberships enable row level security;

drop policy if exists "memberships: read own" on public.reader_memberships;
create policy "memberships: read own"
  on public.reader_memberships for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "memberships: join free" on public.reader_memberships;
create policy "memberships: join free"
  on public.reader_memberships for insert to authenticated
  with check (user_id = auth.uid() and status = 'active');

drop policy if exists "memberships: admin read all" on public.reader_memberships;
create policy "memberships: admin read all"
  on public.reader_memberships for select to authenticated
  using (public.current_role() = 'admin');

drop policy if exists "memberships: admin update" on public.reader_memberships;
create policy "memberships: admin update"
  on public.reader_memberships for update to authenticated
  using (public.current_role() = 'admin');

drop policy if exists "memberships: admin delete" on public.reader_memberships;
create policy "memberships: admin delete"
  on public.reader_memberships for delete to authenticated
  using (public.current_role() = 'admin');

grant select, insert, update, delete on public.reader_memberships to authenticated;

-- ---------------------------------------------------------------- sign-in log
create table if not exists public.login_events (
  id bigserial primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  page text not null default '',
  user_agent text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists login_events_created_idx
  on public.login_events (created_at desc);

alter table public.login_events enable row level security;

drop policy if exists "login events: record own" on public.login_events;
create policy "login events: record own"
  on public.login_events for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "login events: admin read" on public.login_events;
create policy "login events: admin read"
  on public.login_events for select to authenticated
  using (public.current_role() = 'admin');

grant insert, select on public.login_events to authenticated;

-- ---------------------------------------------------------------- access check
create or replace function public.has_reading_access() returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role in ('admin', 'editor', 'journalist')
  ) or exists (
    select 1 from public.reader_memberships m
    where m.user_id = auth.uid() and m.status = 'active'
  );
$$;

grant execute on function public.has_reading_access() to authenticated;

-- ---------------------------------------------------------------- lock stories
drop policy if exists "stories: public read published" on public.stories;

drop policy if exists "stories: members read published" on public.stories;
create policy "stories: members read published"
  on public.stories for select to authenticated
  using (status = 'published' and public.has_reading_access());

revoke select on public.stories from anon;

-- Contributor pages: signed-in members also need the public bylines that
-- migration 2 only exposed to anonymous visitors.
drop policy if exists "profiles: public read staff" on public.profiles;
create policy "profiles: public read staff"
  on public.profiles for select to anon, authenticated
  using (role in ('journalist', 'editor', 'admin'));

grant select (id, full_name, about, role) on public.profiles to anon, authenticated;

-- ------------------------------------------------- public metadata (no bodies)
-- Views run with the owner's rights, so the daily scripts can still read
-- headline metadata with the public key without seeing full story text.
create or replace view public.published_briefs as
  select id, title, dek, category, author_id, author_name, published_at,
         cover_url, sponsored, sponsor_name
  from public.stories
  where status = 'published';

create or replace view public.public_contributors as
  select id, full_name, role, beat, about
  from public.profiles
  where role in ('journalist', 'editor', 'admin');

grant select on public.published_briefs to anon, authenticated;
grant select on public.public_contributors to anon, authenticated;

-- ---------------------------------------------------------------- first admin
-- After you sign up, run this once with your email:
--   update public.profiles set role = 'admin'
--   where lower(email) = lower('kelvinkamauk2@gmail.com');
