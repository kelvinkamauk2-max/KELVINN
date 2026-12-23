-- Allow a recipient to be safely skipped when their consent is no longer active.
alter table public.newsletter_campaign_recipients drop constraint if exists newsletter_campaign_recipients_status_check;
alter table public.newsletter_campaign_recipients add constraint newsletter_campaign_recipients_status_check
  check (status in ('pending','sent','delivered','bounced','complained','failed','skipped'));
do $$ begin
  if not exists(select 1 from pg_constraint where conname='newsletter_subscribers_status_check' and conrelid='public.newsletter_subscribers'::regclass) then
    alter table public.newsletter_subscribers add constraint newsletter_subscribers_status_check
      check(status in ('subscribed','unsubscribed','bounced','complained'));
  end if;
end $$;
