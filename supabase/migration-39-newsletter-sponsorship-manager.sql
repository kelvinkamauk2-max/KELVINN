-- Migration 39: newsletter editions and paid sponsor-slot inventory.
create table if not exists public.newsletter_editions (
  id uuid primary key default gen_random_uuid(),
  edition_date date not null unique,
  title text not null check (length(trim(title)) between 3 and 160),
  subject text not null default '' check (length(subject) <= 180),
  preview_text text not null default '' check (length(preview_text) <= 240),
  status text not null default 'draft' check (status in ('draft','scheduled','sent','cancelled')),
  scheduled_at timestamptz,
  sent_at timestamptz,
  admin_note text not null default '' check (length(admin_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.newsletter_sponsorships (
  id uuid primary key default gen_random_uuid(),
  edition_id uuid not null references public.newsletter_editions(id) on delete restrict,
  order_id uuid not null references public.ad_orders(id) on delete restrict,
  slot_position smallint not null check (slot_position between 1 and 3),
  sponsor_name text not null check (length(trim(sponsor_name)) between 2 and 120),
  headline text not null default '' check (length(headline) <= 160),
  copy_text text not null default '' check (length(copy_text) <= 500),
  target_url text not null default '' check (target_url = '' or target_url ~* '^https?://'),
  status text not null default 'reserved' check (status in ('reserved','confirmed','creative_received','ready','published','cancelled')),
  admin_note text not null default '' check (length(admin_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists newsletter_sponsorship_active_slot_uidx
  on public.newsletter_sponsorships(edition_id, slot_position) where status <> 'cancelled';
create unique index if not exists newsletter_sponsorship_order_edition_uidx
  on public.newsletter_sponsorships(order_id, edition_id) where status <> 'cancelled';
create index if not exists newsletter_editions_date_status_idx
  on public.newsletter_editions(edition_date desc, status);
create index if not exists newsletter_sponsorships_edition_status_idx
  on public.newsletter_sponsorships(edition_id, status, slot_position);
create or replace function public.touch_newsletter_revenue_updated_at()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists newsletter_editions_touch_updated_at on public.newsletter_editions;
create trigger newsletter_editions_touch_updated_at before update on public.newsletter_editions
for each row execute function public.touch_newsletter_revenue_updated_at();
drop trigger if exists newsletter_sponsorships_touch_updated_at on public.newsletter_sponsorships;
create trigger newsletter_sponsorships_touch_updated_at before update on public.newsletter_sponsorships
for each row execute function public.touch_newsletter_revenue_updated_at();
create or replace function public.validate_newsletter_sponsorship_order()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare linked_order public.ad_orders%rowtype;
begin
  select * into linked_order from public.ad_orders where id = new.order_id;
  if not found then raise exception 'Advertiser booking not found'; end if;
  if linked_order.package not ilike '%newsletter%' then
    raise exception 'Only newsletter sponsorship bookings can be assigned to newsletter editions';
  end if;
  if linked_order.status not in ('paid','live','done') then
    raise exception 'Newsletter sponsorship must have a verified paid booking before a slot can be reserved';
  end if;
  return new;
end;
$$;
drop trigger if exists newsletter_sponsorship_paid_order_guard on public.newsletter_sponsorships;
create trigger newsletter_sponsorship_paid_order_guard before insert or update of order_id
on public.newsletter_sponsorships for each row execute function public.validate_newsletter_sponsorship_order();
alter table public.newsletter_editions enable row level security;
alter table public.newsletter_sponsorships enable row level security;
drop policy if exists "newsletter editions admin access" on public.newsletter_editions;
create policy "newsletter editions admin access" on public.newsletter_editions for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));
drop policy if exists "newsletter sponsorships admin access" on public.newsletter_sponsorships;
create policy "newsletter sponsorships admin access" on public.newsletter_sponsorships for all to authenticated
using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'))
with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));
grant select, insert, update, delete on public.newsletter_editions to authenticated;
grant select, insert, update, delete on public.newsletter_sponsorships to authenticated;
revoke all on public.newsletter_editions from anon;
revoke all on public.newsletter_sponsorships from anon;
