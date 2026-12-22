# Guarded automatic publication

The daily research desk runs with \`--auto-publish\` on this branch. This flag does not bypass editorial checks: every generated prose draft is evaluated by \`research-kit/auto_publish_gate.py\`.

## Publication requirements

A draft is published only when all checks pass:

- A meaningful headline and byline are present, with no placeholder text.
- The article body is between 600 and 1,300 words.
- At least five inline numbered citations are present.
- The Sources section contains at least three distinct HTTPS source domains.
- A claim-level fact-check report exists, contains claims, and every claim is marked supported with a source number.
- The fact-checker returned a non-empty raw report.

Any failed or missing check fails closed. The draft is submitted as \`submitted\` for editorial review; extractive fallback drafts remain in the research archive and are never published automatically.

## Publication safeguards

- The desk checks existing published categories against the Nairobi calendar day before generating more articles. If Supabase cannot be queried, automatic publication stops.
- Submission retries re-run the same gate; retries cannot turn a held draft into an automatic publication.
- Duplicate titles are checked before insertion.
- Public story pages retain a Sources section with the original source links.
- The recovery workflow verifies the digest, headline feed, and actual published story records for the Nairobi day. A newsletter alone no longer counts as proof that original articles were published.
- The workflow summary reports generated, published, review-queued, and extractive-held counts.

## Editorial operation

A story held by the gate appears in the editorial queue for a human decision. Review the Markdown draft and its matching \`research-kit/factcheck/<draft-name>.json\` report before approving it. Do not weaken the gate merely to meet a daily article quota.

## Rollout

This feature is isolated on \`feature/guarded-auto-publication\`. It has not been merged into \`main\` or deployed to the live newsroom. Merge only after reviewing the branch and confirming the connected Supabase service key can read and write the stories table.
