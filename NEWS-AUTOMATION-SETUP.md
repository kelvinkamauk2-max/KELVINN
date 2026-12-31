# IronTeal News Automation — deployment guide

## Safety model
- Only authenticated editors/admins can configure automation or review drafts.
- The scheduler uses a random 256-bit secret stored in Supabase Vault; it never sends the service-role key through pg_cron.
- The Edge Function checks the private scheduler secret for cron calls and requires an editor/admin session for manual calls.
- Provider credentials are stored in Supabase Vault; the browser stores only a Vault secret name.
- The worker creates private pending_review drafts only. It never inserts into or publishes public.stories.
- Approval remains separate from publication through the existing newsroom workflow.

## Required AI provider credential
The scheduler and RSS catalogue can run without a paid news API. Article drafting still requires a valid AI provider key.
In Supabase Dashboard → Project → Vault → Secrets, add a secret named ironteal_openai_api_key containing a valid OpenAI API key. Never paste the key into chat, commit it to GitHub, or place it in browser configuration.
Then open https://ironteal.pages.dev/news-bots.html as an editor/admin, add or enable the OpenAI integration using that Vault secret name, and test the connection. Do not mark an untested key as healthy.

## Database setup
Apply migrations 36 and 37 first, then supabase/migration-50-news-automation-scheduler-and-sources.sql.
Migration 50 corrects the stored Supabase API URL, installs a five-minute pg_cron worker trigger, authenticates scheduled calls with a private Vault secret, seeds verified Kenyan RSS feeds, and enables the two configured bot schedules without changing their intervals.
The scheduler calls only news-automation; it does not touch the 6:30 AM daily-news workflow.

## Edge Function authentication
The news-automation function has gateway JWT verification disabled because it performs its own authentication: a private Vault cron secret for scheduled requests, or an authenticated editor/admin session for manual requests. Never remove these checks.
Deploy from the repository root with:

    supabase login
    supabase link --project-ref cdfxfyfaienxromeokxw
    supabase functions deploy news-automation

## Configure and review
Open https://ironteal.pages.dev/news-bots.html while signed in as an editor or admin.
- All time news discovers leads from all enabled sources on its configured interval.
- News just in checks only sources tagged breaking, urgent or alerts.
- Add/enable a valid AI integration and test it before expecting article drafts.
- Review every generated draft in the editorial queue. Approval is not publication.

## Verify scheduled execution
Run these checks in Supabase SQL Editor:

    select jobname, schedule, active from cron.job where jobname='ironteal-news-automation';
    select status, count(*) from public.news_automation_jobs group by status;
    select review_status, count(*) from public.news_automation_drafts group by review_status;
    select name, last_success_at, last_error from public.news_automation_sources order by name;

A successful HTTP 200 proves the scheduler reached the worker, not that drafts were generated. Check drafts_created and the editorial queue. Missing or invalid AI credentials remain a blocker. A failed run never publishes content.