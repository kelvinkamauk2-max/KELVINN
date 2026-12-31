-- Migration 50: isolated scheduler and verified RSS sources for the News Bot Control Centre.
-- Does not modify the daily-news workflow, publishing pipeline, subscribers or existing story data.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists supabase_vault with schema vault;

do $$
declare url_secret_id uuid;
begin
  select id into url_secret_id from vault.secrets where name='ironteal_supabase_url' limit 1;
  if url_secret_id is null then
    perform vault.create_secret('https://cdfxfyfaienxromeokxw.supabase.co','ironteal_supabase_url','IronTeal Supabase project API URL');
  else
    perform vault.update_secret(url_secret_id,'https://cdfxfyfaienxromeokxw.supabase.co','ironteal_supabase_url','IronTeal Supabase project API URL',null);
  end if;
  if not exists (select 1 from vault.secrets where name='ironteal_news_automation_cron') then
    perform vault.create_secret(encode(gen_random_bytes(32),'hex'),'ironteal_news_automation_cron','Private scheduler authentication for IronTeal news automation');
  end if;
  if not exists (select 1 from vault.secrets where name='ironteal_automation_publishable_key') then
    perform vault.create_secret('sb_publishable_Y5_tt1l-0-9t0dmbSH49nw_SwVtOSPf','ironteal_automation_publishable_key','Public Supabase publishable key for Edge Function gateway requests');
  end if;
end $$;

insert into public.news_automation_sources
  (name,provider,feed_url,topic_tags,keywords,language_code,country_code,is_enabled,poll_interval_minutes)
values
  ('The Standard — Kenya','rss','https://www.standardmedia.co.ke/rss/kenya.php',array['kenya','politics','breaking'],array['Kenya'],'en','KE',true,30),
  ('The Standard — Headlines','rss','https://www.standardmedia.co.ke/rss/headlines.php',array['kenya','breaking','alerts'],array['Kenya','breaking news'],'en','KE',true,30),
  ('The Standard — Business','rss','https://www.standardmedia.co.ke/rss/business.php',array['business','markets','nse','kenya'],array['Kenya business'],'en','KE',true,60),
  ('The Standard — World','rss','https://www.standardmedia.co.ke/rss/world.php',array['world','africa'],array['Africa','world'],'en','KE',true,60),
  ('Citizen Digital','rss','https://citizen.digital/feed.xml',array['kenya','breaking','politics','business','sports'],array['Kenya','breaking news'],'en','KE',true,30),
  ('Capital News Kenya','rss','https://capitalfm.africa/news/feed/',array['kenya','breaking','politics','business'],array['Kenya','breaking news'],'en','KE',true,30),
  ('Nation Africa — Kenya','rss','https://nation.africa/kenya/rss.xml',array['kenya','politics','business','world'],array['Kenya'],'en','KE',true,30),
  ('Business Daily Africa','rss','https://www.businessdailyafrica.com/rss',array['business','markets','nse','kenya'],array['Kenya business','markets'],'en','KE',true,60)
on conflict(feed_url) do update set
  name=excluded.name,topic_tags=excluded.topic_tags,keywords=excluded.keywords,
  language_code=excluded.language_code,country_code=excluded.country_code,
  is_enabled=true,poll_interval_minutes=excluded.poll_interval_minutes,updated_at=now();

update public.news_automation_schedules
set is_enabled=true,next_run_at=now(),updated_at=now()
where bot_key in ('discover_stories','breaking_news_monitor');

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname='ironteal-news-automation';
  perform cron.schedule('ironteal-news-automation','*/5 * * * *',$job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name='ironteal_supabase_url' limit 1) || '/functions/v1/news-automation',
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'apikey',(select decrypted_secret from vault.decrypted_secrets where name='ironteal_automation_publishable_key' limit 1),
        'x-ironteal-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='ironteal_news_automation_cron' limit 1)
      ),
      body := '{"action":"run_due"}'::jsonb,
      timeout_milliseconds := 20000
    );
  $job$);
end $$;
