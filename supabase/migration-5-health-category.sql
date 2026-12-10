-- Allow the Health beat in story categories.
-- Run once, after migration-4. Fixes: new row for relation "stories" violates
-- check constraint "stories_category_check" when a writer picks Health.

alter table public.stories drop constraint if exists stories_category_check;

alter table public.stories
  add constraint stories_category_check
  check (category in ('World', 'Business', 'Technology', 'Football', 'Health', 'Music', 'Arts'));
