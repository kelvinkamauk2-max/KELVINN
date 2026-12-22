-- Migration 22: allow authenticated members to update only their own profile row.
-- Run once in Supabase -> SQL Editor after migration 21.
-- Migration 21 granted column-level UPDATE privileges but did not add the
-- matching row-level security policy, so PostgREST updates could affect zero rows.

drop policy if exists "profiles: members update own" on public.profiles;
create policy "profiles: members update own"
  on public.profiles
  for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Reassert the safe, column-limited permissions from migration 21.
revoke update on public.profiles from authenticated;
grant update (full_name, about, username, avatar_url, location, website, social_links)
  on public.profiles to authenticated;

-- The editor reads back only the row identifier after saving.
grant select (id, full_name, about, role, username, avatar_url, location, website, social_links)
  on public.profiles to authenticated;
