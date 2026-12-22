-- Migration 37: secure execution support for IronTeal news automation.
-- Requires Migration 36. API credentials are stored in Supabase Vault, never in browser tables.
-- Before running, create Vault secrets named:
--   ironteal_supabase_url       = https://YOUR_PROJECT.supabase.co
--   ironteal_service_role_key   = Supabase service_role key
--   ironteal_openai_api_key     = OpenAI API key
-- The first two enable the five-minute scheduled trigger. The OpenAI secret is used by the worker.

create schema if not exists vault;\ncreate extension if not exists supabase_vault with schema vault;
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.get_news_automation_secret(p_secret_name text)
returns text
language plpgsql
security definer
set search_path = public, vault, pg_temp
as $$
declare v_secret text;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role required';
  end if;
  select decrypted_secret into v_secret
    from vault.decrypted_secrets
   where name = p_secret_name
   limit 1;
  return v_secret;
end;
$$;
revoke all on function public.get_news_automation_secret(text) from public, anon, authenticated;
grant execute on function public.get_news_automation_secret(text) to service_role;

-- Atomic queue claim: overlapping cron/manual invocations cannot claim the same job.
create or replace function public.claim_news_automation_jobs(p_limit integer default 10)
returns setof public.news_automation_jobs
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.role() <> 'service_role' then raise exception 'Service role required'; end if;
  if p_limit < 1 or p_limit > 25 then raise exception 'Batch limit must be 1 to 25'; end if;
  return query
    with picked as (
      select id from public.news_automation_jobs
       where status = 'queued' and scheduled_for <= now()
       order by scheduled_for, created_at
       limit p_limit
       for update skip locked
    )
    update public.news_automation_jobs j
       set status = 'running', started_at = now(), attempt_count = attempt_count + 1, updated_at = now()
      from picked where j.id = picked.id
    returning j.*;
end;
$$;
revoke all on function public.claim_news_automation_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_news_automation_jobs(integer) to service_role;

-- Schedule the Edge Function only when its URL and service-role credential
-- are already present in Vault. Otherwise add those two secrets and run the
-- scheduling block in NEWS-AUTOMATION-SETUP.md.
do $$
declare has_url boolean; has_key boolean;
begin
  select exists(select 1 from vault.decrypted_secrets where name='ironteal_supabase_url') into has_url;
  select exists(select 1 from vault.decrypted_secrets where name='ironteal_service_role_key') into has_key;
  if has_url and has_key then
    perform cron.unschedule(jobid) from cron.job where jobname='ironteal-news-automation';
    perform cron.schedule('ironteal-news-automation', '*/5 * * * *', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name='ironteal_supabase_url' limit 1) || '/functions/v1/news-automation',
        headers := jsonb_build_object(
          'Content-Type','application/json',
          'Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='ironteal_service_role_key' limit 1)
        ),
        body := '{"action":"run_due"}'::jsonb
      );
    $job$);
  end if;
end $$;

comment on function public.claim_news_automation_jobs(integer) is 'Service-role-only atomic queue claim. Does not publish content.';
comment on function public.get_news_automation_secret(text) is 'Service-role-only Vault secret retrieval for trusted Edge Functions.';
