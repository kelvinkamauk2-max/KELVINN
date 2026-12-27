-- Migration 46: evidence-led advertiser prospect intelligence.
-- Additive to migration 45. Admin-only access continues through the existing
-- advertiser_prospects RLS policy. No public, publishing, subscriber or payment
-- tables/workflows are changed.

alter table public.advertiser_prospects
  add column if not exists research_status text not null default 'unresearched',
  add column if not exists evidence_url text not null default '',
  add column if not exists contact_role text not null default '',
  add column if not exists fit_rationale text not null default '',
  add column if not exists audience_alignment_score smallint not null default 0,
  add column if not exists sponsorship_fit_score smallint not null default 0,
  add column if not exists budget_signal_score smallint not null default 0,
  add column if not exists decision_maker_access_score smallint not null default 0,
  add column if not exists research_verified_at timestamptz,
  add column if not exists recommended_next_action text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'advertiser_prospects_research_status_check') then
    alter table public.advertiser_prospects
      add constraint advertiser_prospects_research_status_check
      check (research_status in ('unresearched','researching','verified','needs_review'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'advertiser_prospects_audience_alignment_score_check') then
    alter table public.advertiser_prospects
      add constraint advertiser_prospects_audience_alignment_score_check
      check (audience_alignment_score between 0 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'advertiser_prospects_sponsorship_fit_score_check') then
    alter table public.advertiser_prospects
      add constraint advertiser_prospects_sponsorship_fit_score_check
      check (sponsorship_fit_score between 0 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'advertiser_prospects_budget_signal_score_check') then
    alter table public.advertiser_prospects
      add constraint advertiser_prospects_budget_signal_score_check
      check (budget_signal_score between 0 and 5);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'advertiser_prospects_decision_maker_access_score_check') then
    alter table public.advertiser_prospects
      add constraint advertiser_prospects_decision_maker_access_score_check
      check (decision_maker_access_score between 0 and 5);
  end if;
end $$;

create index if not exists advertiser_prospects_research_idx
  on public.advertiser_prospects(research_status, target_segment, priority);

comment on column public.advertiser_prospects.evidence_url is
  'Public source supporting the prospect research; do not store credentials or private personal data.';
comment on column public.advertiser_prospects.contact_role is
  'Relevant business contact role, not a private profile or sensitive personal detail.';
comment on column public.advertiser_prospects.research_verified_at is
  'Timestamp when an admin last marked the prospect research as verified.';
