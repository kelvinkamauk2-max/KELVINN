-- Migration 21: reliable newsroom scheduling and the 11:00 Nairobi finalization pass.
--
-- Production currently has pg_cron/pg_net installed but no active cron.job
-- rows and no github_actions_token in Supabase Vault. Do not put a token in
-- this file, the repository, or chat.
--
-- Before running this migration, create a fine-grained GitHub PAT limited to
-- kelvinkamauk2-max/KELVINN with Actions: Read and write, then store it in Vault:
--
-- select vault.create_secret(
--   'PASTE_FINE_GRAINED_GITHUB_TOKEN_HERE',
--   'github_actions_token',
--   'GitHub Actions dispatch token for IronTeal newsroom schedules'
-- );
--
-- Run that statement yourself in Supabase SQL Editor, then run this migration.
-- The token is not needed by the public website. This migration is safe to rerun.

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'github_actions_token') then
    raise exception 'Missing Vault secret github_actions_token. Store the fine-grained GitHub Actions token first.';
  end if;
end $$;

create or replace function public.dispatch_github_workflow(workflow_file text)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  tok text;
  req bigint;
begin
  if workflow_file not in (
    'daily-news.yml',
    'retry-daily.yml',
    'refresh-headlines.yml',
    'refresh-site.yml',
    'scheduled.yml',
    'daily-finalization.yml',
    'autoblog-recovery.yml',
    'site-health.yml'
  ) then
    raise exception 'Workflow not allowed: %', workflow_file;
  end if;

  select decrypted_secret into tok
    from vault.decrypted_secrets
   where name = 'github_actions_token';
  if tok is null or tok = '' then
    raise exception 'Set github_actions_token in Supabase Vault first';
  end if;

  select net.http_post(
    url := 'https://api.github.com/repos/kelvinkamauk2-max/KELVINN/actions/workflows/'
           || workflow_file || '/dispatches',
    headers := jsonb_build_object(
      'Accept', 'application/vnd.github+json',
      'Authorization', 'Bearer ' || tok,
      'X-GitHub-Api-Version', '2022-11-28',
      'Content-Type', 'application/json',
      'User-Agent', 'ironteal-supabase-cron'
    ),
    body := '{"ref":"main"}'::jsonb,
    timeout_milliseconds := 15000
  ) into req;
  return req;
end $$;

revoke all on function public.dispatch_github_workflow(text) from public, anon, authenticated;

do $$
declare j record;
begin
  for j in
    select jobname from cron.job
    where jobname in (
      'ironteal-daily-news',
      'ironteal-daily-guard-early',
      'ironteal-daily-guard-1',
      'ironteal-daily-guard-2',
      'ironteal-daily-guard-3',
      'ironteal-headlines',
      'ironteal-scheduled-publish-regular',
      'ironteal-scheduled-publish-before-deadline',
      'ironteal-scheduled-publish-after-deadline',
      'ironteal-site-refresh',
      'ironteal-finalize-11am',
      'ironteal-autoblog-morning-recovery',
      'ironteal-autoblog-afternoon-recovery',
      'ironteal-site-health'
    )
  loop
    perform cron.unschedule(j.jobname);
  end loop;
end $$;

-- All cron times are UTC. Nairobi is UTC+3.
select cron.schedule('ironteal-daily-news', '30 3 * * *',
  $$select public.dispatch_github_workflow('daily-news.yml')$$);
select cron.schedule('ironteal-daily-guard-early', '45 3 * * *',
  $$select public.dispatch_github_workflow('retry-daily.yml')$$);
select cron.schedule('ironteal-daily-guard-1', '20 5 * * *',
  $$select public.dispatch_github_workflow('retry-daily.yml')$$);
select cron.schedule('ironteal-daily-guard-2', '40 8 * * *',
  $$select public.dispatch_github_workflow('retry-daily.yml')$$);
select cron.schedule('ironteal-daily-guard-3', '40 11 * * *',
  $$select public.dispatch_github_workflow('retry-daily.yml')$$);
select cron.schedule('ironteal-headlines', '5 * * * *',
  $$select public.dispatch_github_workflow('refresh-headlines.yml')$$);
-- Reserve 10:35-11:15 Nairobi for the final cover/page/newsletter pass.
select cron.schedule('ironteal-scheduled-publish-regular', '*/15 0-6,9-23 * * *',
  $select public.dispatch_github_workflow('scheduled.yml')$);
select cron.schedule('ironteal-scheduled-publish-before-deadline', '0,15,30 7 * * *',
  $select public.dispatch_github_workflow('scheduled.yml')$);
select cron.schedule('ironteal-scheduled-publish-after-deadline', '15,30,45 8 * * *',
  $select public.dispatch_github_workflow('scheduled.yml')$);
select cron.schedule('ironteal-site-refresh', '20 */2 * * *',
  $$select public.dispatch_github_workflow('refresh-site.yml')$$);
select cron.schedule('ironteal-autoblog-morning-recovery', '45 5 * * *',
  $$select public.dispatch_github_workflow('autoblog-recovery.yml')$$);
select cron.schedule('ironteal-finalize-11am', '35 7 * * *',
  $$select public.dispatch_github_workflow('daily-finalization.yml')$$);
select cron.schedule('ironteal-autoblog-afternoon-recovery', '0 12 * * *',
  $$select public.dispatch_github_workflow('autoblog-recovery.yml')$$);
select cron.schedule('ironteal-site-health', '45 12 * * *',
  $$select public.dispatch_github_workflow('site-health.yml')$$);

-- Verify after applying:
-- select jobname, schedule, active from cron.job order by jobname;
-- select status_code, content from net._http_response order by id desc limit 10;
