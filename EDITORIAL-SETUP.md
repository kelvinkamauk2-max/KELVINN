# Set up the newsroom accounts (about 10 minutes, free)

The signup, login, journalist desk and editorial board are already built into
this site. They need one free backend. This guide walks you through it once.

You will end up with:

- `join.html` – anyone can apply to write. New accounts start as **applicant**.
- `login.html` – email/password sign-in for staff.
- `desk.html` – journalists write drafts and submit them for review.
- `dashboard.html` – **Command centre**: the registration queue for every
  account, plus the pipeline, publishing rhythm, beat coverage and recent
  activity (editors see the newsroom view; only the admin sees registrations).
- `board.html` – editors review, return with notes, and publish. Admins also
  decide who becomes a journalist or editor.
- `story.html` – the public reader for published stories.
- `published.html` – every published story in one searchable, filterable feed.
- `masthead.html` – who runs the newsroom, how it is funded, and the editorial
  standards readers can hold you to.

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
   This adds beats, pitches and portfolio links to applications, a fee column
   on every story and the legacy `payouts` ledger. Migration 9 replaces the
   payout model with publishing fees.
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
10. And `supabase/migration-8-corrections.sql`. It creates the
   `story_updates` table behind the dated corrections and updates notes
   editors can attach to published stories.
11. Finally `supabase/migration-9-publishing-fees.sql`. It adds the fee-paid
   state on stories and the `fee_payments` receipt ledger behind the board's
   Fees tab, marks older published stories as settled, and stops writers from
   zeroing the fee or marking their own story paid.
12. And `supabase/migration-10-scheduling-social.sql`. It adds
   `stories.scheduled_at` (publish later) and the `social_posts` queue behind
   the board's Social tab. Without it the Schedule and Social controls show a
   hint instead of failing silently.
13. Finally `supabase/migration-11-members.sql`. It puts IronTeal behind a
   free account: a new `reader` role, the free `reader_memberships` table, the
   `login_events` sign-in log, and a locked `stories` table where only signed-in
   readers and editorial staff can read published stories. It also creates
   `published_briefs` (headline metadata, never body text) so the daily
   newsletter, thumbnails, social posts and static teaser pages keep working
   with the public key.
14. Finally `supabase/migration-12-office-approvals.sql`. This is the
    approval layer behind the command centre.
    Every profile gets an `account_status` (`pending`, `approved`, `declined`),
    the admin-only `decide_account` function (approve as reader, journalist or
    editor, or decline), and reading access that requires approval. Accounts
    that already exist are marked approved so current readers keep working.
    `set_role` also marks an account approved, so approving someone from the
    board's People tab still works.
    Until this migration is run, the site keeps the old behaviour: the
    registration queue shows a "run the migration" note and accounts open on
    signup.
15. Then `supabase/migration-13-open-readers.sql`. This opens reading to
    everyone instantly: reader accounts are approved and joined as members the
    moment they sign up, and only writer applications still wait for you.
    Reader rows created while approvals were on are approved in the same run.

### The command centre: writer applications wait for you

After running `migration-12-office-approvals.sql` and `migration-13-open-readers.sql`:

1. Open `members.html` on the live site and create an account with the email
   you want to use as editor.
2. In **Supabase → SQL Editor**, run:
   `update public.profiles set role = 'admin' where lower(email) = lower('your@email');`
   (add `, account_status = 'approved'` in the same statement if this is a
   brand-new project; existing rows are grandfathered automatically).
3. Log out, log back in. You land on `dashboard.html`, and the first block is
   **Writer applications**: every pending writer application with name, email,
   role, beat, bio, portfolio link and press card. Approve as journalist or
   editorial board, or decline. A writer cannot be approved as journalist until
   a press card is on file. Every decision is recorded with its date and your
   account. Reader accounts never appear here — they open immediately.

5. **Members** in the dashboard navigation is `members-admin.html`: every
   account with its approval status, every sign-in record, block or unblock,
   role changes and password-reset emails sent on someone's behalf. Changing a
   role there also approves the account; declining happens only in the command
   centre.
   Readers can also request their own reset with “Forgotten your
   password?” on the login page; both routes end on the same screen, where the
   new password is typed twice. Once signed in, every reader has an **Account**
   link (top right) to `account.html`, where they see their access details and
   can change their password by entering the current one first. The admin also
   gets a private **My portfolio** page (`portfolio.html`, linked from the
   dashboard, the account page and admin shortcuts) that gathers every
   newsroom tool, the admin's own published stories, reader and sign-in totals,
   the social queue and the fee ledger — editors and readers never see it.

A new reader signs up at `members.html` and is reading immediately — no
waiting room. Writers apply at `join.html` and land on `pending.html`, where
they can upload their press card; they appear in the command centre's inbox
with the card attached. Nothing on the writing side opens until you approve
them. A declined account is signed out and told to write to you if it was a
mistake.

A **News just in** ticker sits under the masthead on the front page, the signup
page and the newsroom: it scrolls the newest published story together with the
day's top headlines from around the world, each tagged with its topic and
outlet, and refreshes from the database every 45 seconds, so a story published
by the daily run or the schedule appears without anyone reloading the page.
Story cards on the front page are text only.

Known limit: GitHub Pages is static hosting, so `gate.js` is a browser-side
lock. It keeps casual visitors out and the database lock keeps story text out,
but anyone who downloads a page's raw HTML can read that page's own markup.
Story bodies are no longer written into static files — `story.html` fetches
them from Supabase only for signed-in accounts.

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

1. A reader signs up at `members.html` → role **reader**, approved at once,
   reading immediately.
2. A writer applies at `join.html` with a press card → status **pending**. The
   editor opens **dashboard.html → Writer applications** and approves as
   journalist (press card required) or editor, or declines.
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
7. The daily research job also drops one article per beat into the same review
   queue (submitted, byline **IronTeal**). Nothing about it is public until you
   publish it — see section 17.

Admins can promote journalists to **editor** (they can then review and
publish). Only admins can change roles. Approving anyone from the board's
People tab also marks their account approved (the approval decision); declining
happens only in the command centre's registration queue.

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

## 6. Publishing fees

- Accredited contributors pay IronTeal to publish: a flat **USD 25** per
  accepted story (`stories.fee_cents`, 2500 cents). The fee is owed to the
  newsroom, not paid to the writer.
- The contributor program is described publicly at `write.html`; applicants
  sign up at `join.html` with a beat, bio, pitch and portfolio link.
- Approve a story as usual. When the fee arrives by M-Pesa, PayPal or bank
  transfer, open **board.html → Review queue**, tick **Publishing fee
  received**, pick the method and click **Publish**. The story goes live as
  paid. Publishing without the tick asks for confirmation and leaves the fee
  outstanding, visible in **board.html → Fees**.
- To record a fee later, use **Record fee received** in the board's Fees tab or
  on the story in the Published tab. That calls `record_fee_payment`, writes a
  `fee_payments` row and marks the story paid in one step.
- Writers see stories published, fees paid and fees due in `desk.html`.
  They cannot change the fee amount or mark their own story paid.
- The old `payouts` table is retired and kept only for history.
- To change the rate, run
  `alter table public.stories alter column fee_cents set default <cents>;`
  and update the `new.fee_cents := 2500;` line in
  `migration-9-publishing-fees.sql` (or re-run that function) plus the prices
  on `write.html`, `join.html`, the outreach kits and `og/write-card.html`.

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
  author page to `contributors/<id>.html`, and rebuilds `sitemap.xml`. The
  public RSS feed is retired — no feed file is published.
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
- **Email subscribers.** The homepage, the digest page and `published.html`
  carry a "Get this digest by email" form; all of them save addresses to
  `newsletter_subscribers` (needs the migration-6 SQL from step 2). The daily
  job then runs `scripts/send-newsletter.py`, which emails the digest through
  [Resend](https://resend.com) to every subscriber with a personal
  unsubscribe link. **Step-by-step activation, including testing with your own
  email before you own a domain: `NEWSLETTER-SETUP.md`.** In short: set three
  repository secrets — `SUPABASE_SERVICE_KEY` (Supabase → Settings → API →
  `service_role` key — a secret here, never in any file), `RESEND_API_KEY`,
  and `NEWSLETTER_FROM` (e.g. `IronTeal Daily <digest@yourdomain.com>`; Resend
  only delivers once that sender is verified in your Resend account).
  Each run also saves a dated copy (`newsletter/YYYY-MM-DD.html`); the newest
  past editions appear under **Past editions** on the digest page and in the
  sitemap, so old editions stay readable and crawlable.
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
5. People who sign in with Google become readers with instant access, the same
   as the signup form. Writer applications still use `join.html` and wait in the
   command centre until you approve them (journalist needs a press card on file).

## 13. Scheduled publishing

Approved stories can go live at a chosen time instead of only when you click
Publish.

1. Run `supabase/migration-10-scheduling-social.sql` once (step 2 above).
2. In **board.html → Review queue**, an approved story shows **Schedule
   publish**. Pick a date and local time, click **Save schedule**; **Clear**
   removes it. The card shows the scheduled time.
3. `.github/workflows/scheduled.yml` runs every 15 minutes. It calls
   `scripts/publish-scheduled.py`, which publishes approved stories whose
   `scheduled_at` has passed (using `SUPABASE_SERVICE_KEY`), and
   `scripts/post-social.py` (next section).
4. GitHub's cron is best-effort: a slot can start a few minutes late, so treat
   the time as "about then", not to the second. You can always publish by hand
   from the board. Writers see the scheduled time on their desk, and the
   dashboard counts scheduled stories under "Ready to publish".
5. To run it once immediately: **Actions → Publish scheduled stories → Run
   workflow**. Without the service key secret the job prints a note and skips,
   so nothing breaks.

## 14. Social queue (Telegram auto-posting, others by hand)

The board's **Social** tab drafts a post once and tracks it to send.

1. **Telegram** items marked `queued` and due are posted automatically by
   `scripts/post-social.py` every 15 minutes, using the `TELEGRAM_BOT_TOKEN` and
   `TELEGRAM_CHAT_ID` secrets from section 10. Each attempt updates the row to
   `sent` (with time), or `failed` with the error; **Retry** puts it back in the
   queue.
2. **X, Facebook, WhatsApp, LinkedIn** are not posted automatically. The board
   shows a share button per channel that opens the network's own composer with
   the text and story link pre-filled; you post under your own account, then
   click **Mark sent**.
3. Link an item to a published story (dropdown) to attach
   `story.html?id=…` automatically, or leave it custom.
4. Leave **Post at** empty to queue immediately. Only admins can delete items;
   editors and admins can add and update.

## 15. Privacy-friendly analytics (optional, free)

Traffic numbers without cookies or personal data, using
[GoatCounter](https://www.goatcounter.com).

1. Sign up and create a site; pick a code such as `ironteal`.
2. Open `analytics.js` and set `var GOATCOUNTER_CODE = "ironteal";`.
3. Commit and push. Every public page already loads the script; views appear
   in your GoatCounter dashboard within a minute.
4. Leave the code empty to load nothing. The script also refuses codes with
   unusual characters, so a typo cannot inject markup.

## 16. Local newsroom console (Flask, optional)

`newsroom-console/` (a sibling folder of this site, not published) is a
staff-only desktop console: table editing for stories, people, subscribers and
fees, a publish-due button, a subscriber CSV export and a test-email form.
It runs only on your own computer, on a local address the app prints (usually
`http://127.0.0.1:8088`; it skips ports another program is using).

1. Create a Python virtual environment and install requirements:
   `cd newsroom-console`, `python -m venv .venv`,
   `.venv/Scripts/python -m pip install -r requirements.txt`.
2. Copy `.env.example` to `.env` and fill it: `DATABASE_URL` (Supabase →
   **Project Settings → Database → Connection string → Session pooler**;
   replace the leading `postgresql://` if your client insists),
   `SECRET_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optionally
   `RESEND_API_KEY` + `NEWSLETTER_FROM` for the test-email form.
3. On Windows just double-click `Run-Console.bat`; it sets up the environment,
   installs the packages and opens the browser. Or run
   `.venv/Scripts/python app.py` and open the address it prints. The console
   reads the live schema,
   so it keeps working before and after migrations 7–10; its dashboard lists
   any migrations still to run.
4. `.env` holds database and API credentials. It is gitignored — never commit
   it, never paste its contents into chat.
5. Offline check: `.venv/Scripts/python smoke_test.py` builds a temporary
   SQLite copy, exercises login, CSRF, every view, publish-due and the email
   form, then removes it. All checks should print PASS.

## 16b. Staff two-factor sign-in (TOTP)

Staff accounts (journalist, editor, admin) can add an authenticator app — the
useful half of a Flask `pyotp` setup, with no server. Readers are unaffected.

1. Sign in as staff and open **Dashboard → Security** (or `security.html`).
2. Click **Set up authenticator**, scan the QR code in Google Authenticator,
   Microsoft Authenticator or 1Password (or type the key shown), then enter the
   6-digit code to switch it on.
3. From then on every new sign-in asks for a code: after the password (or Google
   sign-in) the site opens `mfa.html`, and any staff page you reach without a
   verified code sends you there too.
4. Lost the phone? In Supabase → **Authentication → Users**, open your account
   and remove the TOTP factor, then sign in with the password and enrol again.
5. No SQL migration or dashboard toggle is needed; the factors live in Supabase
   Auth. The per-project attempt limits are under **Authentication → Rate Limits**.

## 17. Daily research articles (auto-published)

At **03:30 UTC (06:30 in Nairobi)**, `research-kit/daily_desk.py` reads the
freshly refreshed `news.json`, takes the freshest unused headline for every
beat, researches it, writes a news article, and inserts it into the `stories`
table with byline **IronTeal**. The daily desk step in
`.github/workflows/daily-news.yml` runs it with `--auto-publish`, so every
prose draft is published immediately (status **published**, `published_at`
set), gets a cover from `fetch-covers` and a static page from `export-stories`
in the same run, and flows into the digest and social distribution.

1. Beats are **World, Business, Technology, Health, Football, Music and
   Arts** — up to seven articles a day, one per category. To cover fewer, add
   `--beats "World,Business,Technology,Health"` to the daily desk step in
   `.github/workflows/daily-news.yml` (or edit `DEFAULT_BEATS` in
   `research-kit/daily_desk.py`). Remove `--auto-publish` from that step to go
   back to review-first: drafts then land in **Board → Queue** as submitted
   and wait for you to press Publish.
2. Each article is formatted as a news story: headline, dek, paragraphs and
   subheads. The writer's inline `[n]` citations and the research source list
   are stripped from the story body and remain in the Markdown draft in
   `research-kit/articles/`, which is what you check names and numbers against.
3. Activate it once: in GitHub → **Settings → Secrets and variables → Actions
   → New repository secret**, add `SUPABASE_SERVICE_KEY` with the project's
   **service_role** key (Supabase → **Project Settings → API**). The digest
   email uses the same secret. Never put the key in a file or paste it in chat.
   Without it the drafts are still written and committed, just not queued or
   published.
4. The writer calls any OpenAI-compatible chat API, chosen by three GitHub
   repository secrets: `OPENAI_API_KEY`, `OPENAI_BASE_URL` and `OPENAI_MODEL`.
   If the model is unreachable or out of quota, the fallback output is a bullet
   list, so those drafts are kept in `articles/` but deliberately **not**
   published or queued; the workflow run turns red.

   **Free option (no card): Google Gemini.** Sign in at
   <https://aistudio.google.com/apikey> and press **Create API key** (the free
   tier needs no payment details). Then in GitHub → **Settings → Secrets and
   variables → Actions** set:
   - `OPENAI_API_KEY` → the new Gemini key (replaces the old OpenAI key)
   - `OPENAI_BASE_URL` → `https://generativelanguage.googleapis.com/v1beta/openai/`
   - `OPENAI_MODEL` → `gemini-flash-latest`

   `gemini-flash-latest` follows Google's current stable Flash model, so it
   keeps working when older model names are retired. Paste keys only into that
   GitHub secrets page, never into a file or chat.

   Google's free tier is metered per model: Flash allows only about 20
   requests a day, while Flash-Lite allows about 500. The desk therefore sends
   only the article-writing call to `OPENAI_MODEL` (7 calls a day) and the
   helper calls (search queries, fact-check) to a lighter model, and if Flash
   runs out of quota it switches to that lighter model for the rest of the run.
   With the Gemini endpoint those defaults are automatic
   (`gemini-flash-lite-latest`); override them with the optional
   `OPENAI_AUX_MODEL` and `OPENAI_FALLBACK_MODEL` secrets. Daily quotas reset
   at midnight Pacific time (08:00 UTC), and any beat that still cannot be
   written is held back as a bullet draft, never published.
   Other free OpenAI-compatible providers work the same way by changing those
   three secrets: **Groq** (`https://api.groq.com/openai/v1`, key from
   console.groq.com/keys, model `llama-3.3-70b-versatile`) or **OpenRouter**
   (`https://openrouter.ai/api/v1`, key from openrouter.ai/keys, a model id
   ending in `:free`). Free tiers meter requests per minute/day; the desk
   retries 429/5xx errors with backoff, and any beat whose draft still falls
   back is held back rather than published. Run **Actions → Test the writing
   model** after changing secrets — if `OPENAI_MODEL` is unknown it prints the
   model ids your key can use. Paid OpenAI billing still works by clearing
   `OPENAI_BASE_URL` and setting `OPENAI_MODEL` to `gpt-4o-mini`.
5. To test today, open the repo's **Actions → Update news daily → Run
   workflow**. Without the secret the desk logs a note and skips publishing.
6. Review what went live: **Dashboard → Board → Published** lists every
   published story with its beat; use **Unpublish** (or **Return**) if an
   auto-published article needs pulling, and edit or re-run as needed.
7. On publish it appears at once in **published.html**, the newsroom's "From
   our newsroom" strip and `story.html?id=...`. The static teaser page,
   contributor page and sitemap entry are written by the next daily run.
8. Re-runs do not duplicate: the submitter skips any article whose title is
   already in `stories`, and `research-kit/desk_seen.json` stops the desk from
   reusing the same headline on later days.

The drafts themselves stay in `research-kit/articles/` for the record; they are
no longer merged into `news.json` automatically.

## 18. Deployment notes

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
- **The site keeps opening `pending.html`** – the account is a writer
  application still waiting for a decision. Sign in as the admin, open the
  dashboard's writer applications queue and approve it. Reader accounts never
  wait. If the approval migrations have not been run, the queue shows a note
  and every account opens immediately.
- **"This applicant has not uploaded a press card yet"** – approve them from
  the command centre once the card appears, or approve as reader/editor instead.
- **Story not found on story.html** – the story is not published yet. Drafts
  are private by design.
