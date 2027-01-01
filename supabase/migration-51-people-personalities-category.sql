-- Migration 51: add the People & Personalities editorial category.
-- Additive category support only; existing stories and publishing workflows are unchanged.
alter table public.stories
  drop constraint if exists stories_category_check;

alter table public.stories
  add constraint stories_category_check
  check (category in (
    'World',
    'Business',
    'Technology',
    'Football',
    'Health',
    'Music',
    'Arts',
    'People & Personalities'
  ));
