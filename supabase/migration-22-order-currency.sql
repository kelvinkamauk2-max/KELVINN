-- Migration 22: preserve the booking currency selected from the rate card.
alter table public.ad_orders
  add column if not exists currency text not null default 'USD'
  check (currency in ('USD','KES'));
