-- Migration 27: realtime member notifications and safe newsletter social proof.
-- Run once in Supabase SQL Editor after migration 26.

-- Realtime sends notification-row changes only to clients whose RLS allows them
-- to read the row. The client also filters by its authenticated recipient ID.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'member_notifications'
     ) then
    alter publication supabase_realtime add table public.member_notifications;
  end if;
end;
$$;

-- Expose a single aggregate count, never the private subscriber list.
create or replace function public.newsletter_subscriber_count()
returns bigint
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select count(*)::bigint from public.newsletter_subscribers;
$$;

revoke all on function public.newsletter_subscriber_count() from public;
grant execute on function public.newsletter_subscriber_count() to anon, authenticated;
