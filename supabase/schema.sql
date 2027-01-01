-- KELVINN newsroom: accounts, roles and stories.
-- Run this once in Supabase → SQL Editor → New query → Run.
-- See EDITORIAL-SETUP.md for the full walkthrough.

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text default '',
  role text not null default 'applicant'
    check (role in ('admin', 'editor', 'journalist', 'applicant')),
  about text default '',
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Who is asking? Security definer avoids recursive RLS lookups.
create or replace function public.current_role() returns text
language sql stable security definer set search_path = public
as $$ select role from public.profiles where id = auth.uid() $$;

create policy "profiles: read own"
  on public.profiles for select
  using (auth.uid() = id);

create policy "profiles: staff read all"
  on public.profiles for select
  using (public.current_role() in ('editor', 'admin'));

create policy "profiles: own update"
  on public.profiles for update
  using (auth.uid() = id);

create policy "profiles: admin update"
  on public.profiles for update
  using (public.current_role() = 'admin');

-- People may edit their name/about but not their own role.
revoke update on public.profiles from authenticated;
grant update (full_name, about) on public.profiles to authenticated;
grant select on public.profiles to authenticated;

-- New signup -> profile row.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, about)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'about', '')
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Admin-only role changes (used by the editorial board page).
create or replace function public.set_role(target uuid, new_role text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if public.current_role() <> 'admin' then
    raise exception 'Only admins can change roles';
  end if;
  if new_role not in ('admin', 'editor', 'journalist', 'applicant') then
    raise exception 'Unknown role: %', new_role;
  end if;
  update public.profiles set role = new_role where id = target;
end $$;

revoke execute on function public.set_role(uuid, text) from anon;
grant execute on function public.set_role(uuid, text) to authenticated;

-- ---------------------------------------------------------------- stories
create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  author_name text not null default '',
  title text not null,
  dek text default '',
  body text not null,
  story_format text not null default 'standard'
    check (story_format in ('standard', 'profile', 'interview', 'biography', 'obituary', 'personal_milestone', 'q_and_a')),
  subject_name text not null default '',
  subject_role text not null default '',
  profile_focus text not null default '',
  category text not null default 'World'
    check (category in ('World', 'Business', 'Technology', 'Football', 'Health', 'Music', 'Arts', 'People & Personalities')),
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'returned', 'approved', 'published')),
  editor_note text default '',
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists stories_status_idx
  on public.stories (status, updated_at desc);

alter table public.stories enable row level security;

create policy "stories: public read published"
  on public.stories for select
  using (status = 'published');

create policy "stories: authors read own"
  on public.stories for select
  using (author_id = auth.uid());

create policy "stories: staff read all"
  on public.stories for select
  using (public.current_role() in ('editor', 'admin'));

create policy "stories: writers insert"
  on public.stories for insert
  with check (
    author_id = auth.uid()
    and status in ('draft', 'submitted')
    and public.current_role() in ('journalist', 'editor', 'admin')
  );

create policy "stories: authors update own"
  on public.stories for update
  using (author_id = auth.uid() and status in ('draft', 'returned'))
  with check (author_id = auth.uid() and status in ('draft', 'submitted'));

create policy "stories: authors delete drafts"
  on public.stories for delete
  using (author_id = auth.uid() and status in ('draft', 'returned'));

create policy "stories: staff update"
  on public.stories for update
  using (public.current_role() in ('editor', 'admin'));

create policy "stories: admin delete"
  on public.stories for delete
  using (public.current_role() = 'admin');

grant select on public.stories to anon;
grant select, insert, update, delete on public.stories to authenticated;

-- Keep metadata in order: byline from profile, timestamps, publish time.
create or replace function public.stories_before_write() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    select coalesce(nullif(full_name, ''), split_part(email, '@', 1))
      into new.author_name
      from public.profiles where id = new.author_id;
  end if;
  new.updated_at := now();
  if new.status = 'published' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end $$;

drop trigger if exists stories_before_write on public.stories;
create trigger stories_before_write
  before insert or update on public.stories
  for each row execute function public.stories_before_write();

-- ---------------------------------------------------------------- first admin
-- After your own signup (join.html), run with your email:
--   update public.profiles set role = 'admin' where email = 'you@example.com';
