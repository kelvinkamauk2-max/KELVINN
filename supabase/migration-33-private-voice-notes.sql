-- Migration 33: private voice-note audio attachments.
-- Run once after Migration 32. Audio remains in the existing private bucket and
-- inherits the participant-only storage policies created by Migration 32.
update storage.buckets
set public = false,
    file_size_limit = 52428800,
    allowed_mime_types = array[
      'image/jpeg','image/png','image/webp','image/gif',
      'video/mp4','video/webm',
      'audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav'
    ]
where id = 'member-message-media';

do $$
begin
  if not exists (select 1 from storage.buckets where id = 'member-message-media' and public = false) then
    raise exception 'Private member-message-media bucket is missing. Run Migration 32 first.';
  end if;
end $$;
