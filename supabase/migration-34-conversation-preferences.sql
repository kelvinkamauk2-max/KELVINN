-- Migration 34: per-member conversation archive and mute preferences.
-- Run once in Supabase SQL Editor after migration 33.
create table if not exists public.member_conversation_preferences (
  user_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid not null references public.member_conversations(id) on delete cascade,
  archived_at timestamptz,
  is_muted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, conversation_id)
);
create index if not exists member_conversation_preferences_user_archive_idx
  on public.member_conversation_preferences (user_id, archived_at);
alter table public.member_conversation_preferences enable row level security;
drop policy if exists "conversation preferences: read own" on public.member_conversation_preferences;
create policy "conversation preferences: read own"
  on public.member_conversation_preferences for select to authenticated
  using (user_id = auth.uid() and public.has_reading_access());
drop policy if exists "conversation preferences: insert own" on public.member_conversation_preferences;
create policy "conversation preferences: insert own"
  on public.member_conversation_preferences for insert to authenticated
  with check (user_id = auth.uid() and public.has_reading_access() and public.can_message_conversation(conversation_id));
drop policy if exists "conversation preferences: update own" on public.member_conversation_preferences;
create policy "conversation preferences: update own"
  on public.member_conversation_preferences for update to authenticated
  using (user_id = auth.uid() and public.has_reading_access() and public.can_message_conversation(conversation_id))
  with check (user_id = auth.uid() and public.has_reading_access() and public.can_message_conversation(conversation_id));
drop policy if exists "conversation preferences: delete own" on public.member_conversation_preferences;
create policy "conversation preferences: delete own"
  on public.member_conversation_preferences for delete to authenticated
  using (user_id = auth.uid() and public.has_reading_access());
revoke all on public.member_conversation_preferences from anon, authenticated;
grant select, insert, update, delete on public.member_conversation_preferences to authenticated;
