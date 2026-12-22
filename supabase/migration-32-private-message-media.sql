-- Migration 32: private image and video attachments for member messages.
-- Run once after Migration 30. No public bucket or public object URLs are used.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'member-message-media',
  'member-message-media',
  false,
  52428800,
  array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "private message media: participants read" on storage.objects;
create policy "private message media: participants read"
on storage.objects for select to authenticated
using (
  bucket_id = 'member-message-media'
  and public.can_message_conversation((storage.foldername(name))[1]::uuid)
);

drop policy if exists "private message media: participants upload" on storage.objects;
create policy "private message media: participants upload"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'member-message-media'
  and (storage.foldername(name))[2] = auth.uid()::text
  and public.can_message_conversation((storage.foldername(name))[1]::uuid)
);

drop policy if exists "private message media: owners delete" on storage.objects;
create policy "private message media: owners delete"
on storage.objects for delete to authenticated
using (
  bucket_id = 'member-message-media'
  and (storage.foldername(name))[2] = auth.uid()::text
  and public.can_message_conversation((storage.foldername(name))[1]::uuid)
);

-- Deliberately no UPDATE policy: uploaded objects cannot be overwritten by clients.
