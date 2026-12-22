# IronTeal News Automation — deployment guide

## Safety model

- Only authenticated editors/admins can configure automation or review drafts.
- API credentials are stored in Supabase Vault. The browser stores only a Vault secret name.
- The Edge Function uses the service-role key server-side; it is never placed in a public file.
- The worker creates private `pending_review` drafts only. It never inserts into or publishes `public.stories`.
- An editor decision is audited. Approval still requires a separate action in the existing newsroom publishing workflow.
- RSS excerpts are used as research inputs; the AI is instructed to write original attributed briefs and flag claims for independent verification. Do not republish source articles.

## 1. Add Vault secrets

In Supabase Dashboard → Project → Vault → Secrets, add:

| Name | Value |
|---|---|
| `ironteal_supabase_url` | Project URL, e.g. `https://YOUR_PROJECT.supabase.co` |
| `ironteal_service_role_key` | Project service_role key |
| `ironteal_openai_api_key` | OpenAI API key |

Never add any of these values to GitHub, `supabase-config.js`, or the browser.

## 2. Apply database migration

Run `supabase/migration-37-news-automation-worker.sql` in Supabase SQL Editor after Migration 36. If the two scheduler Vault secrets were present, the five-minute cron trigger is installed automatically.

If they were added after the migration, run:

```sql
do $$
declare project_url text; service_key text;
begin
  select decrypted_secret into project_url from vault.decrypted_secrets where name='ironteal_supabase_url' limit 1;
  select decrypted_secret into service_key from vault.decrypted_secrets where name='ironteal_service_role_key' limit 1;
  if project_url is null or service_key is null then
    raise exception 'Add ironteal_supabase_url and ironteal_service_role_key to Vault first';
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname='ironteal-news-automation';
  perform cron.schedule('ironteal-news-automation', '*/5 * * * *',
    format($job$
      select net.http_post(url := %L || '/functions/v1/news-automation',
        headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || %L),
        body := '{"action":"run_due"}'::jsonb);
    $job$, rtrim(project_url, '/'), service_key));
end $$;
```

## 3. Deploy the Edge Function

Install Supabase CLI, sign in, link the project, then deploy:

```powershell
supabase login
supabase link --project-ref cdfxfyfaienxromeokxw
supabase functions deploy news-automation
```

The function reads `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` from the Supabase Edge Function runtime. Do not set or commit keys in source code.

## 4. Configure the Admin Office

Open `https://ironteal.pages.dev/news-bots.html` while signed in as an editor or admin.

1. Add trusted HTTPS RSS/Atom sources.
2. Add an OpenAI integration reference with Vault secret name `ironteal_openai_api_key`. Leave it disabled until the secret exists; then enable it.
3. Add a schedule and enable it.
4. Use Run due automation now to test the worker.
5. Review each generated draft in the Editor review queue. Approval does not publish it.

The worker supports RSS/Atom feeds plus NewsAPI, GNews, Mediastack and The Guardian search APIs, with OpenAI draft generation. Unsplash is registered for a later cover-image adapter; do not enable it expecting image ingestion yet. API provider source rows use the Feed URL or search phrase field as the search query when the selected provider is not RSS.

## 5. Verify scheduled execution

In Supabase SQL Editor:

```sql
select jobname, schedule, active from cron.job where jobname='ironteal-news-automation';
select status, count(*) from public.news_automation_jobs group by status;
select review_status, count(*) from public.news_automation_drafts group by review_status;
```

Check Edge Function logs and job error messages if a run fails. A failed run never publishes content.