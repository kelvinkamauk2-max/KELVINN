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
