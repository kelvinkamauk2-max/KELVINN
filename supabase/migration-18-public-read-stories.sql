-- Migration 18: public read of published stories (fixes empty public archive).
-- Migration 11 dropped the "stories: public read published" policy and revoked
-- anon SELECT on public.stories. Migration 17 granted SELECT again but did not
-- recreate the policy, so anonymous queries on stories return zero rows even
-- though published_briefs shows the stories. This restores the policy so the
-- public front page, archive, search, contributor stories, story reader and the
-- static story exporter can read published rows (and only published rows).
-- Run once in Supabase -> SQL Editor.

drop policy if exists "stories: public read published" on public.stories;
create policy "stories: public read published"
  on public.stories for select
  to anon, authenticated
  using (status = 'published');

grant select on public.stories to anon;

-- Keep public contributor profiles readable for the contributor pages.
grant select (id, full_name, about, role) on public.profiles to anon;
