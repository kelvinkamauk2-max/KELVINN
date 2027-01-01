-- Migration 53: structured, story-level cover image metadata.
-- Additive only. This migration is intentionally not applied automatically.
begin;

alter table public.stories
  add column if not exists cover_alt_text text,
  add column if not exists cover_creator text,
  add column if not exists cover_creator_url text,
  add column if not exists cover_license text,
  add column if not exists cover_license_url text,
  add column if not exists cover_source_url text,
  add column if not exists cover_attribution text,
  add column if not exists cover_provider text;

comment on column public.stories.cover_alt_text is 'Accessible alternative text describing the visible cover image.';
comment on column public.stories.cover_creator is 'Photographer, artist or other image creator; do not infer when unknown.';
comment on column public.stories.cover_creator_url is 'Optional public profile URL for the image creator.';
comment on column public.stories.cover_license is 'Licence or permission basis recorded for the cover image.';
comment on column public.stories.cover_license_url is 'Optional URL to the applicable licence terms.';
comment on column public.stories.cover_source_url is 'Original image or source page URL; not automatically exposed to readers.';
comment on column public.stories.cover_attribution is 'Exact public-facing image attribution wording approved by an editor.';
comment on column public.stories.cover_provider is 'Image provider or provenance label, e.g. Wikimedia Commons or author supplied.';

commit;
