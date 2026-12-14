-- Migration 17: restore public read on published stories.
-- The anon role lost its table-level SELECT grant on public.stories, so any
-- page that queries stories without a signed-in session fails with
-- "permission denied for table stories" (PostgREST 42501). Row Level Security
-- still limits anon to rows with status = 'published' through the existing
-- "stories: public read published" policy. Run once in Supabase -> SQL Editor.

grant select on public.stories to anon;

-- Public contributor profiles are already granted in migration 11; re-run to
-- make sure the two pages that join authors still resolve.
grant select (id, full_name, about, role) on public.profiles to anon;
