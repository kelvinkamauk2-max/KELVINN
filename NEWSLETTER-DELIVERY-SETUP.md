# Newsletter delivery setup

The Newsletter Studio is intentionally separate from the daily newsroom publishing workflows. It does not send automatically on a schedule. An administrator prepares an audience snapshot and manually releases each batch.

## 1. Configure Resend

1. Create or sign in to a Resend account.
2. Verify a sending domain and complete the SPF/DKIM DNS steps Resend provides.
3. Create a sending API key.
4. In Supabase Dashboard → Project Settings → Edge Functions → Secrets, add:
   - `RESEND_API_KEY`: the Resend sending API key.
   - `NEWSLETTER_FROM_EMAIL`: an address on the verified domain, for example `news@your-verified-domain.example`.
   - `NEWSLETTER_FROM_NAME`: `IronTeal` (optional; defaults to IronTeal).
   - `RESEND_WEBHOOK_SECRET`: add this after creating the webhook below.

Never put these values in `supabase-config.js`, browser JavaScript, GitHub source files or chat messages.

## 2. Register the Resend webhook

Create a webhook in the Resend dashboard with this endpoint:

`https://cdfxfyfaienxromeokxw.supabase.co/functions/v1/newsletter-webhook`

Subscribe to:
- `email.sent`
- `email.delivered`
- `email.bounced`
- `email.complained`
- `email.opened`
- `email.clicked`
- `email.delivery_delayed`

Copy the webhook signing secret (starts with `whsec_`) into Supabase Edge Function secrets as `RESEND_WEBHOOK_SECRET`. The endpoint verifies the Svix signature and timestamp before recording events.

## 3. First send checklist

- Sign in to the IronTeal admin account.
- Open Revenue Hub → Newsletter Studio.
- Confirm the existing signup record and any imported addresses have explicit permission to receive newsletters.
- Add or import only opted-in contacts, recording the consent source.
- Create a segment and review its eligible subscriber count.
- Compose a campaign and prepare its recipient snapshot.
- Send a small first batch, check Resend logs and webhook events, then continue with the next batch.

Unsubscribe, bounce and complaint events suppress those addresses from future audience snapshots. Every message includes a one-click unsubscribe link and List-Unsubscribe headers.

## 4. Operational limits

- Each manual release processes up to 25 recipients. Use **Send next batch** until the campaign is complete.
- Resend idempotency keys protect retries from duplicate sends when a request succeeds but a response is interrupted.
- Scheduled timestamps are stored and future-dated campaigns are blocked from manual release until the scheduled time. A separate scheduler is not installed.
- Open and click counts are unique recipient counts; email privacy proxies and image blocking mean open rates are directional rather than exact.
- No daily news workflow, publication schedule or story record is used by this feature.


## 5. No-domain sending option: Benchmark Email

Benchmark documents shared-domain sending for accounts that cannot authenticate a private domain. Messages use a Benchmark-managed sender domain (for example, an address ending in `benchmarksend.com`), not `@ironteal.pages.dev`. The account email must be verified and shared-domain sending activated. Shared-domain accounts have lower monthly sending limits than private-domain accounts; check your live plan limits before importing contacts.

IronTeal continues to keep bulk sending paused. The current provider selection is a readiness recommendation, not a live API connection. Benchmark supports test emails to up to five verified addresses inside its own account. Use that test-send workflow to check inbox rendering, links and the provider-managed unsubscribe footer before any release. A direct API sender integration requires a Benchmark API token stored only as a Supabase Edge Function secret; never paste it into this site or commit it to GitHub.

Official references:
- Shared-domain sending: https://help.benchmarkemail.com/hc/en-us/articles/58961479773723-Domain-Verification
- Test email restrictions and workflow: https://help.benchmarkemail.com/hc/en-us/articles/58961506822171-Test-Email-and-Preview-Options
- API documentation: https://developer.benchmarkemail.com/


## 6. Benchmark API connection and safe contact synchronisation

The Benchmark integration is a server-side Supabase Edge Function. Create a scoped API key in Benchmark Settings → API Keys. Use the least privilege required for the current contact sync: `contacts:read` and `contacts:write`. The API key is shown only once. The account's API base URL is shown on the same API Keys page and is region/cluster-specific.

Add these as Supabase Edge Function secrets (never in browser JavaScript, GitHub files, or chat):
- `BENCHMARK_API_KEY`: the scoped API key.
- `BENCHMARK_API_BASE_URL`: the exact HTTPS base URL shown in your Benchmark account.
- `BENCHMARK_CONTACT_STRUCTURE_ID`: the contact structure ID returned by the Benchmark API.
- `BENCHMARK_LIST_ID`: the target list ID created/selected in Benchmark.

The Newsletter Studio's **Check Benchmark connection** button verifies the API key, contact structure and target list. **Sync eligible subscribers** adds up to 25 contacts per click after checking for duplicates. It sends only records with subscribed status, a consent timestamp, a non-empty consent source and an unsubscribe token. Existing contacts are not overwritten or reactivated. **Sync unsubscribes** marks matching active Benchmark contacts as Inactive/Unsubscribe. Benchmark deliberately prevents inactive contacts from being reactivated through its API.

The API key must include `User-Agent` and `X-API-Key` headers on each request. The function enforces administrator authentication, validates the configured HTTPS Benchmark host, and keeps the key on the server. It does not send email. Campaign creation/configuration and report sync are future steps; final design, test sending, scheduling and actual delivery remain in Benchmark's web app.

Official API documentation: https://developers.benchmarkemail.io/introduction
