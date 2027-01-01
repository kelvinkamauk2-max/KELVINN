-- Migration 54: tighten grants on editorial placements.
-- The project has permissive default table grants; RLS alone does not protect TRUNCATE.
-- Additive security correction for Migration 52; no existing rows are changed.
begin;

revoke all privileges on table public.editorial_story_placements from anon;
revoke all privileges on table public.editorial_story_placements from authenticated;

grant select on table public.editorial_story_placements to anon;
grant select, insert, update, delete on table public.editorial_story_placements to authenticated;

commit;
