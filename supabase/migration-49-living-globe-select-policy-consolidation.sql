-- Migration 49: consolidate public and moderator discussion SELECT access.
-- This preserves the same access rules while avoiding two permissive SELECT
-- policies on living_globe_discussions for the authenticated role.
begin;

drop policy if exists "living globe discussions: public visible feed"
  on public.living_globe_discussions;
drop policy if exists "living globe discussions: moderator inspection"
  on public.living_globe_discussions;

create policy "living globe discussions: public and moderator read"
  on public.living_globe_discussions for select to anon,authenticated
  using (
    status = 'visible'
    or (
      (select auth.uid()) is not null
      and (select public.current_role()) in ('editor','admin')
    )
  );

commit;
