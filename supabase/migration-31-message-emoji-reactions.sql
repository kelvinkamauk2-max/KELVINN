-- Migration 31: emoji reactions for private member messages.
-- Run once after migration 30.
create table if not exists public.member_message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.member_messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('👍','❤️','😂','😮','😢','🎉','👏','🙏','🔥','💡')),
  created_at timestamptz not null default now(),
  constraint member_message_reactions_unique unique (message_id, user_id, emoji)
);

create index if not exists member_message_reactions_message_idx
  on public.member_message_reactions (message_id, created_at);

alter table public.member_message_reactions enable row level security;

drop policy if exists "message reactions: participants read" on public.member_message_reactions;
create policy "message reactions: participants read"
  on public.member_message_reactions for select to authenticated
  using (
    public.has_reading_access()
    and exists (
      select 1 from public.member_messages m
      join public.member_conversations c on c.id = m.conversation_id
      where m.id = message_id
        and auth.uid() in (c.member_one_id, c.member_two_id)
    )
  );

drop policy if exists "message reactions: members react" on public.member_message_reactions;
create policy "message reactions: members react"
  on public.member_message_reactions for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.can_message_conversation((
      select m.conversation_id
      from public.member_messages m
      where m.id = message_id
    ))
  );

drop policy if exists "message reactions: remove own" on public.member_message_reactions;
create policy "message reactions: remove own"
  on public.member_message_reactions for delete to authenticated
  using (public.has_reading_access() and user_id = auth.uid());

revoke all on public.member_message_reactions from anon, authenticated;
grant select, delete on public.member_message_reactions to authenticated;
grant insert (message_id, user_id, emoji) on public.member_message_reactions to authenticated;

-- Realtime updates keep reaction counts in sync across both participants.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'member_message_reactions'
     ) then
    alter publication supabase_realtime add table public.member_message_reactions;
  end if;
end;
$$;
