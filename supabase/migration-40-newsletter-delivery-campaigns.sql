-- Newsletter delivery, consent, segmentation and campaign analytics.
-- Extend the existing public signup table in place; preserve its token/source and rows.
alter table public.newsletter_subscribers
  add column if not exists first_name text not null default '',
  add column if not exists region text not null default '',
  add column if not exists tags text[] not null default '{}',
  add column if not exists status text not null default 'subscribed',
  add column if not exists consent_at timestamptz not null default now(),
  add column if not exists consent_source text not null default 'existing_signup',
  add column if not exists updated_at timestamptz not null default now();
update public.newsletter_subscribers set consent_at=created_at, consent_source=coalesce(nullif(source,''),'legacy_signup') where consent_source='existing_signup';
create index if not exists newsletter_subscribers_status_region_idx on public.newsletter_subscribers(status,region);
create index if not exists newsletter_subscribers_tags_idx on public.newsletter_subscribers using gin(tags);
do $$ begin
 if not exists(select 1 from pg_constraint where conname='newsletter_subscribers_status_check' and conrelid='public.newsletter_subscribers'::regclass) then
  alter table public.newsletter_subscribers add constraint newsletter_subscribers_status_check check(status in ('subscribed','unsubscribed','bounced','complained'));
 end if;
end $$;

create table if not exists public.newsletter_segments (
 id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 2 and 120),
 description text not null default '' check(length(description)<=500), rules jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.newsletter_campaigns (
 id uuid primary key default gen_random_uuid(), edition_id uuid references public.newsletter_editions(id) on delete set null,
 segment_id uuid references public.newsletter_segments(id) on delete set null,
 name text not null check(length(trim(name)) between 3 and 160),
 subject text not null check(length(trim(subject)) between 3 and 180),
 preview_text text not null default '' check(length(preview_text)<=240),
 body_text text not null check(length(trim(body_text)) between 1 and 30000),
 status text not null default 'draft' check(status in ('draft','queued','sending','sent','failed','cancelled')),
 scheduled_at timestamptz, send_started_at timestamptz, sent_at timestamptz,
 recipients_count integer not null default 0 check(recipients_count>=0), sent_count integer not null default 0 check(sent_count>=0),
 delivered_count integer not null default 0 check(delivered_count>=0), bounced_count integer not null default 0 check(bounced_count>=0),
 opened_count integer not null default 0 check(opened_count>=0), clicked_count integer not null default 0 check(clicked_count>=0),
 last_error text not null default '' check(length(last_error)<=2000),
 created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists newsletter_campaigns_status_created_idx on public.newsletter_campaigns(status,created_at desc);
create table if not exists public.newsletter_campaign_recipients (
 id uuid primary key default gen_random_uuid(), campaign_id uuid not null references public.newsletter_campaigns(id) on delete cascade,
 subscriber_id uuid references public.newsletter_subscribers(id) on delete set null, email_snapshot text not null,
 first_name_snapshot text not null default '', status text not null default 'pending'
  check(status in ('pending','sent','delivered','bounced','complained','failed','skipped')),
 provider_message_id text unique, sent_at timestamptz, delivered_at timestamptz, opened_at timestamptz, clicked_at timestamptz,
 last_error text not null default '' check(length(last_error)<=1000), created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(), unique(campaign_id,email_snapshot)
);
create index if not exists newsletter_campaign_recipients_pending_idx on public.newsletter_campaign_recipients(campaign_id,status,created_at);
create index if not exists newsletter_campaign_recipients_subscriber_idx on public.newsletter_campaign_recipients(subscriber_id);
create table if not exists public.newsletter_campaign_events (
 id uuid primary key default gen_random_uuid(), provider_event_id text not null unique,
 campaign_id uuid references public.newsletter_campaigns(id) on delete set null,
 recipient_id uuid references public.newsletter_campaign_recipients(id) on delete set null,
 event_type text not null check(event_type in ('sent','delivered','bounced','complained','opened','clicked','delivery_delayed')),
 clicked_url text not null default '' check(length(clicked_url)<=2000), occurred_at timestamptz not null default now(),
 payload jsonb not null default '{}'::jsonb
);
create index if not exists newsletter_campaign_events_campaign_type_idx on public.newsletter_campaign_events(campaign_id,event_type,occurred_at desc);
create index if not exists newsletter_campaign_events_recipient_idx on public.newsletter_campaign_events(recipient_id);
create index if not exists newsletter_campaigns_created_by_idx on public.newsletter_campaigns(created_by);
create index if not exists newsletter_campaigns_edition_idx on public.newsletter_campaigns(edition_id);
create index if not exists newsletter_campaigns_segment_idx on public.newsletter_campaigns(segment_id);

create or replace function public.touch_newsletter_campaign_updated_at()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin new.updated_at=now(); return new; end;
$$;
drop trigger if exists newsletter_subscribers_touch_updated_at on public.newsletter_subscribers;
create trigger newsletter_subscribers_touch_updated_at before update on public.newsletter_subscribers for each row execute function public.touch_newsletter_campaign_updated_at();
drop trigger if exists newsletter_segments_touch_updated_at on public.newsletter_segments;
create trigger newsletter_segments_touch_updated_at before update on public.newsletter_segments for each row execute function public.touch_newsletter_campaign_updated_at();
drop trigger if exists newsletter_campaigns_touch_updated_at on public.newsletter_campaigns;
create trigger newsletter_campaigns_touch_updated_at before update on public.newsletter_campaigns for each row execute function public.touch_newsletter_campaign_updated_at();
drop trigger if exists newsletter_campaign_recipients_touch_updated_at on public.newsletter_campaign_recipients;
create trigger newsletter_campaign_recipients_touch_updated_at before update on public.newsletter_campaign_recipients for each row execute function public.touch_newsletter_campaign_updated_at();

alter table public.newsletter_subscribers enable row level security;
alter table public.newsletter_segments enable row level security;
alter table public.newsletter_campaigns enable row level security;
alter table public.newsletter_campaign_recipients enable row level security;
alter table public.newsletter_campaign_events enable row level security;

drop policy if exists "newsletter subscribers admin access" on public.newsletter_subscribers;
create policy "newsletter subscribers admin select" on public.newsletter_subscribers for select to authenticated
 using(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'));
create policy "newsletter subscribers admin update" on public.newsletter_subscribers for update to authenticated
 using(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'))
 with check(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'));
create policy "newsletter subscribers admin delete" on public.newsletter_subscribers for delete to authenticated
 using(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'));
drop policy if exists "newsletter segments admin access" on public.newsletter_segments;
create policy "newsletter segments admin access" on public.newsletter_segments for all to authenticated
 using(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'))
 with check(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'));
drop policy if exists "newsletter campaigns admin access" on public.newsletter_campaigns;
create policy "newsletter campaigns admin access" on public.newsletter_campaigns for all to authenticated
 using(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'))
 with check(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'));
drop policy if exists "newsletter recipients admin access" on public.newsletter_campaign_recipients;
create policy "newsletter recipients admin access" on public.newsletter_campaign_recipients for all to authenticated
 using(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'))
 with check(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'));
drop policy if exists "newsletter events admin access" on public.newsletter_campaign_events;
create policy "newsletter events admin access" on public.newsletter_campaign_events for all to authenticated
 using(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'))
 with check(exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'));

grant select,insert,update,delete on public.newsletter_subscribers to authenticated;
grant select,insert,update,delete on public.newsletter_segments to authenticated;
grant select,insert,update,delete on public.newsletter_campaigns to authenticated;
grant select,insert,update,delete on public.newsletter_campaign_recipients to authenticated;
grant select on public.newsletter_campaign_events to authenticated;
grant insert on public.newsletter_subscribers to anon;
revoke select,update,delete on public.newsletter_subscribers from anon;
revoke all on public.newsletter_segments,public.newsletter_campaigns,public.newsletter_campaign_recipients,public.newsletter_campaign_events from anon;
