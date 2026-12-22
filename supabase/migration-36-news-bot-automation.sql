-- Migration 36: scheduled news-bot controls, editorial queue automation and run history.
-- Run once in Supabase SQL Editor. This does not publish stories or change existing newsroom data.

create table if not exists public.news_bot_settings (
  id integer primary key check (id = 1),
  enabled boolean not null default false,
  trigger_mode text not null default 'schedule'
    check (trigger_mode in ('schedule', 'keywords', 'both')),
  interval_minutes integer not null default 360
    check (interval_minutes between 15 and 1440),
  beats text[] not null default array['World','Business','Technology','Health','Football','Music','Arts']::text[],
  keywords text[] not null default '{}'::text[],
  max_articles_per_run integer not null default 4
    check (max_articles_per_run between 1 and 7),
  newsapi_interval_minutes integer not null default 360
    check (newsapi_interval_minutes between 60 and 1440),
  newsapi_last_fetch_at timestamptz,
  force_run boolean not null default false,
  last_run_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint news_bot_beats_valid check (
    beats <@ array['World','Business','Technology','Health','Football','Music','Arts']::text[]
    and cardinality(beats) between 1 and 7
  )
);

insert into public.news_bot_settings (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.news_bot_runs (
  id uuid primary key default gen_random_uuid(),
  trigger_type text not null check (trigger_type in ('schedule','keyword','manual')),
  status text not null default 'running'
    check (status in ('running','success','partial','failed','skipped')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  headlines_checked integer not null default 0,
  drafts_queued integer not null default 0,
  beats text[] not null default '{}'::text[],
  summary text not null default ''
);

create index if not exists news_bot_runs_started_idx
  on public.news_bot_runs (started_at desc);

create table if not exists public.news_bot_seen_sources (
  link text primary key,
  headline text not null default '',
  category text not null default 'World',
  first_seen_at timestamptz not null default now()
);

create index if not exists news_bot_seen_sources_first_seen_idx
  on public.news_bot_seen_sources (first_seen_at desc);

alter table public.news_bot_settings enable row level security;
alter table public.news_bot_runs enable row level security;
alter table public.news_bot_seen_sources enable row level security;

drop policy if exists "news bot settings admin read" on public.news_bot_settings;
create policy "news bot settings admin read"
  on public.news_bot_settings for select to authenticated
  using (public.current_role() = 'admin');

drop policy if exists "news bot settings admin update" on public.news_bot_settings;
create policy "news bot settings admin update"
  on public.news_bot_settings for update to authenticated
  using (public.current_role() = 'admin')
  with check (public.current_role() = 'admin');

drop policy if exists "news bot runs admin read" on public.news_bot_runs;
create policy "news bot runs admin read"
  on public.news_bot_runs for select to authenticated
  using (public.current_role() = 'admin');

revoke all on public.news_bot_settings from anon, authenticated;
grant select, update on public.news_bot_settings to authenticated;
revoke all on public.news_bot_runs from anon, authenticated;
grant select on public.news_bot_runs to authenticated;
revoke all on public.news_bot_seen_sources from anon, authenticated;

-- The automation runner uses the server-side service key. No API credentials
-- are stored in browser code or exposed to ordinary members.
