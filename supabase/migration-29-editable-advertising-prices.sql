-- Migration 29: editable advertising package rates.
-- Rates are stored in integer cents to avoid floating-point currency errors.
-- Public visitors can read rates; the existing site_settings admin policies
-- restrict changes to the site administrator.
alter table public.site_settings
  add column if not exists ad_story_cents integer not null default 15000 check (ad_story_cents >= 0),
  add column if not exists ad_newsletter_cents integer not null default 6000 check (ad_newsletter_cents >= 0),
  add column if not exists ad_display_cents integer not null default 4000 check (ad_display_cents >= 0);

update public.site_settings
set ad_story_cents = coalesce(ad_story_cents, 15000),
    ad_newsletter_cents = coalesce(ad_newsletter_cents, 6000),
    ad_display_cents = coalesce(ad_display_cents, 4000)
where id = 1;
