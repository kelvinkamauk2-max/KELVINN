-- Newsletter subscribers: anyone can subscribe, only the service role can read
-- the list, and readers can remove themselves with a one-click link.
-- Run this once in Supabase → SQL Editor.

create table if not exists public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  token text not null default encode(gen_random_bytes(16), 'hex'),
  source text,
  created_at timestamptz not null default now(),
  constraint newsletter_email_len check (char_length(email) <= 254)
);

create unique index if not exists newsletter_subscribers_email_key
  on public.newsletter_subscribers (lower(email));

alter table public.newsletter_subscribers enable row level security;

drop policy if exists "newsletter: anyone can subscribe" on public.newsletter_subscribers;
create policy "newsletter: anyone can subscribe"
  on public.newsletter_subscribers
  for insert to anon, authenticated
  with check (email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$');

-- No select/update/delete policies: the subscriber list is only readable
-- through the service_role key used by the sending script.

create or replace function public.unsubscribe_newsletter(p_id uuid, p_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.newsletter_subscribers
   where id = p_id and token = p_token;
  return found;
end;
$$;

grant execute on function public.unsubscribe_newsletter(uuid, text) to anon, authenticated;
