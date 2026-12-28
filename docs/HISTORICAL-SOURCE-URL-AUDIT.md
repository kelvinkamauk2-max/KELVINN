# Historical editorial source URL audit

**Audit date:** 2026-12-28  
**Environment:** read-only query against the IronTeal production database  
**Scope:** published rows in public.stories only  
**No records were changed.**

## Findings

| Measure | Result |
|---|---:|
| Published stories containing URL strings | 120 |
| URL mentions | 1,356 |
| Distinct URL strings | 1,066 |
| Stories where every detected URL occurs after a ## Sources heading | 120 |
| Stories with detected URLs before the ## Sources heading | 0 |
| Stories with URLs both before and after the heading | 0 |
| Stories with URLs but no detected ## Sources heading | 0 |

The sampled article bodies use a trailing Sources section with numbered source titles, URLs and, in some cases, source-fetch notes. The main article prose precedes that section.

## Static publication bypass confirmed

A read-only inspection of the existing static page
`stories/0023c3d6-fc27-42ca-b0be-99d9be89bcd4.html` found a public
`Sources` section containing external source URLs. This proves that
restricting Supabase REST access alone would not remove the already-exported
source links.

The main-branch `scripts/export-stories.js` also read `stories.body` using
`SUPABASE_SERVICE_KEY`, and both the daily-news and refresh-site workflows
passed that key to the exporter. Without changing this pipeline, a later
scheduled refresh could regenerate the same exposure after a database
permission cutover.

The privacy branch now changes the exporter to use public metadata plus
`get_public_story_content(uuid)`, uses only approved image-credit text from
`get_public_story_image_credits(uuid)`, refuses URLs in reader-safe article
text, and emits a holding page when no reviewed public body exists. It also
adds `scripts/audit-static-story-source-urls.mjs` as a release check. These
changes are branch-only and have not been deployed to production.

## Interpretation

This is a strong structural signal that the exposed URLs are appended research/source lists rather than links embedded throughout the article narrative. It supports a safe editorial workflow:

1. Keep the main article narrative intact.
2. Move source URLs and verification notes into the private editorial source register.
3. Preserve citation wording that editors explicitly approve, but keep every source URL private regardless of classification.
4. Keep required image-credit wording public when licence terms require it.
5. Build the reader-safe body only after an editor has reviewed the source list.

## What this audit does not prove

- It is not a human review of all 1,066 distinct URLs.
- It does not determine whether any individual source title should remain as a public citation.
- It does not inventory separate image-licence or photographer attribution records.
- It does not human-review the static page copies or prove that every static page has the same source-section structure.
- It does not change production article bodies or hide the current public source sections.

**Decision gate:** do not populate reviewed public bodies, switch the public reader, revoke direct story-body access, run the static exporter in safe mode, or deploy the final cutover until an editor has reviewed the historical source lists and approved the reader-safe treatment. A separate editor/admin-only review-RPC migration may be prepared to make that human review possible, but it must not revoke public permissions or alter public article delivery and requires explicit approval before production use.