-- Migration 10: scheduled publishing and the social queue.
-- Run once in Supabase -> SQL Editor -> New query -> Run, after migration 9.

-- ---------------------------------------------------------------- scheduling
alter table public.stories
  add column if not exists scheduled_at timestamptz;

comment on column public.stories.scheduled_at is
  'When an approved story should go live. A 15-minute GitHub workflow publishes due stories; editors can also publish from the board.';

create index if not exists stories_scheduled_idx
  on public.stories (scheduled_at)
  where status = 'approved';

-- ---------------------------------------------------------------- social queue
create table if not exists public.social_posts (
  id uuid primary key default gen_random_uuid(),
  story_id uuid references public.stories (id) on delete set null,
  channel text not null default 'Telegram'
    check (channel in ('Telegram', 'X', 'Facebook', 'WhatsApp', 'LinkedIn', 'Other')),
  body text not null,
  link text not null default '',
  scheduled_at timestamptz not null default now(),
  status text not null default 'queued'
    check (status in ('queued', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text not null default '',
  sent_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint social_posts_body_len check (char_length(body) between 1 and 2000)
);

create index if not exists social_posts_due_idx
  on public.social_posts (status, scheduled_at);

alter table public.social_posts enable row level security;

drop policy if exists "social: staff read" on public.social_posts;
create policy "social: staff read"
  on public.social_posts for select
  using (public.current_role() in ('editor', 'admin'));

drop policy if exists "social: staff insert" on public.social_posts;
create policy "social: staff insert"
  on public.social_posts for insert
  with check (public.current_role() in ('editor', 'admin'));

drop policy if exists "social: staff update" on public.social_posts;
create policy "social: staff update"
  on public.social_posts for update
  using (public.current_role() in ('editor', 'admin'));

drop policy if exists "social: admin delete" on public.social_posts;
create policy "social: admin delete"
  on public.social_posts for delete
  using (public.current_role() = 'admin');

grant select, insert, update, delete on public.social_posts to authenticated;

comment on table public.social_posts is
  'Posts queued from the board. scripts/post-social.py sends due Telegram items every 15 minutes; other channels are shared by hand via the board links.';
