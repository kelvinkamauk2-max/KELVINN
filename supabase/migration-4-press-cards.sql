-- Migration 4: press card / accreditation verification for applicants.
-- Run once in Supabase -> SQL Editor -> New query -> Run, after migration 3.

-- ---------------------------------------------------------------- profile field
alter table public.profiles add column if not exists press_card_path text not null default '';

grant update (full_name, about, beat, portfolio_url, press_card_path)
  on public.profiles to authenticated;

-- ---------------------------------------------------------------- storage bucket
-- Private bucket: only the uploader and the editorial board can open the files.
insert into storage.buckets (id, name, public)
values ('press-cards', 'press-cards', false)
on conflict (id) do nothing;

drop policy if exists "press cards: own upload" on storage.objects;
create policy "press cards: own upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'press-cards'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "press cards: own read" on storage.objects;
create policy "press cards: own read"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'press-cards'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "press cards: staff read" on storage.objects;
create policy "press cards: staff read"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'press-cards'
    and public.current_role() in ('editor', 'admin')
  );

drop policy if exists "press cards: staff delete" on storage.objects;
create policy "press cards: staff delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'press-cards'
    and public.current_role() in ('editor', 'admin')
  );

-- ---------------------------------------------------------------- approval rule
-- An applicant cannot be promoted to journalist until a press card is on file.
create or replace function public.set_role(target uuid, new_role text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  target_role text;
  target_card text;
begin
  if public.current_role() <> 'admin' then
    raise exception 'Only admins can change roles';
  end if;
  if new_role not in ('admin', 'editor', 'journalist', 'applicant') then
    raise exception 'Unknown role: %', new_role;
  end if;
  select role, coalesce(press_card_path, '')
    into target_role, target_card
    from public.profiles where id = target;
  if target_role = 'applicant' and new_role = 'journalist' and target_card = '' then
    raise exception 'This applicant has not uploaded a press card or accreditation yet';
  end if;
  update public.profiles set role = new_role where id = target;
end $$;
