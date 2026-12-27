-- Migration 45: private advertiser prospecting and outreach tracker.
-- Depends on migration 15 (ad_orders) and the existing profiles.role='admin' model.
-- This is additive: it does not change existing orders, public booking, newsletter
-- inventory, published stories, readers, subscribers or publishing schedules.

create table if not exists public.advertiser_prospects (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  business_name text not null check (char_length(trim(business_name)) between 2 and 160),
  contact_name text not null default '',
  email text not null default '',
  phone text not null default '',
  website text not null default '',
  target_segment text not null check (target_segment in (
    'technology_fintech',
    'business_professional',
    'tourism_education_lifestyle'
  )),
  stage text not null default 'identified' check (stage in (
    'identified','researching','contacted','replied','meeting','proposal','customer','lost','nurture'
  )),
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  source text not null default '',
  expected_value_cents integer not null default 0 check (expected_value_cents >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  next_follow_up_at date,
  converted_order_id uuid unique references public.ad_orders(id) on delete set null,
  notes text not null default '',
  created_by uuid references auth.users(id) on delete set null
);

create index if not exists advertiser_prospects_stage_idx
  on public.advertiser_prospects(stage, next_follow_up_at);
create index if not exists advertiser_prospects_segment_idx
  on public.advertiser_prospects(target_segment, stage);
create index if not exists advertiser_prospects_created_idx
  on public.advertiser_prospects(created_at desc);

create table if not exists public.advertiser_outreach (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.advertiser_prospects(id) on delete cascade,
  created_at timestamptz not null default now(),
  contacted_at timestamptz not null default now(),
  channel text not null check (channel in ('email','phone','whatsapp','linkedin','meeting','other')),
  direction text not null default 'outbound' check (direction in ('outbound','inbound')),
  subject text not null default '',
  summary text not null check (char_length(trim(summary)) between 2 and 3000),
  outcome text not null default '',
  next_follow_up_at date,
  created_by uuid references auth.users(id) on delete set null
);

create index if not exists advertiser_outreach_prospect_idx
  on public.advertiser_outreach(prospect_id, contacted_at desc);

alter table public.advertiser_prospects enable row level security;
alter table public.advertiser_outreach enable row level security;

drop policy if exists "advertiser_prospects: admin access" on public.advertiser_prospects;
create policy "advertiser_prospects: admin access"
  on public.advertiser_prospects for all to authenticated
  using (exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  ))
  with check (exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  ));

drop policy if exists "advertiser_outreach: admin access" on public.advertiser_outreach;
create policy "advertiser_outreach: admin access"
  on public.advertiser_outreach for all to authenticated
  using (exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  ))
  with check (exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'
  ));

grant select, insert, update, delete on public.advertiser_prospects to authenticated;
grant select, insert, update, delete on public.advertiser_outreach to authenticated;
revoke all on public.advertiser_prospects from anon, authenticated;
revoke all on public.advertiser_outreach from anon, authenticated;
grant select, insert, update, delete on public.advertiser_prospects to authenticated;
grant select, insert, update, delete on public.advertiser_outreach to authenticated;
