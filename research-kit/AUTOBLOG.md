# IronTeal AutoBlog

AutoBlog is a separate topic-led publishing stream. Its daily run is scheduled for **8:30 AM Africa/Nairobi** and does not modify the 6:30 AM daily-news workflow.

## Topic source

Edit `research-kit/topics.txt`, one topic per line. The runner selects five distinct topics per run, prioritizing the topics least recently covered in `writer_state.json`. Keep at least five distinct topics in the file.

## Editorial and publication safeguards

- Each topic is researched independently and written as a sourced 750–900 word article. Each topic gets one automatic retry for transient generation failures. Each topic gets one automatic retry for transient generation failures.
- The existing fail-closed publication gate is required: 600–1,300 words, at least three independent HTTPS source domains, inline citations, and a claim-level fact-check report.
- Articles that fail the gate are submitted for editorial review, not auto-published.
- A same-day marker in the story's internal editor note prevents a retry from publishing the same topic twice.
- Categories are mapped to IronTeal's existing story categories; no new category or schema is introduced.
- This workflow does not send newsletters or distribute messages to subscribers.
- Covers are not bulk-refreshed by this workflow; existing cover automation can process newly published stories separately.
- The workflow uses the shared `site-writes` concurrency lock, so it queues behind any active site-writing workflow rather than running concurrently.

## Running it

GitHub Actions → **IronTeal AutoBlog (daily publish, manual preview or publish)**:
- **Scheduled publish** runs daily at 8:30 AM Nairobi time.
- **Preview** generates five drafts and a fact-check report artifact without writing to Supabase.
- **Manual publish** writes only stories that pass the existing publication gate; failures remain in the editorial queue.

The 6:30 AM daily-news schedule and its workflow are separate and unchanged.
