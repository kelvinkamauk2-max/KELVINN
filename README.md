# IronTeal

An independent freelance newsroom: a static GitHub Pages site
(https://kelvinkamauk2-max.github.io/KELVINN/) backed by Supabase for accounts,
editorial workflow, subscriptions and advertising orders. No build step — the
HTML, CSS and JavaScript in this repository are served as-is.

## How the site works

- Readers and staff sign in through Supabase Auth; `gate.js` decides which page
  each role can open and redirects everyone else.
- Editorial flow: `join.html` (apply) → `dashboard.html` (approve) →
  `desk.html` (write and submit) → `board.html` (review and publish) →
  `story.html` (reader). `published.html` and `newsroom.html` are admin views.
- Revenue: `advertise.html` takes paid bookings into `ad_orders`; orders marked
  **live** in `admin.html` render as labelled sponsor cards on the reader and
  story pages, and the newsletter builder adds the newsletter package to the
  daily digest.
- Readers get a personalised `reader.html`, site search in `search.html`, saved
  stories on the device, and a newsletter at `newsletter/`.

## Daily automation

`.github/workflows/daily-news.yml` runs every morning: it fetches headlines
into `news.json` and `archive/`, writes one researched draft per beat with the
kit in `research-kit/`, builds thumbnails, exports static story copies
(`stories/`, `contributors/`, `sitemap.xml`), builds and emails the newsletter,
then distributes new stories. `.github/workflows/scheduled.yml` publishes
scheduled stories and queued social posts every 15 minutes.

All secrets (Supabase service key, OpenAI, Resend, NewsAPI, Telegram, WhatsApp)
live only in GitHub Actions secrets — never in this repository. The anon key in
`supabase-config.js` is public by design.

## Cover photos

`scripts/fetch-covers.py` finds a real, licence-clear photo for each story and
stores a 16:9 crop in `covers/`, with the credit (creator, licence, source page)
in `covers.json`. It never generates images. Providers are tried in order:

1. Pexels — free key in the `PEXELS_API_KEY` Actions secret (best quality).
2. Unsplash — free key in the `UNSPLASH_ACCESS_KEY` Actions secret.
3. Openverse — no key; CC0, public domain, CC BY and CC BY-SA photos.
4. Wikimedia Commons — no key; last resort.

Every photo shown needs its credit line, which the article pages render
under the hero. Published stories get `cover_url` set automatically when the
service key is available; to do it by hand run
`python scripts/fetch-covers.py` from the repo root.

## Setup and operations

- `EDITORIAL-SETUP.md` — database, roles, approvals and the daily pipeline.
- `NEWSLETTER-SETUP.md` — Resend sender and the daily email digest.
- `DISTRIBUTION.md` and `OUTREACH-KIT.md` — recruiting contributors.
- `supabase/migration-*.sql` — run these by hand in the Supabase SQL Editor.

## Repository layout

| Path | Purpose |
|---|---|
| `*.html`, `style.css`, `*.js` | the site served by GitHub Pages |
| `scripts/` | pipeline: headlines, thumbnails, export, newsletter, distribution |
| `research-kit/` | research and drafting kit used by the daily workflow |
| `supabase/` | schema and migrations |
| `archive/`, `articles/`, `newsletter/`, `stories/`, `contributors/`, `thumbs/`, `covers/` | generated content committed by the daily workflow |
| `og/` | social-card images and the HTML pages used to design them |
