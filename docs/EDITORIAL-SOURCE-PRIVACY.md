# Editorial source privacy — staged rollout

## What this branch adds

This is an isolated, additive preparation. It does **not** deploy, edit
articles, change publication status, send newsletters, or modify the daily
publishing schedule.

**Production schema status (2026-12-28):** the user reported running
the editorial source-privacy SQL as Migration 45, and a read-only check
confirmed that its source-register table, story review columns, RLS policy and
public RPCs are present in production. Do not rerun that SQL. The repository's
numbered Migration 45 is already used by advertiser acquisition, so the
already-applied source-privacy SQL is kept under `supabase/patches/` and is
applied only to disposable local CI databases. The source register is currently
empty and no `public_body` values have been populated. Automated write and JWT role-matrix tests now use a GitHub-hosted
disposable local Supabase stack with synthetic admin, editor and reader
identities; no paid Supabase branch is required. The Cloudflare branch preview
remains read-only against production Supabase.

Migration 47 is now a review-only preparation: it adds the editor/admin-only RPCs required by the historical source-review workspace without revoking public table privileges or changing public article delivery. Migration 48 is the separate final permission cutover; it revokes broad anonymous privileges and table-level SELECT from ordinary authenticated readers, then grants only public metadata columns. Migration 48 also adds the remaining role-checked editorial board, published desk and fee-ledger RPCs. The public dynamic story page calls only the reviewed-body RPC. Its static-archive fallback is temporary and is not privacy-safe until the static pages have been regenerated from approved public bodies. A sample existing `stories/<id>.html` page still contains a `Sources` section with external source URLs.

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

The working-copy REST exposure is addressed by Migration 48 and coordinated reader/desk changes, but Migration 48 is **not yet applied to production**. Production retains its previous permissions until a separately approved production migration. The static exporter now uses only public metadata and `get_public_story_content(uuid)`; it ignores the service key, rejects URLs in approved public text, and emits a safe holding page for unreviewed stories. Existing static pages must be regenerated after historical review and before the protection can be called live.

## Editorial interface in this branch

- `editorial-sources.html` is linked from the editorial board and is gated to approved editors and admins.
- `editorial-sources.js` manages private source records, manual classification of URLs found in working copy text, verification notes, approved public image-credit wording, and a separate reader-safe body.
- Review completion requires every detected working-copy URL to have a source record, a manual confirmation, and a reader-safe body containing no HTTP or HTTPS source URLs at all.
- Every source URL remains private regardless of classification. `public_citation` permits approved citation wording to remain as plain text, never as a public link. Public image-credit text cannot contain a source URL. Changing a source record invalidates the previous review approval while retaining the public body as an unapproved draft.
- All dynamic `story.html?id=<uuid>` reads use the reviewed-only RPC. Unreviewed stories retain the existing static archive route; the dynamic page never queries `stories.body` directly.
- The editorial board, writer desk and source manager use role-checked RPCs for private working-copy and fee fields.
- Cloudflare Pages branch previews connected to the production Supabase project are read-only in the source manager. Save, delete and review-completion controls are disabled there.

## Historical review

Review each published story containing URLs. Classify every URL:

- `internal_reporting`: private reporting leads, contacts, tips and internal links.
- `background_research`: private research/reference links by default.
- `public_citation`: preserve approved citation wording as plain text only; its URL always remains private.
- `image_credit`: keep the URL private; expose legally required attribution text
  only after checking the applicable licence/credit terms.
- `legal_reference`: keep the URL private; any approved legal citation is text only.

Do not blindly rewrite article copy. Preserve reporting and approved citation
wording while removing source links from the reader-safe copy. Stories with
unresolved URLs remain unreviewed and cannot be moved to the new public reader.

## Gates before production

1. Use the GitHub-hosted disposable local Supabase workflow for schema, SQL,
   direct REST and JWT role-matrix testing. It creates and removes its own
   local database and identities; do not purchase a Supabase branch for this.
2. Keep the Cloudflare branch preview read-only because it is connected to
   production Supabase.
3. Migration 47 is the review-only migration. It adds the editor/admin
   source-review RPCs without changing public table privileges or article
   delivery. Migration 48 is the separate permission cutover.
4. Deploy the review-only interface and apply Migration 47 only after explicit
   authorization. It must not alter public reader routes, article content,
   publication state, subscribers, integrations or the 6:30 AM schedule.
5. Complete and independently review all 183 published stories, their source
   URLs, reader-safe bodies and required image-credit wording. Keep every source
   URL private, including URLs classified as `public_citation`.
6. Apply Migration 48 only after the historical review is complete and approved.
7. Verify the static exporter using the reviewed public RPC, regenerate every
   static story page, and run `node scripts/audit-static-story-source-urls.mjs`
   against the generated HTML and RSS output.
8. Complete the full preview browser regression for archive, canonical links,
   social previews, comments, related stories, corrections, saved stories,
   writer desk, editorial board and mobile reading.
9. Obtain explicit approval before the production permission migration, merge,
   static rebuild or production deployment. Verify direct REST access and
   normal reader/editor/admin workflows after cutover.
## Explicit non-goals

No automatic URL classification, blanket stripping, article rewriting, AI
synthesis changes, automatic publishing changes, newsletter sends, subscriber
changes, or schedule changes.
