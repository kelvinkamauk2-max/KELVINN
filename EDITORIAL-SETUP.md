# Set up the newsroom accounts (about 10 minutes, free)

The signup, login, journalist desk and editorial board are already built into
this site. They need one free backend. This guide walks you through it once.

You will end up with:

- `join.html` – anyone can apply to write. New accounts start as **applicant**.
- `login.html` – email/password sign-in for staff.
- `desk.html` – journalists write drafts and submit them for review.
- `board.html` – editors review, return with notes, and publish. Admins also
  decide who becomes a journalist or editor.
- `story.html` – the public reader for published stories.
- `published.html` – every published story in one searchable, filterable feed.

## 1. Create the free Supabase project

1. Go to https://supabase.com and sign up (GitHub sign-in works).
2. Create a **New project**. Any name, a strong database password, region
   closest to you (e.g. EU West or South Africa).
3. Wait about two minutes for the project to finish provisioning.

## 2. Run the database schema

1. In the Supabase dashboard open **SQL Editor → New query**.
2. Open `supabase/schema.sql` from this repository, copy the whole file, paste
   it and click **Run**. It creates the profiles and stories tables, the
   security rules (RLS), the signup trigger and the `set_role` function.
3. You should see “Success. No rows returned”. That is correct.
4. Still in **SQL Editor → New query**, repeat the same thing with
   `supabase/migration-2-covers-authors.sql`, then click **Run**. This adds
   cover images (storage bucket + upload rules) and lets the public see the
   profiles of writers and editors so author pages work. Run it once.
5. Repeat once more with `supabase/migration-3-contributors-earnings.sql`.
   This adds beats, pitches and portfolio links to applications, a USD fee on
   every story and the `payouts` ledger behind the desk and board Earnings tab.
6. And once more with `supabase/migration-4-press-cards.sql`. This adds the
   private `press-cards` bucket, lets applicants upload and replace their own
   card, lets editors/admins view it, and blocks approving an applicant as a
   journalist until a press card or accreditation is on file.
7. Finally run `supabase/migration-5-health-category.sql`. It adds the Health
   beat to the story category constraint; without it, saving a Health story
   fails with "violates check constraint stories_category_check". Existing
   projects created before Health was added must run this once.
8. Also run `supabase/migration-6-newsletter.sql`. It creates the
   `newsletter_subscribers` table (public insert only), the unique email index
   and the `unsubscribe_newsletter` function behind the one-click
   unsubscribe link. Without it the "Get this digest by email" forms on
   `newsletter/` and `published.html` cannot save subscribers.
9. And `supabase/migration-7-sponsored.sql`. It adds the `sponsored` flag and
   optional `sponsor_name` on stories so paid placements can carry a
   "Sponsored" label everywhere the story appears.
10. Finally `supabase/migration-8-corrections.sql`. It creates the
   `story_updates` table behind the dated corrections and updates notes
   editors can attach to published stories.

## 3. Paste your two public settings

1. In Supabase open **Project Settings → API**.
2. Copy **Project URL** and the **anon public** key.
3. Open `supabase-config.js` in this repository and fill both values:

```js
var SUPABASE_URL = "https://YOUR-PROJECT.supabase.co";
var SUPABASE_ANON_KEY = "eyJ...";
```

The anon key is designed to be public: all security is enforced by the RLS
rules from step 2. **Never** paste the `service_role` key into a website.

## 4. Make yourself the first admin

1. Open `join.html` on the live site and sign up with your own email.
2. If Supabase asks you to confirm your email, click the link it sends.
3. In the Supabase **SQL Editor** run:

```sql
update public.profiles set role = 'admin' where email = 'you@example.com';
```

4. Sign in at `login.html`, then open `board.html`. You now see the review
   queue and the People tab.

## 5. How the workflow runs

1. A reader signs up at `join.html` → role **applicant**.
2. An admin opens **board.html → People** and clicks **Approve as journalist**.
3. The journalist writes in `desk.html` → **Save draft**, then **Submit for
   review**.
4. An editor opens **board.html → Review queue** and can **Approve**, **Return
   with note** (the writer sees the note on their desk) or **Publish**.
5. Published stories appear on **published.html**, linked from the site
   navigation, and are readable at `story.html?id=...` by anyone.
6. If a published story needs fixing, an editor opens **Published**, clicks
   **Add correction** (or **Add update**) and types the note. It appears under
   the story — live and in the archived copy — with its date; the original
   text is not silently rewritten. Admins can delete a mistaken note in the
   Supabase Table Editor.

Admins can promote journalists to **editor** (they can then review and
publish). Only admins can change roles.

**NewsAPI.org (optional extra headlines).** The daily job can also pull
headlines from NewsAPI.org using the official `newsapi-python` client:

1. Sign up at <https://newsapi.org>, copy your API key.
2. In the repository: **Settings → Secrets and variables → Actions → New
   repository secret**, name it `NEWSAPI_KEY`, paste the key. Never put the
   key in any file in the repository.
3. The next daily run merges the NewsAPI headlines into `news.json` and the
   archive. Without the secret, the step simply skips, so nothing breaks.
4. To try it locally: `pip install newsapi-python` then, in Git Bash,
   `NEWSAPI_KEY=your-key python scripts/fetch-newsapi.py`.

The free NewsAPI plan allows 100 requests a day and reports articles with a
24-hour delay; this job uses 7 requests per run.

## 6. Contributor payouts

- The contributor program is described publicly at `write.html`; applicants
  sign up at `join.html` with a beat, bio, pitch and portfolio link.
- Every published story carries a fee of **USD 25** (`stories.fee_cents`,
  2500 cents). To change the rate for new stories, adjust the default in
  `migration-3-contributors-earnings.sql` before running it, or run
  `alter table public.stories alter column fee_cents set default <cents>;`.
- Writers see stories published, total earned, paid and pending in their
  `desk.html`.
- After paying someone (M-Pesa or bank transfer), open **board.html →
  Earnings**, click **Record payment** and enter the USD amount. That writes a
  row to `payouts`; the writer's desk updates immediately. The ledger is the
  record of what has been settled — it does not move money by itself.

## 7. Email confirmation (optional)

By default Supabase requires email confirmation before first sign-in. To let
people in immediately (faster for a small newsroom):

1. Supabase → **Authentication → Providers → Email**.
2. Turn **Confirm email** off and save.

Otherwise leave it on – it is a good spam filter for a public signup page.

## 9. Search engines and sharing

- `robots.txt` and `sitemap.xml` live in the repository root. Google and Bing
  read them without any setup.
- The daily Action also runs `scripts/export-stories.js`, which writes a
  crawlable copy of every published story to `stories/<id>.html` and every
  author page to `contributors/<id>.html`, rebuilds `sitemap.xml` and
  regenerates `feed.xml` (RSS 2.0, latest 30 stories) for feed readers.
  A story published today becomes crawlable at the next daily run — or run
  it now: Actions → **Update news daily** → **Run workflow**, or locally
  `node scripts/export-stories.js`.
- The same run builds **IronTeal Daily**, an automated newsletter page at
  `newsletter/` (linked from the newsroom navigation). `scripts/build-newsletter.py`
  combines the day's headlines from `news.json` with the latest published
  stories from Supabase and writes `newsletter/index.html` plus a dated
  archive copy. Set `OPENAI_API_KEY` as a repository secret to get an
  AI-written editor's brief; without it a neutral fallback line is used.
  Run it locally with `python scripts/build-newsletter.py` (needs
  `pip install jinja2 openai httpx`).
- **Email subscribers.** The digest page and `published.html` carry a
  "Get this digest by email" form that saves addresses to
  `newsletter_subscribers` (needs the migration-6 SQL from step 2). The daily
  job then runs `scripts/send-newsletter.py`, which emails the digest through
  [Resend](https://resend.com) to every subscriber with a personal
  unsubscribe link. Set three repository secrets to switch it on:
  `SUPABASE_SERVICE_KEY` (Supabase → Settings → API → `service_role` key —
  a secret here, never in any file), `RESEND_API_KEY`, and
  `NEWSLETTER_FROM` (e.g. `IronTeal Daily <digest@yourdomain.com>`; Resend
  only delivers once that sender is verified in your Resend account).
  Without all three the step prints a note and sends nothing. `newsletter/last-send.json`
  records the day so repeated runs do not double-send; `--force` overrides.
  The subscriber list is private: the anon key can insert but never read it.
- **Advertising and outreach.** `advertise.html` is the public rate card
  (sponsored story, per-edition newsletter sponsorship, weekly display); edit
  the prices there when they change, and use the `.ad-slot` /
  `.sponsor-label` CSS classes when a placement goes live. To publish a paid
  story, tick **Paid placement** (and optionally type the sponsor's name) in
  the board's review queue before clicking **Publish** — the site then shows a
  "Sponsored" label on the story page, the published list, the newsroom feed,
  the contributor page and the archived copy. Already-live stories can be
  marked or unmarked with **Mark sponsored** in the board's Published tab.
  `OUTREACH-KIT.md` holds ready-to-send recruiting copy for journalism
  schools, freelancer groups and press associations.
- **Google Search Console**: add property → URL prefix →
  `https://kelvinkamauk2-max.github.io/KELVINN/` → verification method
  **HTML tag** → paste the `<meta name="google-site-verification" ...>` tag
  into `index.html`'s `<head>` → push → click **Verify**. Then open
  **Sitemaps** and submit `sitemap.xml`.
- Link previews use `og/write-card.png` (contributor page) and
  `og/newsroom-card.png` (everything else). To change one, edit the matching
  `.html` in `og/` and screenshot it at 1200×630 with a browser.
- **Branded auto-thumbnails.** `scripts/build-thumbnails.py` renders a
  1200×630 IronTeal card for every published story into `thumbs/<id>.png`
  (teal gradient, category kicker, serif headline, byline, wordmark). The
  exporter sets it as `og:image`/JSON-LD image, and `story.html` and
  `board.html` live pages point their share previews at it too, so Telegram,
  WhatsApp, X and link previews all show the branded card. Needs
  `pip install pillow httpx`; runs automatically in the daily job before the
  export. Run locally with `python scripts/build-thumbnails.py`.
- **Structured data (JSON-LD).** Exported story pages carry `NewsArticle` +
  `BreadcrumbList`; `story.html` injects the same at runtime; `newsroom.html`
  declares `Organization` + `WebSite`; `published.html` declares
  `CollectionPage`. Rich results can be checked at
  <https://search.google.com/test/rich-results> with any story URL.
- `desk.html`, `board.html`, `login.html` and `admin.html` are deliberately
  excluded from search.

## 10. Instant distribution (Telegram & WhatsApp)

`scripts/distribute.py` posts each newly published story to a Telegram
channel and/or your WhatsApp as soon as the daily job runs. It keeps its
progress in `distributed.json`, so nothing is ever sent twice. On the very
first run it marks existing stories as seen instead of blasting old links;
use `python scripts/distribute.py --story <id>` to force-send one story now.

Set up each channel (skip any you do not want):

1. **Telegram** — create a bot with
   [@BotFather](https://t.me/BotFather) (`/newbot`, copy the token), add the
   bot as an **admin of your channel** (or of a group), then add the token as
   secret `TELEGRAM_BOT_TOKEN` and the channel/group id (e.g. `@yourchannel`
   or a `-100…` id) as `TELEGRAM_CHAT_ID`.
2. **WhatsApp (your own number, via CallMeBot)** — send
   `I allow callmebot to send me messages` to **+34 644 51 95 23** on
   WhatsApp, copy the API key you receive, then add secrets
   `WHATSAPP_PHONE` (with country code, e.g. `254712345678`) and
   `WHATSAPP_APIKEY`.
3. Secrets go under **Settings → Secrets and variables → Actions**. Never put
   them in a file. Without them the distribution step prints a note and does
   nothing, so the workflow never breaks.

Read-only links are used (`stories/<id>.html`), so recipients land on the
crawlable copy.

## 11. Bot protection (Cloudflare Turnstile)

The signup and login pages can show a free Cloudflare Turnstile human check,
and Supabase can refuse sign-up, sign-in and password-reset requests that do
not carry a verified token.

1. Create the widget: sign in to the
   [Cloudflare dashboard](https://dash.cloudflare.com) → **Turnstile → Add
   widget**. Add the domain `kelvinkamauk2-max.github.io` (and `localhost` if
   you test locally), choose mode **Managed**, save, then copy the
   **Site Key** and **Secret Key**.
2. Paste the **Site Key** into `supabase-config.js`:
   `var TURNSTILE_SITE_KEY = "0x4AAAA...";`. This is public by design; commit
   and push. The check now appears on `join.html` and `login.html`.
3. In Supabase → **Authentication → Bot and Abuse Protection** (some projects
   show it under Settings → Authentication), switch on **Enable CAPTCHA
   protection**, choose **Cloudflare Turnstile** and paste the **Secret Key**.
   Save. From then on Supabase rejects signups, sign-ins and password resets
   without a valid token — the pages already send one.
4. Leave `TURNSTILE_SITE_KEY` empty and no check appears (useful before you
   enable the Supabase side; never enable Supabase CAPTCHA before setting the
   site key, or nobody can log in).
5. To try it safely first, Cloudflare publishes always-pass test keys
   (site key `1x00000000000000000000AA`, secret
   `1x0000000000000000000000000000000AA`); the widget shows an orange
   "For testing only" band, so swap in the real keys before launch.

The widget script loads only when a site key is present, so normal browsing
is unaffected.

## 12. Google sign-in (optional)

`login.html` carries a **Sign in with Google** button. Until Google is
enabled in Supabase the button answers with a friendly note; the email and
password form keeps working. To switch it on:

1. Open the [Google Cloud Console](https://console.cloud.google.com), create
   (or pick) a project, then **APIs & Services → OAuth consent screen**:
   choose **External**, set the app name to IronTeal, add your support email
   and save. The default `email` and `profile` scopes are all it needs.
2. **APIs & Services → Credentials → Create credentials → OAuth client ID →
   Web application.** Under **Authorized redirect URIs** add
   `https://YOUR-PROJECT.supabase.co/auth/v1/callback` (for this site:
   `https://cdfxfyfaienxromeokxw.supabase.co/auth/v1/callback`). Save and copy
   the **Client ID** and **Client secret**.
3. In Supabase → **Authentication → Sign In / Providers → Google**, enable the
   provider and paste the Client ID and Client secret. Save. The secret lives
   only in Supabase — never in a repository file.
4. In Supabase → **Authentication → URL Configuration** set the **Site URL**
   to `https://kelvinkamauk2-max.github.io/KELVINN/` and add
   `https://kelvinkamauk2-max.github.io/KELVINN/login.html` under
   **Redirect URLs** (add `http://localhost:8000/login.html` if you test
   locally with `python -m http.server`).
5. People who sign in with Google get an **applicant** account, exactly like
   the signup form: approve them in the board's People tab once their press
   card is on file.

## 13. Deployment notes

- GitHub Pages serves these pages as-is; there is nothing to build.
- Keep `supabase-config.js` filled in your repository. The URL and anon key
  can safely be public.
- Nothing about the daily headline fetching or the auto-written articles
  changes; those keep working independently of the accounts system.
- If you ever rotate the anon key in Supabase (Settings → API → Reset), update
  `supabase-config.js` and push.

## Troubleshooting

- **“Accounts are not configured yet”** – `supabase-config.js` is still empty.
- **Login says “Invalid login credentials”** – wrong password, or the email was
  never confirmed (see step 6).
- **Board page says editors/admin only** – your profile is still `applicant`.
  Run the SQL in step 4, then log out and back in.
- **Story not found on story.html** – the story is not published yet. Drafts
  are private by design.
