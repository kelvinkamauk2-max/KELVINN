-- Migration 52: structured People & Personalities story formats.
-- Additive metadata with safe defaults; existing stories remain standard stories.
ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS story_format text NOT NULL DEFAULT 'standard',
  ADD COLUMN IF NOT EXISTS subject_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS subject_role text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS profile_focus text NOT NULL DEFAULT '';

ALTER TABLE public.stories
  DROP CONSTRAINT IF EXISTS stories_story_format_check;

ALTER TABLE public.stories
  ADD CONSTRAINT stories_story_format_check
  CHECK (story_format IN (
    'standard',
    'profile',
    'interview',
    'biography',
    'obituary',
    'personal_milestone',
    'q_and_a'
  ));

-- Preserve the existing public view columns and append the profile metadata.
CREATE OR REPLACE VIEW public.published_briefs
WITH (security_invoker = true) AS
SELECT
  id, title, dek, category, author_id, author_name, published_at,
  cover_url, sponsored, sponsor_name,
  story_format, subject_name, subject_role, profile_focus
FROM public.stories
WHERE status = 'published';

GRANT SELECT ON public.published_briefs TO anon, authenticated;
