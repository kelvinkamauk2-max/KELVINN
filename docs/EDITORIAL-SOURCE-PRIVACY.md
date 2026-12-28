# Editorial source privacy — staged rollout

## What this branch adds

This is an isolated, additive preparation. It does **not** deploy, apply a
Supabase migration, edit articles, change publication status, send newsletters,
or modify the daily publishing schedule.

Migration 45 adds:

- `story_editorial_sources`: private source URLs and verification notes,
  protected by forced RLS and an editor/admin-only policy.
- `stories.public_body`: a separate reader-safe article body. It remains
  NULL until an editor completes the historical URL review.
- `get_public_story_content(uuid)`: returns only a published story's reviewed
  `public_body`. It returns no row for unreviewed stories and never falls back
  to `stories.body`.
- `get_public_story_image_credits(uuid)`: returns approved attribution text,
  never the underlying image-source URL.

The existing public reader is intentionally unchanged in this preparation
phase. Published story bodies may still contain historical source URLs. This
branch does not claim to close that legacy exposure until the separate cutover.

## Historical review

Review each published story containing URLs. Classify every URL:

- `internal_reporting`: private reporting leads, contacts, tips and internal links.
- `background_research`: private research/reference links by default.
- `public_citation`: preserve in reader-safe text only when editorially approved.
- `image_credit`: keep the URL private; expose legally required attribution text
  only after checking the applicable licence/credit terms.
- `legal_reference`: private unless explicitly approved for public citation.

Do not blanket-strip URLs or rewrite article copy. Preserve public citations,
article wording and required image credits. Stories with unresolved URLs remain
unreviewed and cannot be moved to the new public reader.

## Gates before production

1. Use a dedicated Supabase preview project; never test this migration in production.
2. Apply migration 45 to preview only.
3. Run `node scripts/test-editorial-source-privacy.mjs`.
4. Run `psql "$PREVIEW_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/editorial-source-privacy.sql`.
5. Configure the six `SUPABASE_PREVIEW_*` / `PREVIEW_*` CI secrets plus
   `CONFIRM_PREVIEW_ONLY=YES`, then run `node scripts/test-editorial-source-privacy-api.mjs`.
   It creates and removes a temporary fixture in preview only. The script refuses
   the known production project URL.
6. Exercise anonymous, ordinary-reader, editor and administrator access with real
   preview JWTs. Anonymous/readers must not read source URLs; editor/admin must
   be able to read/manage them. Public RPCs must return only reviewed body text
   and approved image-credit text.
7. Complete and independently review the historical URL inventory and reader-safe
   body for every affected article.
8. Prepare a separate cutover PR to switch the public story page to the safe RPC
   and revoke direct anonymous access to the working editorial body. Regression
   test archive, canonical links, social previews, comments, related stories,
   corrections, saved stories and mobile reading.
9. Obtain explicit approval before any production migration, merge or deployment.

## Explicit non-goals

No automatic URL classification, blanket stripping, article rewriting, AI
synthesis changes, automatic publishing changes, newsletter sends, subscriber
changes, or schedule changes.
