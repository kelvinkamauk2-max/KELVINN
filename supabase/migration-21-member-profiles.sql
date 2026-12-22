-- Migration 21: member profiles and avatar storage.
-- Run once in Supabase -> SQL Editor after migration 20.
alter table public.profiles
  add column if not exists username text not null default '',
  add column if not exists avatar_url text not null default '',
  add column if not exists location text not null default '',
  add column if not exists website text not null default '',
  add column if not exists social_links text not null default '';

create unique index if not exists profiles_username_unique
  on public.profiles (lower(username)) where username <> '';

-- Keep public contributor directory limited to editorial contributors.
drop policy if exists "profiles: public read staff" on public.profiles;
create policy "profiles: public read staff"
  on public.profiles for select to anon, authenticated
  using (role in ('reader', 'journalist', 'editor', 'admin'));

-- Each member can edit only profile fields, never role, approval or account metadata.
revoke update on public.profiles from authenticated;
grant update (full_name, about, username, avatar_url, location, website, social_links)
  on public.profiles to authenticated;
grant select (id, full_name, about, role, username, avatar_url, location, website, social_links)
  on public.profiles to anon, authenticated;

-- Profile avatars are public to display but only the owner can manage their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-avatars', 'profile-avatars', true, 5242880,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "profile avatars: public read" on storage.objects;
create policy "profile avatars: public read" on storage.objects
  for select using (bucket_id = 'profile-avatars');

drop policy if exists "profile avatars: owner upload" on storage.objects;
create policy "profile avatars: owner upload" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "profile avatars: owner update" on storage.objects;
create policy "profile avatars: owner update" on storage.objects
  for update to authenticated using (
    bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text
  ) with check (
    bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "profile avatars: owner delete" on storage.objects;
create policy "profile avatars: owner delete" on storage.objects
  for delete to authenticated using (
    bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = auth.uid()::text
  );

-- New readers get a predictable handle immediately; existing members can set
-- or change theirs from profile.html.
update public.profiles
set username = lower(regexp_replace(split_part(email, '@', 1), '[^a-zA-Z0-9_]', '', 'g')) || '_' || substr(id::text, 1, 6)
where username = '' and role = 'reader';
