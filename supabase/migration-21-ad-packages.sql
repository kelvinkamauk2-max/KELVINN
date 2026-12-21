-- Migration 21: admin-managed advertising products and rate card.
-- Prices are stored as minor currency units (USD cents); only admins can edit.
create table if not exists public.ad_packages (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  description text not null default '',
  amount_cents integer not null default 0 check (amount_cents >= 0),
  currency text not null default 'USD' check (currency in ('USD','KES')),
  billing_label text not null default 'per booking',
  active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ad_packages_active_sort_idx
  on public.ad_packages (active, sort_order, title);
alter table public.ad_packages enable row level security;
drop policy if exists "ad_packages: public read active" on public.ad_packages;
create policy "ad_packages: public read active"
  on public.ad_packages for select to anon, authenticated
  using (active = true or public.current_role() = 'admin');
drop policy if exists "ad_packages: admin insert" on public.ad_packages;
create policy "ad_packages: admin insert" on public.ad_packages for insert to authenticated
  with check (public.current_role() = 'admin');
drop policy if exists "ad_packages: admin update" on public.ad_packages;
create policy "ad_packages: admin update" on public.ad_packages for update to authenticated
  using (public.current_role() = 'admin') with check (public.current_role() = 'admin');
drop policy if exists "ad_packages: admin delete" on public.ad_packages;
create policy "ad_packages: admin delete" on public.ad_packages for delete to authenticated
  using (public.current_role() = 'admin');
grant select on public.ad_packages to anon, authenticated;
grant insert, update, delete on public.ad_packages to authenticated;

insert into public.ad_packages (code,title,description,amount_cents,currency,billing_label,sort_order)
values
 ('sponsored-story','Sponsored story','A clearly labelled partner story, edited to your brief and published on IronTeal.',15000,'USD','per story',10),
 ('newsletter-sponsor','Newsletter sponsor','A short sponsor block in one IronTeal Daily email edition.',6000,'USD','per edition',20),
 ('display-week','Display placement','A banner placement across newsroom pages for seven days.',4000,'USD','per week',30)
on conflict (code) do nothing;
