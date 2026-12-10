-- IronTeal newsroom: cover images and public author profiles.
-- Run this once in Supabase -> SQL Editor -> New query -> Run.
-- Safe to run after the main schema.sql (it does not touch existing data).

-- 1) Stories can carry a cover image.
alter table public.stories
  add column if not exists cover_url text not null default '';

-- 2) A public storage bucket for those covers.
insert into storage.buckets (id, name, public)
values ('covers', 'covers', true)
on conflict (id) do nothing;

drop policy if exists "covers: public read" on storage.objects;
create policy "covers: public read"
  on storage.objects for select
  using (bucket_id = 'covers');

drop policy if exists "covers: staff upload" on storage.objects;
create policy "covers: staff upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'covers'
    and public.current_role() in ('journalist', 'editor', 'admin')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "covers: staff delete" on storage.objects;
create policy "covers: staff delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'covers'
    and public.current_role() in ('journalist', 'editor', 'admin')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 3) Public author profiles: name, bio and role only.
--    Emails stay private because the grant lists columns explicitly.
drop policy if exists "profiles: public read staff" on public.profiles;
create policy "profiles: public read staff"
  on public.profiles for select to anon
  using (role in ('journalist', 'editor', 'admin'));

grant select (id, full_name, about, role) on public.profiles to anon;
