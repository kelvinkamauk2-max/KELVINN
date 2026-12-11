-- Migration 3: contributor applications and the earnings ledger.
-- Run once in Supabase -> SQL Editor -> New query -> Run, after migration 2.
-- Note: migration 9 replaces the writer-payout model with publishing fees paid
-- to IronTeal; the payouts table is kept only for history.

-- ---------------------------------------------------------------- applications
alter table public.profiles add column if not exists beat text not null default '';
alter table public.profiles add column if not exists pitch text not null default '';
alter table public.profiles add column if not exists portfolio_url text not null default '';

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, about, beat, pitch, portfolio_url)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'about', ''),
    coalesce(new.raw_user_meta_data ->> 'beat', ''),
    coalesce(new.raw_user_meta_data ->> 'pitch', ''),
    coalesce(new.raw_user_meta_data ->> 'portfolio_url', '')
  );
  return new;
end $$;

-- Writers keep their own name, bio, beat and portfolio link editable.
revoke update on public.profiles from authenticated;
grant update (full_name, about, beat, portfolio_url) on public.profiles to authenticated;

-- Beat is public so it can appear on author pages.
grant select (id, full_name, about, role, beat) on public.profiles to anon;

-- ---------------------------------------------------------------- story fees
-- Flat fee snapshot per story, in US cents (2500 = USD 25).
alter table public.stories add column if not exists fee_cents integer not null default 2500
  check (fee_cents >= 0);

-- ---------------------------------------------------------------- payouts
create table if not exists public.payouts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  note text not null default '',
  paid_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create index if not exists payouts_author_idx on public.payouts (author_id, paid_at desc);

alter table public.payouts enable row level security;

create policy "payouts: authors read own"
  on public.payouts for select
  using (author_id = auth.uid());

create policy "payouts: staff read all"
  on public.payouts for select
  using (public.current_role() in ('editor', 'admin'));

create policy "payouts: admin insert"
  on public.payouts for insert
  with check (public.current_role() = 'admin');

create policy "payouts: admin delete"
  on public.payouts for delete
  using (public.current_role() = 'admin');

grant select, insert, delete on public.payouts to authenticated;
