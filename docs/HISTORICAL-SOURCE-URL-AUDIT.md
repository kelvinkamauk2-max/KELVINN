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

## Interpretation

This is a strong structural signal that the exposed URLs are appended research/source lists rather than links embedded throughout the article narrative. It supports a safe editorial workflow:

1. Keep the main article narrative intact.
2. Move source URLs and verification notes into the private editorial source register.
3. Preserve any citation text that editors explicitly decide should remain public, without exposing the underlying private source URL.
4. Keep required image-credit wording public when licence terms require it.
5. Build the reader-safe body only after an editor has reviewed the source list.

## What this audit does not prove

- It is not a human review of all 1,066 distinct URLs.
- It does not determine whether any individual source title should remain as a public citation.
- It does not inventory separate image-licence or photographer attribution records.
- It does not change article bodies or hide the current public source sections.

**Decision gate:** do not populate stories.public_body, switch the public reader, revoke direct story-body access, apply the migration to production, or deploy a production cutover until an editor has reviewed the historical source lists and approved the reader-safe treatment.