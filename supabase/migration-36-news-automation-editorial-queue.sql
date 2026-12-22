-- Migration 36: scheduled news-bot automation and editor-controlled review.
-- Run once in Supabase SQL Editor after migration 35.
--
-- This migration creates the secure data layer only. The Edge Function workers,
-- external API connections and Admin Office controls are added in the next
-- implementation stage. Provider credentials must be stored in Supabase Vault;
-- only the Vault secret name is stored in the integration registry.
--
-- IMPORTANT: automation drafts are never published by this system. An editor
-- must explicitly approve a draft, then publish it through the existing newsroom
-- publishing workflow.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Approved source catalogue. URLs are fetched by trusted Edge Function workers.
create table if not exists public.news_automation_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  provider text not null default 'rss'
    check (provider in ('rss', 'newsapi', 'gnews', 'mediastack', 'guardian', 'custom')),
  feed_url text not null,
  topic_tags text[] not null default '{}',
  keywords text[] not null default '{}',
  language_code text not null default 'en',
  country_code text not null default 'KE',
  is_enabled boolean not null default true,
  poll_interval_minutes integer not null default 30
    check (poll_interval_minutes between 5 and 10080),
  last_checked_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (feed_url)
);

create index if not exists news_automation_sources_enabled_idx
  on public.news_automation_sources (is_enabled, last_checked_at);

-- ---------------------------------------------------------------------------
-- Schedules are editable from the future Admin Office automation console.
-- Each schedule launches a named bot task; it does not publish content.
create table if not exists public.news_automation_schedules (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  bot_key text not null
    check (bot_key in (
      'discover_stories',
      'breaking_news_monitor',
      'draft_article',
      'morning_briefing',
      'midday_briefing',
      'evening_roundup',
      'weekly_trends',
      'refresh_covers'
    )),
  description text not null default '',
  is_enabled boolean not null default false,
  interval_minutes integer not null default 60
    check (interval_minutes between 5 and 525600),
  timezone text not null default 'Africa/Nairobi',
  config jsonb not null default '{}'::jsonb
    check (jsonb_typeof(config) = 'object'),
  next_run_at timestamptz,
  last_run_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists news_automation_schedules_due_idx
  on public.news_automation_schedules (next_run_at)
  where is_enabled = true;

-- ---------------------------------------------------------------------------
-- Provider registry. Never store API keys, bearer tokens or passwords here.
-- secret_name must refer to a secret stored in Supabase Vault.
create table if not exists public.news_automation_integrations (
  id uuid primary key default gen_random_uuid(),
  provider_key text not null
    check (provider_key in (
      'newsapi', 'gnews', 'mediastack', 'guardian',
      'openai', 'unsplash', 'custom'
    )),
  display_name text not null,
  is_enabled boolean not null default false,
  secret_name text,
  endpoint_url text,
  settings jsonb not null default '{}'::jsonb
    check (jsonb_typeof(settings) = 'object'),
  last_tested_at timestamptz,
  last_test_status text
    check (last_test_status in ('success', 'failed') or last_test_status is null),
  last_error text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider_key)
);

-- ---------------------------------------------------------------------------
-- Durable execution queue and run history. Only trusted server workers may
-- access these records; browser clients receive no direct table privileges.
create table if not exists public.news_automation_jobs (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid references public.news_automation_schedules(id) on delete set null,
  source_id uuid references public.news_automation_sources(id) on delete set null,
  bot_key text not null,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  scheduled_for timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  idempotency_key text,
  input_payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(input_payload) = 'object'),
  result_summary jsonb not null default '{}'::jsonb
    check (jsonb_typeof(result_summary) = 'object'),
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (idempotency_key)
);

create index if not exists news_automation_jobs_queue_idx
  on public.news_automation_jobs (status, scheduled_for, created_at);

create index if not exists news_automation_jobs_schedule_idx
  on public.news_automation_jobs (schedule_id, created_at desc);

-- ---------------------------------------------------------------------------
-- AI/API-generated content enters this editorial queue, not public stories.
create table if not exists public.news_automation_drafts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.news_automation_jobs(id) on delete set null,
  source_id uuid references public.news_automation_sources(id) on delete set null,
  headline text not null,
  dek text not null default '',
  body text not null default '',
  suggested_category text not null default 'World',
  source_urls text[] not null default '{}',
  cover_image_url text,
  attribution text not null default '',
  ai_provider text,
  model_name text,
  fact_check_notes text not null default '',
  generated_metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(generated_metadata) = 'object'),
  review_status text not null default 'pending_review'
    check (review_status in (
      'pending_review', 'approved', 'rejected', 'revision_requested'
    )),
  editor_note text not null default '',
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  linked_story_id uuid references public.stories(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists news_automation_drafts_review_idx
  on public.news_automation_drafts (review_status, created_at desc);

create index if not exists news_automation_drafts_job_idx
  on public.news_automation_drafts (job_id);

-- Keep an immutable decision trail for editorial accountability.
create table if not exists public.news_automation_editorial_log (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.news_automation_drafts(id) on delete cascade,
  editor_id uuid not null references auth.users(id) on delete restrict,
  decision text not null
    check (decision in ('approved', 'rejected', 'revision_requested')),
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists news_automation_editorial_log_draft_idx
  on public.news_automation_editorial_log (draft_id, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS: editorial staff can configure sources, schedules and integrations and
-- review drafts. Execution records remain server-only.
alter table public.news_automation_sources enable row level security;
alter table public.news_automation_schedules enable row level security;
alter table public.news_automation_integrations enable row level security;
alter table public.news_automation_jobs enable row level security;
alter table public.news_automation_drafts enable row level security;
alter table public.news_automation_editorial_log enable row level security;

drop policy if exists "news automation sources: editorial staff" on public.news_automation_sources;
create policy "news automation sources: editorial staff"
  on public.news_automation_sources for all to authenticated
  using (public.current_role() in ('editor', 'admin'))
  with check (public.current_role() in ('editor', 'admin'));

drop policy if exists "news automation schedules: editorial staff" on public.news_automation_schedules;
create policy "news automation schedules: editorial staff"
  on public.news_automation_schedules for all to authenticated
  using (public.current_role() in ('editor', 'admin'))
  with check (public.current_role() in ('editor', 'admin'));

drop policy if exists "news automation integrations: editorial staff" on public.news_automation_integrations;
create policy "news automation integrations: editorial staff"
  on public.news_automation_integrations for all to authenticated
  using (public.current_role() in ('editor', 'admin'))
  with check (public.current_role() in ('editor', 'admin'));

drop policy if exists "news automation drafts: editorial read" on public.news_automation_drafts;
create policy "news automation drafts: editorial read"
  on public.news_automation_drafts for select to authenticated
  using (public.current_role() in ('editor', 'admin'));

drop policy if exists "news automation editorial log: editorial read" on public.news_automation_editorial_log;
create policy "news automation editorial log: editorial read"
  on public.news_automation_editorial_log for select to authenticated
  using (public.current_role() in ('editor', 'admin'));

-- No authenticated or anonymous direct access to worker queue / generated drafts.
revoke all on public.news_automation_jobs from anon, authenticated;
revoke all on public.news_automation_drafts from anon, authenticated;
revoke all on public.news_automation_editorial_log from anon, authenticated;
grant select, insert, update, delete on public.news_automation_sources to authenticated;
grant select, insert, update, delete on public.news_automation_schedules to authenticated;
grant select, insert, update, delete on public.news_automation_integrations to authenticated;
grant select on public.news_automation_drafts to authenticated;
grant select on public.news_automation_editorial_log to authenticated;

-- ---------------------------------------------------------------------------
-- Editors can make a decision, but approval only changes the queue state.
-- It deliberately does not insert/update public.stories or publish anything.
create or replace function public.review_news_automation_draft(
  p_draft_id uuid,
  p_decision text,
  p_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_status text;
begin
  if auth.uid() is null or public.current_role() not in ('editor', 'admin') then
    raise exception 'Only an authenticated editor can review automated drafts';
  end if;

  if p_decision not in ('approved', 'rejected', 'revision_requested') then
    raise exception 'Invalid editorial decision';
  end if;

  select review_status into current_status
    from public.news_automation_drafts
   where id = p_draft_id
   for update;

  if current_status is null then
    raise exception 'Automated draft not found';
  end if;

  if current_status <> 'pending_review' then
    raise exception 'This draft has already been reviewed';
  end if;

  update public.news_automation_drafts
     set review_status = p_decision,
         editor_note = coalesce(p_note, ''),
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         updated_at = now()
   where id = p_draft_id;

  insert into public.news_automation_editorial_log
    (draft_id, editor_id, decision, note)
  values
    (p_draft_id, auth.uid(), p_decision, coalesce(p_note, ''));
end;
$$;

revoke all on function public.review_news_automation_draft(uuid, text, text) from public, anon;
grant execute on function public.review_news_automation_draft(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Server-only scheduling helper. A trusted worker (service_role) calls this
-- to enqueue due schedules. SKIP LOCKED plus a unique idempotency key prevents
-- duplicate launches when workers overlap. The function never publishes.
create or replace function public.enqueue_due_news_automation_jobs(p_limit integer default 25)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  due_schedule record;
  enqueued integer := 0;
  due_at timestamptz;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Only the trusted automation worker may enqueue scheduled jobs';
  end if;

  if p_limit < 1 or p_limit > 100 then
    raise exception 'Batch limit must be between 1 and 100';
  end if;

  for due_schedule in
    select id, bot_key, config, interval_minutes, next_run_at
      from public.news_automation_schedules
     where is_enabled = true
       and next_run_at is not null
       and next_run_at <= now()
     order by next_run_at
     limit p_limit
     for update skip locked
  loop
    due_at := due_schedule.next_run_at;

    insert into public.news_automation_jobs
      (schedule_id, bot_key, status, scheduled_for, idempotency_key, input_payload)
    values
      (
        due_schedule.id,
        due_schedule.bot_key,
        'queued',
        due_at,
        'schedule:' || due_schedule.id::text || ':' || extract(epoch from due_at)::bigint::text,
        due_schedule.config
      )
    on conflict (idempotency_key) do nothing;

    if found then
      enqueued := enqueued + 1;
    end if;

    update public.news_automation_schedules
       set last_run_at = due_at,
           next_run_at = due_at + make_interval(mins => interval_minutes),
           updated_at = now()
     where id = due_schedule.id;
  end loop;

  return enqueued;
end;
$$;

revoke all on function public.enqueue_due_news_automation_jobs(integer) from public, anon, authenticated;
grant execute on function public.enqueue_due_news_automation_jobs(integer) to service_role;

-- The service role is used only by trusted Edge Functions / workers.
grant all on public.news_automation_jobs to service_role;
grant all on public.news_automation_drafts to service_role;
grant all on public.news_automation_editorial_log to service_role;

comment on table public.news_automation_drafts is
  'AI- or API-assisted article drafts. Every item requires explicit editor review; approval does not publish.';
comment on table public.news_automation_integrations is
  'Provider configuration only. API credentials belong in Supabase Vault; secret_name stores a Vault reference.';
comment on function public.enqueue_due_news_automation_jobs(integer) is
  'Service-role-only scheduler enqueue function. It queues work and never publishes content.';
