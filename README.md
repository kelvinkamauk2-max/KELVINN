# IronTeal

An independent freelance newsroom: a static HTML/CSS/JavaScript site deployed
on Cloudflare Pages at https://ironteal.pages.dev/, backed by Supabase for
accounts, editorial workflow, subscriptions and advertising orders. No build
step — the HTML, CSS and JavaScript in this repository are served as-is.

## How the site works

- Public pages need no account: `index.html` (home), `newsroom.html` (live
  headlines), `published.html` (archive), `stories/*.html` (static articles),
  `contributors/*.html`, `search.html`, `work.html` (portfolio, services,
  contact), `write.html`, `advertise.html`, `newsletter/`, `masthead.html`,
  `policies.html` and `help.html`.
- Staff and members sign in through Supabase Auth; `gate.js` protects only the
  staff pages (`admin.html`, `board.html`, `desk.html`, `dashboard.html`,
  `members-admin.html`, `portfolio.html`, `security.html`) and the member
  `reader.html`. `home.html` redirects to `index.html` for old links.
- Editorial flow: `join.html` (apply) → `dashboard.html` (approve) →
  `desk.html` (write and submit) → `board.html` (review and publish) →
  `story.html` / `stories/<id>.html`. `published.html` and `newsroom.html` are
  public. The static export (`scripts/export-stories.js`) writes full public
  article pages from `stories` (with a `published_briefs` fallback).
- Revenue: `advertise.html` takes paid bookings into `ad_orders`; orders marked
  **live** in `admin.html` render as labelled sponsor cards through `ads.js`
  (non-newsletter packages on pages, newsletter package in the daily digest).
  `ads.js` can also load Google AdSense once `ADSENSE_CLIENT` is set.
- The independent Live Data Desk (`live-data.html`) and Special Features hub (`special-features.html`) add market, sport, culture and long-form modules. Their provider gateway is isolated from the newsroom and requires separately licensed/configured feeds; see `docs/LIVE-DATA-SETUP.md`.
- Readers get a personalised `reader.html`, site search in `search.html`, saved
  stories on the device, newsletter signup on every public page, and a
  newsletter at `newsletter/`.

## Launch checklist

1. **Supabase read policy (required once):** open Supabase → SQL Editor → run
   `supabase/migration-18-public-read-stories.sql`. This recreates the public
   read policy on `stories` so anonymous readers can load full article text.
2. **Full-text archive:** after step 1, run the daily workflow by hand (GitHub →
   Actions → *Update news daily* → Run workflow) or `node scripts/export-stories.js`
   so `stories/*.html` include full article bodies.
3. **Analytics (optional):** create a free GoatCounter site and set
   `GOATCOUNTER_CODE` in `analytics.js`.
4. **AdSense (optional):** set `ADSENSE_CLIENT` in `ads.js` to your
   `ca-pub-…` publisher ID. Until then, ad slots show live partners or a house
   ad for `advertise.html`.
5. **Receive money:** confirm the PayPal link and M-Pesa details in
   `settings.js`; live ad orders are set in `admin.html` → Ad orders. Once
   `supabase/migration-19-site-settings.sql` has been run, you can change the
   PayPal email/link and M-Pesa details any time in `admin.html` → Payment
   settings without editing code.
6. **Custom domain (optional):** add the domain in GitHub Pages, commit a
   `CNAME` file, set the `SITE_BASE_URL` repository variable to
   `https://yourdomain`, change `<base href="/KELVINN/">` in `404.html` to
   `<base href="/">`, then push.
7. **Daily health check:** `.github/workflows/site-health.yml` verifies every
   public page, `work.html`, `ads.js`, the newsletter and today's `news.json`.
8. **Reliable morning trigger (recommended):** GitHub's built-in cron for this
   repo can run hours late or skip a day. Create a fine-grained GitHub token
   (repository `kelvinkamauk2-max/KELVINN`, permission **Actions: Read and
   write**), then run `supabase/migration-20-scheduled-trigger.sql` in the SQL
   Editor with the token pasted in place of the placeholder (keep the token
   out of the repo). Supabase pg_cron will then start the daily build at
   03:30 UTC, the catch-up check at 05:20, 08:40 and 11:40 UTC, and the
   3-hourly headline refresh at 05 minutes past every third hour, directly via
   the GitHub API; the workflows' own `schedule` lines stay as backup. Safe to
   re-run: an existing Vault token is kept.
9. **Editor's picks and Today's briefing (optional):** in the Google Sheet set
   `SHEET_URL` to (see `settings.js`), add `pick` and `briefing` columns and
   type `yes` on the rows you want featured on `newsroom.html`; `take` becomes
   "My take".

## Daily automation

`.github/workflows/daily-news.yml` runs every morning: it fetches headlines
into `news.json` and `archive/`, writes one researched draft per beat with the
kit in `research-kit/`, builds thumbnails, exports static story copies
(`stories/`, `contributors/`, `sitemap.xml`), builds and emails the newsletter,
then distributes new stories. `.github/workflows/refresh-headlines.yml` runs
every 3 hours and only refreshes `news.json` and `archive/` with exact publish
times (so the newsroom shows "20 min ago" and the Just in ticker stays current)
without touching the editorial pipeline. `.github/workflows/scheduled.yml`
publishes scheduled stories and queued social posts every 15 minutes.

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
