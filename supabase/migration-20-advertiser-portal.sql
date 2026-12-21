-- Migration 20: advertiser self-service order history.
-- Logged-in customers can see only their own orders. Public/guest orders
-- remain available to the admin only. No payment is marked as verified here:
-- an admin must confirm settlement before changing an order to paid/live.

alter table public.ad_orders
  add column if not exists user_id uuid references auth.users(id) on delete set null;

create index if not exists ad_orders_user_created_idx
  on public.ad_orders (user_id, created_at desc);

drop policy if exists "ad_orders: anyone can order" on public.ad_orders;
create policy "ad_orders: anyone can order"
  on public.ad_orders for insert to anon, authenticated
  with check (
    status = 'new'
    and (user_id is null or user_id = auth.uid())
  );

drop policy if exists "ad_orders: advertiser reads own" on public.ad_orders;
create policy "ad_orders: advertiser reads own"
  on public.ad_orders for select to authenticated
  using (user_id = auth.uid());

grant select on public.ad_orders to authenticated;
