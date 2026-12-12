-- Migration 15: advertising orders from the public Advertise page.
-- Visitors submit an order (business, package, contact, brief); the admin
-- confirms it, marks it paid, then live. Only the admin can read or change
-- orders, so buyer details never leak to other accounts.
-- Run once in Supabase -> SQL Editor.

create table if not exists public.ad_orders (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  business text not null,
  contact_name text not null default '',
  email text not null,
  package text not null,
  amount_cents integer not null default 0 check (amount_cents >= 0),
  start_date date,
  message text not null default '',
  link_url text not null default '',
  status text not null default 'new'
    check (status in ('new', 'quoted', 'paid', 'live', 'done', 'cancelled')),
  paid_at timestamptz,
  admin_note text not null default ''
);

create index if not exists ad_orders_created_idx on public.ad_orders (created_at desc);
create index if not exists ad_orders_status_idx on public.ad_orders (status);

alter table public.ad_orders enable row level security;

drop policy if exists "ad_orders: anyone can order" on public.ad_orders;
create policy "ad_orders: anyone can order"
  on public.ad_orders for insert to anon, authenticated
  with check (status = 'new');

drop policy if exists "ad_orders: admin reads" on public.ad_orders;
create policy "ad_orders: admin reads"
  on public.ad_orders for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  ));

drop policy if exists "ad_orders: admin updates" on public.ad_orders;
create policy "ad_orders: admin updates"
  on public.ad_orders for update to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  ))
  with check (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  ));

grant insert on public.ad_orders to anon, authenticated;
grant select, update on public.ad_orders to authenticated;
