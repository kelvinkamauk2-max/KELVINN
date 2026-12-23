-- Tighten newsletter subscriber policy overlap and index the remaining campaign foreign keys.
drop index if exists public.newsletter_subscribers_email_lower_uidx;
drop policy if exists "newsletter subscribers admin access" on public.newsletter_subscribers;
drop policy if exists "newsletter subscribers admin select" on public.newsletter_subscribers;
drop policy if exists "newsletter subscribers admin update" on public.newsletter_subscribers;
drop policy if exists "newsletter subscribers admin delete" on public.newsletter_subscribers;
create policy "newsletter subscribers admin select" on public.newsletter_subscribers for select to authenticated
using(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'));
create policy "newsletter subscribers admin update" on public.newsletter_subscribers for update to authenticated
using(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'))
with check(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'));
create policy "newsletter subscribers admin delete" on public.newsletter_subscribers for delete to authenticated
using(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'));
create index if not exists newsletter_campaign_events_recipient_idx on public.newsletter_campaign_events(recipient_id);
create index if not exists newsletter_campaigns_created_by_idx on public.newsletter_campaigns(created_by);
create index if not exists newsletter_campaigns_edition_idx on public.newsletter_campaigns(edition_id);
create index if not exists newsletter_campaigns_segment_idx on public.newsletter_campaigns(segment_id);
