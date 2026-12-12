# Switch on the daily email digest (about 15 minutes, free tier)

The digest page, the signup forms and the sending script are already built.
This guide turns them on. You need no domain to test: Resend's shared test
sender delivers to **your own Resend account email** only, which is exactly
enough to prove the whole chain works before you buy a domain.

What you will end up with:

- Visitors subscribe from `newsletter.html`, the homepage, `newsletter/`,
  `reader.html` or any story page; all of them write to the same private
  `newsletter_subscribers` table through one shared `subscribe.js` box.
- Every daily run of **Update news daily** renders IronTeal Daily and emails it
  to every subscriber through Resend, each with a one-click unsubscribe link.
- Subscribers who picked beats on `reader.html` get those beats moved to the
  top of the headline list; everyone else gets the general edition.
- `newsletter/last-send.json` records the date, so a second manual run the same
  day sends nothing (`--force` overrides).

## 1. Put your own email on the list

1. Open the live site and subscribe with your own email from the homepage box
   (or `newsletter/`). Confirm it appears in Supabase → **Table Editor →
   `newsletter_subscribers`**. If the table does not exist, run
   `supabase/migration-6-newsletter.sql` first (see EDITORIAL-SETUP.md step 2).

## 2. Create the Resend sender

1. Sign up at <https://resend.com> with the same email you subscribed with.
2. Open **API Keys → Create API Key**. Name it `ironteal-daily`, permission
   **Sending access**, and copy the key (starts with `re_`). It is shown once;
   keep it in a password manager, never in a file in the repository.
3. Leave the sender as the shared test address
   `IronTeal Daily <onboarding@resend.dev>` for now. On the free test sender,
   Resend only delivers to the email address that owns the Resend account —
   enough for your own test.

## 3. Add three repository secrets

In GitHub open the repository → **Settings → Secrets and variables → Actions →
New repository secret**. Add exactly these three:

| Name | Value |
| --- | --- |
| `SUPABASE_SERVICE_KEY` | Supabase → Project Settings → API → **service_role** key |
| `RESEND_API_KEY` | the `re_…` key from step 2 |
| `NEWSLETTER_FROM` | `IronTeal Daily <onboarding@resend.dev>` |

The `service_role` key can read the private subscriber list; it must live only
in this secret. Never paste it into `settings.js`, `supabase-config.js`, a
console `.env` you commit, or this chat.

## 4. Send the first digest

1. GitHub → **Actions → Update news daily → Run workflow** (main branch).
2. Open the finished run and the **Send the email digest** step. Success looks
   like:
   `send-newsletter: 1 sent, 0 failed, 1 subscribers`
3. Check your inbox (and spam). The email has the masthead, today's headlines,
   your latest published stories and an unsubscribe link.
4. Click unsubscribe once to prove it works, then re-subscribe for the real
   list. The unsubscribe link calls the `unsubscribe_newsletter` function from
   migration 6.

If the step prints `not all set; nothing sent`, one of the three secrets is
missing or misnamed. If it prints a Resend `403`, the sender address is not
verified yet — see the next step.

## 5. Verify a domain to reach every reader

The shared `onboarding@resend.dev` sender only delivers to your own account
email. To email everybody:

1. In Resend open **Domains → Add Domain** and enter a domain you own.
2. Add the DNS records Resend shows (SPF, DKIM, and DMARC if offered) at your
   registrar. Wait for Resend to show **Verified**.
3. Change the `NEWSLETTER_FROM` secret to an address on that domain, e.g.
   `IronTeal Daily <digest@yourdomain.com>`.
4. Run the workflow again. Delivery now works for any subscriber.

## Useful details

- The script sends at most `NEWSLETTER_MAX_SENDS` emails per run (default 100)
  and skips silently when secrets are absent, so the workflow never fails.
- Re-running the same day is a no-op unless you add `--force` when running
  `python scripts/send-newsletter.py` locally.
- The subscriber list is private by design: the public anon key can insert a
  row but cannot read the table.
- Locally, in Git Bash:
  `SUPABASE_SERVICE_KEY=… RESEND_API_KEY=… NEWSLETTER_FROM="IronTeal Daily <onboarding@resend.dev>" python scripts/send-newsletter.py --force`
  (needs `pip install httpx`).
- The same renderer powers `newsletter/index.html`; to preview the page alone
  run `python scripts/build-newsletter.py`.
- Personalisation reads `reader_memberships.interests` (migration 14) with the
  service key. If that migration has not been run, the query is skipped and
  every subscriber gets the general digest — nothing fails.
