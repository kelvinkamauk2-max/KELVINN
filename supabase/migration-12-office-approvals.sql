-- Migration 12: registration approvals in the command centre.
-- Every registration waits for the editor. Readers and writers get access only
-- after the editor approves them from the command centre. Run once in
-- Supabase -> SQL Editor, after migration 11.

alter table public.profiles
  add column if not exists account_status text not null default 'pending'
    check (account_status in ('pending', 'approved', 'declined')),
  add column if not exists decided_at timestamptz,
  add column if not exists decided_by uuid;

create index if not exists profiles_account_status_idx
  on public.profiles (account_status, created_at desc);

-- Accounts that existed before approvals were switched on keep working.
update public.profiles
   set account_status = 'approved',
       decided_at = coalesce(decided_at, now())
 where account_status = 'pending';

-- ---------------------------------------------------------------- decision RPC
create or replace function public.decide_account(p_target uuid, p_decision text, p_role text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target_role text;
  target_card text;
  final_role text;
begin
  if public.current_role() <> 'admin' then
    raise exception 'Only the editor can decide registrations';
  end if;
  if p_decision not in ('approve', 'decline') then
    raise exception 'Unknown decision: %', p_decision;
  end if;

  select role, coalesce(press_card_path, '')
    into target_role, target_card
    from public.profiles where id = p_target;
  if target_role is null then
    raise exception 'No such account';
  end if;

  if p_decision = 'decline' then
    update public.profiles
       set account_status = 'declined', decided_at = now(), decided_by = auth.uid()
     where id = p_target;
    return;
  end if;

  final_role := coalesce(
    nullif(p_role, ''),
    case when target_role = 'reader' then 'reader' else 'journalist' end
  );
  if final_role not in ('reader', 'journalist', 'editor') then
    raise exception 'Approve as reader, journalist or editor, not %', final_role;
  end if;
  if final_role = 'journalist' and target_card = '' then
    raise exception 'This applicant has not uploaded a press card yet';
  end if;

  update public.profiles
     set role = final_role,
         account_status = 'approved',
         decided_at = now(),
         decided_by = auth.uid()
   where id = p_target;

  -- An approved reader becomes a member in the same decision.
  if final_role = 'reader' and to_regclass('public.reader_memberships') is not null then
    insert into public.reader_memberships (user_id, email, status, source)
    select p.id, p.email, 'active', 'approved'
      from public.profiles p where p.id = p_target
    on conflict (user_id) do nothing;
  end if;
end $$;

revoke execute on function public.decide_account(uuid, text, text) from anon;
grant execute on function public.decide_account(uuid, text, text) to authenticated;

-- ------------------------------------------------- role changes also approve
-- Any role change by the editor (board People tab, members page) counts as a
-- decision, so the account is not left stuck in the waiting room.
create or replace function public.set_role(target uuid, new_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target_role text;
  target_card text;
begin
  if public.current_role() <> 'admin' then
    raise exception 'Only admins can change roles';
  end if;
  if new_role not in ('admin', 'editor', 'journalist', 'applicant', 'reader') then
    raise exception 'Unknown role: %', new_role;
  end if;
  select role, coalesce(press_card_path, '')
    into target_role, target_card
    from public.profiles where id = target;
  if target_role = 'applicant' and new_role = 'journalist' and target_card = '' then
    raise exception 'This applicant has not uploaded a press card or accreditation yet';
  end if;
  update public.profiles
     set role = new_role,
         account_status = 'approved',
         decided_at = coalesce(decided_at, now()),
         decided_by = coalesce(decided_by, auth.uid())
   where id = target;
end $$;

revoke execute on function public.set_role(uuid, text) from anon;
grant execute on function public.set_role(uuid, text) to authenticated;

-- ------------------------------------------------- reading access needs approval
create or replace function public.has_reading_access() returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (
        p.role = 'admin'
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

-- ---------------------------------------------------------------- first admin
-- Your own account must be admin. If it was created before this migration it
-- is already approved; a later admin account can be approved with:
--   update public.profiles set account_status = 'approved'
--   where lower(email) = lower('you@example.com');
