-- Migration 13: readers sign in immediately; approval stays for writers.
-- Reader accounts are approved the moment they are created and get reading
-- access with no waiting. Only writer applications (journalists, editors and
-- anyone applying to file stories or do business) wait for the editor.
-- Run once in Supabase -> SQL Editor, after migration 12.

-- ------------------------------------------------- new signups
-- account_type "reader" -> reader, approved and joined as a member at once.
-- account_type "applicant" -> applicant, pending the editor's decision.
-- Google sign-ups carry no account_type (the signup form never offers Google),
-- so they are readers too.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  meta_type text := new.raw_user_meta_data ->> 'account_type';
  signup_role text;
begin
  signup_role := case
    when meta_type = 'reader' then 'reader'
    when meta_type = 'applicant' then 'applicant'
    when coalesce(new.raw_app_meta_data ->> 'provider', '') = 'google' then 'reader'
    else 'applicant'
  end;

  insert into public.profiles (id, email, full_name, about, role, account_status)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'about', ''),
    signup_role,
    case when signup_role = 'reader' then 'approved' else 'pending' end
  );

  if signup_role = 'reader' and to_regclass('public.reader_memberships') is not null then
    insert into public.reader_memberships (user_id, email, status, source)
    values (new.id, coalesce(new.email, ''), 'active', 'free')
    on conflict (user_id) do nothing;
  end if;
  return new;
end $$;

-- ------------------------------------------------- existing readers
-- Anyone who registered as a reader while approvals were switched on is let
-- through now.
update public.profiles
   set account_status = 'approved',
       decided_at = coalesce(decided_at, now())
 where role = 'reader'
   and account_status = 'pending';

do $$
begin
  if to_regclass('public.reader_memberships') is not null then
    insert into public.reader_memberships (user_id, email, status, source)
    select p.id, coalesce(p.email, ''), 'active', 'free'
      from public.profiles p
     where p.role = 'reader'
    on conflict (user_id) do nothing;
  end if;
end $$;

-- ------------------------------------------------- reading access
-- Two ways in: an approved editorial account, or the reader role itself.
-- Writer applicants still wait until the editor approves them.
create or replace function public.has_reading_access() returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (
        p.role = 'admin'
        or p.role = 'reader'
        or (p.account_status = 'approved' and p.role in ('editor', 'journalist'))
      )
  ) or exists (
    select 1 from public.reader_memberships m
    join public.profiles p on p.id = m.user_id
    where m.user_id = auth.uid()
      and m.status = 'active'
      and p.account_status = 'approved'
  );
$$;

grant execute on function public.has_reading_access() to authenticated;
