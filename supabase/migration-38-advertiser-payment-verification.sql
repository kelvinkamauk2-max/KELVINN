-- Migration 38: secure advertiser payment submissions and admin verification.
-- Public customers may submit a pending payment reference for an existing order.
-- Only an IronTeal admin can read or review submissions. A verified payment
-- atomically marks its linked campaign as paid through the trigger below.

create table if not exists public.ad_payment_submissions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.ad_orders(id) on delete restrict,
  method text not null check (method in ('mpesa', 'paypal', 'bank')),
  transaction_reference text not null check (length(trim(transaction_reference)) between 5 and 80),
  amount_cents integer not null check (amount_cents > 0),
  payer_phone text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'verified', 'rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  admin_note text not null default ''
);

create unique index if not exists ad_payment_submissions_reference_uidx
  on public.ad_payment_submissions (lower(trim(transaction_reference)));
create index if not exists ad_payment_submissions_order_idx
  on public.ad_payment_submissions (order_id, submitted_at desc);
create index if not exists ad_payment_submissions_status_idx
  on public.ad_payment_submissions (status, submitted_at desc);

alter table public.ad_payment_submissions enable row level security;

drop policy if exists "ad payments: public pending submissions" on public.ad_payment_submissions;
create policy "ad payments: public pending submissions"
  on public.ad_payment_submissions for insert to anon, authenticated
  with check (
    status = 'pending'
    and reviewed_at is null
    and reviewed_by is null
    and admin_note = ''
  );

drop policy if exists "ad payments: admin reads" on public.ad_payment_submissions;
create policy "ad payments: admin reads"
  on public.ad_payment_submissions for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  ));

drop policy if exists "ad payments: admin reviews" on public.ad_payment_submissions;
create policy "ad payments: admin reviews"
  on public.ad_payment_submissions for update to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  ))
  with check (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  ));

grant insert on public.ad_payment_submissions to anon, authenticated;
grant select, update on public.ad_payment_submissions to authenticated;

-- Keep payment review and campaign payment state in the same database transaction.
create or replace function public.sync_ad_order_payment_verified()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status = 'verified' and old.status is distinct from 'verified' then
    update public.ad_orders
       set status = 'paid',
           paid_at = coalesce(paid_at, now())
     where id = new.order_id;
  end if;
  return new;
end;
$$;

drop trigger if exists ad_payment_verified_sync_order on public.ad_payment_submissions;
create trigger ad_payment_verified_sync_order
after update of status on public.ad_payment_submissions
for each row
execute function public.sync_ad_order_payment_verified();
