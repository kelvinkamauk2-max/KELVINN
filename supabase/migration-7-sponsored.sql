-- Sponsored placements: a paid story is marked so every place it appears —
-- site cards, story page and the archived copy — prints a "Sponsored" label.
-- Run this once in Supabase → SQL Editor after migration-6.

alter table public.stories
  add column if not exists sponsored boolean not null default false,
  add column if not exists sponsor_name text;

comment on column public.stories.sponsored is
  'Paid placement. The site shows a Sponsored label wherever the story appears.';
comment on column public.stories.sponsor_name is
  'Optional advertiser name printed next to the Sponsored label.';
