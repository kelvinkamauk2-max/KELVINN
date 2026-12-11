-- Migration 9: publishing fees paid by accredited contributors.
-- Run once in Supabase -> SQL Editor -> New query -> Run, after migration 8.
--
-- New model: the writer pays IronTeal a flat fee per story to publish it.
-- stories.fee_cents is now the fee owed TO IronTeal (2500 = USD 25), not money
-- owed to the writer. The old payout ledger is retired; fee_payments records
-- money received.

-- ---------------------------------------------------------------- fee state
comment on column public.stories.fee_cents is
  'Publishing fee for this story in US cents, payable by the writer to IronTeal (2500 = USD 25).';

alter table public.stories
  add column if not exists fee_paid boolean not null default false,
  add column if not exists fee_paid_at timestamptz,
  add column if not exists fee_method text not null default '';

-- Stories published before this model were settled under the old contributor
-- payout arrangement; do not present them as debts now.
update public.stories
  set fee_paid = true,
      fee_paid_at = coalesce(published_at, now()),
      fee_method = 'Legacy'
  where status = 'published' and fee_paid = false;

-- ---------------------------------------------------------------- ledger
create table if not exists public.fee_payments (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  method text not null default 'Other',
  note text not null default '',
  paid_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create index if not exists fee_payments_story_idx on public.fee_payments (story_id, paid_at desc);
create index if not exists fee_payments_author_idx on public.fee_payments (author_id, paid_at desc);

alter table public.fee_payments enable row level security;

create policy "fee_payments: authors read own"
  on public.fee_payments for select
  using (author_id = auth.uid());

create policy "fee_payments: staff read all"
  on public.fee_payments for select
  using (public.current_role() in ('editor', 'admin'));

create policy "fee_payments: staff insert"
  on public.fee_payments for insert
  with check (public.current_role() in ('editor', 'admin'));

create policy "fee_payments: admin delete"
  on public.fee_payments for delete
  using (public.current_role() = 'admin');

grant select, insert, delete on public.fee_payments to authenticated;

comment on table public.payouts is
  'Retired contributor payout ledger (pre-migration-9). Kept for history; the board now records fees received in public.fee_payments.';

-- Record a fee and mark the story paid in one transaction. Staff only.
create or replace function public.record_fee_payment(target_story uuid, pay_method text, pay_note text default '')
returns void
language plpgsql security definer set search_path = public
as $$
declare
  s public.stories;
  m text := coalesce(nullif(trim(pay_method), ''), 'Other');
begin
  if public.current_role() not in ('editor', 'admin') then
    raise exception 'Only editors and admins can record publishing fees';
  end if;
  select * into s from public.stories where id = target_story;
  if not found then
    raise exception 'Story not found';
  end if;
  if s.fee_cents <= 0 then
    raise exception 'This story has no publishing fee set';
  end if;
  insert into public.fee_payments (story_id, author_id, amount_cents, method, note)
    values (s.id, s.author_id, s.fee_cents, m, coalesce(pay_note, ''));
  update public.stories
    set fee_paid = true, fee_paid_at = now(), fee_method = m
    where id = s.id;
end $$;

revoke execute on function public.record_fee_payment(uuid, text, text) from anon;
grant execute on function public.record_fee_payment(uuid, text, text) to authenticated;

-- Writers must not be able to zero the fee or mark their own story paid.
create or replace function public.stories_before_write() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    select coalesce(nullif(full_name, ''), split_part(email, '@', 1))
      into new.author_name
      from public.profiles where id = new.author_id;
    if public.current_role() not in ('editor', 'admin') then
      -- Keep the flat fee in step with the published rate.
      new.fee_cents := 2500;
    end if;
  else
    if public.current_role() not in ('editor', 'admin') then
      new.fee_cents := old.fee_cents;
      new.fee_paid := old.fee_paid;
      new.fee_paid_at := old.fee_paid_at;
      new.fee_method := old.fee_method;
    end if;
  end if;
  new.updated_at := now();
  if new.status = 'published' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end $$;
