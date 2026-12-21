-- Migration 24: editable public-facing business and newsroom profile.
-- Only an authenticated IronTeal admin can create or change this row.
create table if not exists public.site_content_settings (
  id integer primary key default 1 check (id = 1),
  contact_email text not null default '',
  whatsapp text not null default '',
  about_bio text not null default '',
  press_card text not null default '',
  education text not null default '',
  languages text not null default '',
  services jsonb not null default '[]'::jsonb check (jsonb_typeof(services) = 'array'),
  social jsonb not null default '{}'::jsonb check (jsonb_typeof(social) = 'object'),
  sponsor_name text not null default '',
  sponsor_message text not null default '',
  sponsor_link text not null default '',
  advertise_intro text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.site_content_settings enable row level security;
drop policy if exists "site_content_settings: public read" on public.site_content_settings;
create policy "site_content_settings: public read"
  on public.site_content_settings for select to anon, authenticated using (true);
drop policy if exists "site_content_settings: admin insert" on public.site_content_settings;
create policy "site_content_settings: admin insert"
  on public.site_content_settings for insert to authenticated
  with check (public.current_role() = 'admin');
drop policy if exists "site_content_settings: admin update" on public.site_content_settings;
create policy "site_content_settings: admin update"
  on public.site_content_settings for update to authenticated
  using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');
grant select on public.site_content_settings to anon, authenticated;
grant insert, update on public.site_content_settings to authenticated;
