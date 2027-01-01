-- Migration 52: editor-managed story placements and presentation choices.
-- Additive only: no existing story, newsletter, subscriber, schedule or delivery rows are changed.
begin;

create table if not exists public.editorial_story_placements (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  placement_key text not null check (placement_key in
    ('top_story','headline','latest_reporting','newsletter_lead','newsletter_support')),
  sort_order integer not null default 0 check (sort_order between 0 and 999),
  layout_variant text not null default 'classic'
    check (layout_variant in ('classic','magazine','longform')),
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default true,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint editorial_story_placements_window_valid
    check (ends_at is null or starts_at is null or ends_at > starts_at),
  constraint editorial_story_placements_story_slot_unique
    unique (story_id, placement_key)
);

create index if not exists editorial_story_placements_public_idx
  on public.editorial_story_placements (placement_key, sort_order, starts_at, ends_at)
  where is_active = true;
create index if not exists editorial_story_placements_story_idx
  on public.editorial_story_placements (story_id);

alter table public.editorial_story_placements enable row level security;

drop policy if exists "editorial placements public active read" on public.editorial_story_placements;
create policy "editorial placements public active read"
  on public.editorial_story_placements for select to anon, authenticated
  using (
    is_active = true
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at > now())
  );

drop policy if exists "editorial placements editor manage" on public.editorial_story_placements;
create policy "editorial placements editor manage"
  on public.editorial_story_placements for all to authenticated
  using (public.current_role() in ('editor','admin'))
  with check (public.current_role() in ('editor','admin'));

grant select on public.editorial_story_placements to anon, authenticated;
grant insert, update, delete on public.editorial_story_placements to authenticated;

commit;
