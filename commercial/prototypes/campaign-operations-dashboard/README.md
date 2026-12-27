# IronTeal Campaign Operations — Offline Prototype

**Status:** local mock-data prototype only. It is not connected to production.

## Run

Open `index.html` directly in a modern browser. It is self-contained: no build tools, package installation, credentials, internet access or local server are required.

## Demonstration

- Starts with one fictional confirmed sponsorship and three deliverables.
- Tracks campaign lifecycle from booking confirmation to report review.
- Requires separate advertiser and editorial approval evidence for each item.
- Blocks production until commercial confirmation and both approvals exist.
- Requires HTTPS URL and evidence reference to record delivery.
- Requires explicit confirmation that the full seven-day display window elapsed.
- Accepts measurements only after delivery, with a non-negative value, source and date.
- Shows “Not measured for this campaign” when a metric is absent.
- Generates a Markdown report preview and a local download. It never sends the report.

## Test

From the repository root:

```powershell
node tests/campaign-dashboard-prototype.cjs
```

## Isolation

No external scripts, styles, fonts, API requests, Supabase client, analytics SDK, email provider, payment provider, localStorage, sessionStorage, IndexedDB, cookies or service worker. State is held in memory and resets on refresh. The report download is created locally in the browser. All advertiser, booking, approval and evidence references are fictional demo values.

This prototype does not modify the live Revenue Hub, website, advertiser CRM, subscribers, Supabase, publishing workflows, Cloudflare or the 6:30 AM Africa/Nairobi publishing schedule. Production integration requires a separate security review and explicit approval.
