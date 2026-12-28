# Editorial source privacy — staged rollout

## What this branch adds

This is an isolated, additive preparation. It does **not** deploy, edit
articles, change publication status, send newsletters, or modify the daily
publishing schedule.

**Production migration status (2026-12-28):** the user reported running
Migration 45, and a read-only check confirmed that its source-register table,
story review columns, RLS policy and public RPCs are present in the connected
production Supabase project. Do not run Migration 45 again in production. The
source register is currently empty and no `public_body` values have been
populated. A separate preview Supabase project is still required for write and
JWT role-matrix testing.

Migration 47 (new, preview-only until separately approved) closes the direct REST exposure by revoking broad anonymous privileges and table-level SELECT from ordinary authenticated readers, then granting only public metadata columns. It adds editor/admin-only RPCs for the editorial queue, published desk, fee ledger and source manager, plus author-scoped RPCs for a writer's own desk and working copy. The board and writers' desk use those RPCs instead of selecting private columns directly. The public dynamic story page calls only the reviewed-body RPC. Its static-archive fallback is temporary and is not privacy-safe until the static pages have been regenerated from approved public bodies. A sample existing `stories/<id>.html` page still contains a `Sources` section with external source URLs.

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

The working-copy REST exposure is addressed in this branch's Migration 47 and coordinated reader/desk changes, but it is **not yet applied to production**. Production retains its previous permissions until a separately approved production migration. The static exporter now uses only public metadata and `get_public_story_content(uuid)`; it ignores the service key, rejects URLs in approved public text, and emits a safe holding page for unreviewed stories. Existing static pages must be regenerated after historical review and before the protection can be called live.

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

1. Create a dedicated Supabase preview branch/database under the IronTeal organization; never test these migrations in production.
2. Apply Migration 45 only if the preview database does not already contain its schema, then apply Migration 47 to preview only.
3. Run `node scripts/test-editorial-source-privacy.mjs`.
4. Run both SQL regression files: `editorial-source-privacy.sql` and `story-working-copy-access.sql`.
5. Configure GitHub Actions secrets `SUPABASE_PREVIEW_URL`, `SUPABASE_PREVIEW_ANON_KEY`, `PREVIEW_DATABASE_URL`, `PREVIEW_EDITOR_JWT`, `PREVIEW_READER_JWT`, `PREVIEW_ADMIN_JWT`, and `CONFIRM_PREVIEW_ONLY=YES`.
6. Run `node scripts/test-editorial-source-privacy-api.mjs`. It creates and removes a disposable submitted story and private source record, tests anonymous/reader/editor/admin access, and refuses the known production URL.
6. Exercise anonymous, ordinary-reader, editor and administrator access with real
   preview JWTs. Anonymous/readers must not read source URLs; editor/admin must
   be able to read/manage them. Public RPCs must return only reviewed body text
   and approved image-credit text.
7. Complete and independently review the historical URL inventory and reader-safe
   body for every affected article.
8. Verify the static exporter using the reviewed public RPC, regenerate every static story page in a disposable preview, and scan generated HTML/RSS/sitemap output for source URLs.
9. Complete the full preview browser regression for archive, canonical links, social previews, comments, related stories, corrections, saved stories, writer desk, editorial board and mobile reading.
10. Obtain explicit approval before any production migration, merge or deployment.

## Explicit non-goals

No automatic URL classification, blanket stripping, article rewriting, AI
synthesis changes, automatic publishing changes, newsletter sends, subscriber
changes, or schedule changes.
