-- Migration 20: give the morning news run a reliable clock (Supabase -> GitHub).
-- GitHub's built-in cron for this repo fires hours late or skips slots, so
-- Supabase pg_cron calls the GitHub Actions API directly at the intended UTC
-- times. The workflows themselves are unchanged; this only starts them.
--
-- BEFORE running this file, create a fine-grained GitHub token:
--   GitHub -> your avatar -> Settings -> Developer settings ->
--   Personal access tokens -> Fine-grained tokens -> Generate new token
--   Repository access: Only select repositories -> kelvinkamauk2-max/KELVINN
--   Permissions: Actions = Read and write (Metadata = Read is added automatically)
--   Expiration: your choice (set a reminder to rotate it when it expires)
-- Then paste this file into Supabase -> SQL Editor, replace the placeholder
-- below with the token, and Run. Do NOT save the token into a file, the repo
-- or chat.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Store the token in Supabase Vault (encrypted; not readable by the website).
-- If the secret already exists (you ran this file before), it is left as is.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'github_actions_token') then
    perform vault.create_secret(
      'REPLACE_WITH_YOUR_FINE_GRAINED_GITHUB_TOKEN',
      'github_actions_token',
      'Fine-grained GitHub token: Actions read/write on kelvinkamauk2-max/KELVINN'
    );
  end if;
end $$;

-- Ask GitHub to start one of this repo's workflows on main.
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
  if workflow_file not in ('daily-news.yml', 'retry-daily.yml', 'refresh-headlines.yml', 'refresh-site.yml') then
    raise exception 'Workflow not allowed: %', workflow_file;
  end if;
  select decrypted_secret into tok
    from vault.decrypted_secrets
   where name = 'github_actions_token';
  if tok is null or tok = '' or tok like 'REPLACE_%' then
    raise exception 'Set the github_actions_token secret in Supabase Vault first';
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

-- Only the database owner (pg_cron) may call this; never the public site.
revoke all on function public.dispatch_github_workflow(text) from public, anon, authenticated;

-- pg_cron runs in UTC. 03:30 starts the daily build; the guard runs re-check at
-- 05:20, 08:40 (after Google's quota resets at 08:00 UTC) and 11:40, and only
-- re-trigger the daily build when today's digest or news.json is missing and
-- no daily run is already active. Every 3 hours the headline feeds are
-- refreshed so the newsroom shows exact "20 min ago" times around the clock.
do $$
declare j record;
begin
  for j in select jobname from cron.job
            where jobname in ('ironteal-daily-news', 'ironteal-daily-guard-1',
                              'ironteal-daily-guard-2', 'ironteal-daily-guard-3',
                              'ironteal-headlines') loop
    perform cron.unschedule(j.jobname);
  end loop;
end $$;

select cron.schedule('ironteal-daily-news', '30 3 * * *',
  $$select public.dispatch_github_workflow('daily-news.yml')$$);
select cron.schedule('ironteal-daily-guard-1', '20 5 * * *',
  $$select public.dispatch_github_workflow('retry-daily.yml')$$);
select cron.schedule('ironteal-daily-guard-2', '40 8 * * *',
  $$select public.dispatch_github_workflow('retry-daily.yml')$$);
select cron.schedule('ironteal-daily-guard-3', '40 11 * * *',
  $$select public.dispatch_github_workflow('retry-daily.yml')$$);
select cron.schedule('ironteal-headlines', '5 */3 * * *',
  $$select public.dispatch_github_workflow('refresh-headlines.yml')$$);

-- Immediate test: a "Keep the daily update running" run should show up in
-- GitHub Actions within a few seconds, and this should return status_code 204:
--   select status_code, content from net._http_response order by id desc limit 1;
-- (204 = GitHub accepted the request. 401/403 = token wrong or missing Actions
-- permission; 404 = token cannot see the repository.)
select public.dispatch_github_workflow('retry-daily.yml');
