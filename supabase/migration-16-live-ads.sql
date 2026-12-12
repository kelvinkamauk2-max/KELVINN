-- Migration 16: live advertising orders are readable by the public pages.
-- Only the fields needed to render a sponsor card are exposed, and only while
-- the order's status is 'live'; drafts, buyer contacts and pricing stay admin-only.

drop policy if exists "ad_orders: live ads are public" on public.ad_orders;
create policy "ad_orders: live ads are public"
  on public.ad_orders for select to anon, authenticated
  using (status = 'live');

grant select (business, package, message, link_url) on public.ad_orders to anon, authenticated;
