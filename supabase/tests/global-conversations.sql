-- Migration 49 contract tests. Run only against a disposable local Supabase stack.
begin;

do $$
declare
  room_count integer;
  message_count integer;
  report_count integer;
  event_count integer;
begin
  if to_regclass('public.global_conversation_rooms') is null
     or to_regclass('public.global_conversation_messages') is null
     or to_regclass('public.global_conversation_reports') is null
     or to_regclass('public.global_conversation_moderation_events') is null then
    raise exception 'Global conversation tables are missing.';
  end if;

  if not (select relrowsecurity from pg_class where oid='public.global_conversation_rooms'::regclass) then
    raise exception 'Global conversation rooms must have RLS enabled.';
  end if;
  if not (select relrowsecurity from pg_class where oid='public.global_conversation_messages'::regclass) then
    raise exception 'Global conversation messages must have RLS enabled.';
  end if;
  if not (select relrowsecurity from pg_class where oid='public.global_conversation_reports'::regclass) then
    raise exception 'Global conversation reports must have RLS enabled.';
  end if;
  if not (select relrowsecurity from pg_class where oid='public.global_conversation_moderation_events'::regclass) then
    raise exception 'Global moderation events must have RLS enabled.';
  end if;

  if has_table_privilege('anon','public.global_conversation_rooms','SELECT')
     or has_table_privilege('anon','public.global_conversation_messages','SELECT')
     or has_table_privilege('anon','public.global_conversation_reports','SELECT') then
    raise exception 'Anonymous visitors must not read member conversations.';
  end if;
  if not has_table_privilege('authenticated','public.global_conversation_rooms','SELECT')
     or not has_table_privilege('authenticated','public.global_conversation_messages','SELECT') then
    raise exception 'Approved authenticated members need read privileges.';
  end if;
  if not has_column_privilege('authenticated','public.global_conversation_messages','body','UPDATE') then
    raise exception 'Authors need the limited body-edit privilege.';
  end if;
  if has_column_privilege('authenticated','public.global_conversation_messages','status','UPDATE') then
    raise exception 'Clients must not change message moderation state directly.';
  end if;
  if has_column_privilege('authenticated','public.global_conversation_reports','status','UPDATE') then
    raise exception 'Clients must not change report review state directly.';
  end if;
  if has_table_privilege('authenticated','public.global_conversation_moderation_events','INSERT') then
    raise exception 'Moderation audit events must be trigger-written only.';
  end if;

  if has_function_privilege('anon','public.global_moderate_conversation_message(uuid,text,text)','EXECUTE')
     or has_function_privilege('anon','public.global_review_conversation_report(uuid,text)','EXECUTE') then
    raise exception 'Anonymous users must not execute moderation RPCs.';
  end if;
  if not has_function_privilege('authenticated','public.global_moderate_conversation_message(uuid,text,text)','EXECUTE')
     or not has_function_privilege('authenticated','public.global_review_conversation_report(uuid,text)','EXECUTE') then
    raise exception 'Authenticated moderators need the protected moderation RPCs.';
  end if;

  select count(*) into room_count from public.global_conversation_rooms;
  if room_count < 10 then raise exception 'Expected the curated global and regional rooms.'; end if;
  select count(*) into message_count from public.global_conversation_messages;
  select count(*) into report_count from public.global_conversation_reports;
  select count(*) into event_count from public.global_conversation_moderation_events;
  if message_count <> 0 or report_count <> 0 or event_count <> 0 then
    raise exception 'Migration 49 must not insert simulated messages, reports or moderation events.';
  end if;

  if exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public'
      and tablename='global_conversation_messages'
  ) is false then
    raise exception 'Global messages must be registered for Supabase Realtime.';
  end if;
end $$;

rollback;
