-- Migration 19: editable payment settings from admin.html.
-- One public row holds the PayPal email/link and M-Pesa details shown on the
-- homepage, Advertise page and payment links. Anyone can read it (the same
-- details are already public on the site); only an admin can change it.
-- Run once in Supabase -> SQL Editor.

create table if not exists public.site_settings (
  id integer primary key default 1 check (id = 1),
  paypal_email text not null default '',
  paypal_link text not null default '',
  mpesa_name text not null default '',
  mpesa_phone text not null default '',
  mpesa_till text not null default '',
  mpesa_paybill text not null default '',
  mpesa_account text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.site_settings enable row level security;

drop policy if exists "site_settings: public read" on public.site_settings;
create policy "site_settings: public read"
  on public.site_settings for select to anon, authenticated
  using (true);

drop policy if exists "site_settings: admin insert" on public.site_settings;
create policy "site_settings: admin insert"
  on public.site_settings for insert to authenticated
  with check (public.current_role() = 'admin');

drop policy if exists "site_settings: admin update" on public.site_settings;
create policy "site_settings: admin update"
  on public.site_settings for update to authenticated
  using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');

grant select on public.site_settings to anon, authenticated;
grant insert, update on public.site_settings to authenticated;

insert into public.site_settings (id, paypal_email, mpesa_name, mpesa_phone)
values (1, 'kelvinkamauke2@gmail.com', 'kelvin kamau', '0740018924')
on conflict (id) do nothing;
