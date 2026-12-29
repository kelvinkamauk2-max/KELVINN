-- Read-only verification checks for migration 48. Run after applying it in a test project.
select c.relname, c.relrowsecurity
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('living_globe_discussions','living_globe_discussion_reports','living_globe_discussion_moderation_actions')
order by c.relname;
select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema='public' and table_name in ('living_globe_discussions','living_globe_discussion_reports','living_globe_discussion_moderation_actions')
order by table_name, grantee, privilege_type;
select routine_name, privilege_type, grantee
from information_schema.routine_privileges
where specific_schema='public' and routine_name='moderate_living_globe_discussion'
order by grantee;

-- Confirm public readers and moderators share one SELECT policy.
select policyname,roles,cmd,qual
from pg_policies
where schemaname='public' and tablename='living_globe_discussions' and cmd='SELECT'
order by policyname;
do $policycheck$
declare
  policy_count integer;
begin
  select count(*) into policy_count
  from pg_policies
  where schemaname='public'
    and tablename='living_globe_discussions'
    and cmd='SELECT';
  if policy_count <> 1 then
    raise exception 'Expected exactly one Living Globe discussion SELECT policy; found %', policy_count;
  end if;
end;
$policycheck$;
