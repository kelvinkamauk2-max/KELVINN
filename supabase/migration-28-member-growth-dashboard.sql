-- Migration 28: private member growth dashboard metrics.
-- Run once in Supabase SQL Editor after migration 27.
-- Returns aggregate counts only; never returns member identities or email addresses.

create or replace function public.admin_member_growth_metrics()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  result jsonb;
begin
  if coalesce(public.current_role(), '') <> 'admin' then
    raise exception 'Only admins can view member growth metrics'
      using errcode = '42501';
  end if;

  select jsonb_build_object(
    'registered_members', (select count(*) from public.profiles),
    'newsletter_subscribers', (select count(*) from public.newsletter_subscribers),
    'follower_connections', (select count(*) from public.member_follows),
    'story_comments', (select count(*) from public.story_comments),
    'new_registrations_7d', (
      select count(*) from public.profiles
      where created_at >= now() - interval '7 days'
    ),
    'new_registrations_30d', (
      select count(*) from public.profiles
      where created_at >= now() - interval '30 days'
    ),
    'follows_30d', (
      select count(*) from public.member_follows
      where created_at >= now() - interval '30 days'
    ),
    'comments_30d', (
      select count(*) from public.story_comments
      where created_at >= now() - interval '30 days'
    ),
    'engagement_actions_30d', (
      (select count(*) from public.member_follows
       where created_at >= now() - interval '30 days')
      +
      (select count(*) from public.story_comments
       where created_at >= now() - interval '30 days')
    ),
    'generated_at', now()
  ) into result;

  return result;
end;
$$;

revoke all on function public.admin_member_growth_metrics() from public, anon;
grant execute on function public.admin_member_growth_metrics() to authenticated;
