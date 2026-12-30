# IronTeal Founder’s Birthday Special — 1 January 2027

## Editorial lockup
- **THE MAN. THE MILESTONE. THE VISION.**
- **HAPPY BIRTHDAY, KELVIN KAMAU**
- Kelvin Kamau — Founder & Publisher of IronTeal.
- **STILL STANDING. STILL BELIEVING. STILL BUILDING.**
- A New Year. A New Age. A Founder’s Birthday Special.
- 01 January 2027 · Nairobi, Kenya.

## Release window
The one-time feature is intended to become visible at **31 December 2026, 11:45 PM Africa/Nairobi** (20:45 UTC), and remain in campaign mode until **02 January 2027, 12:00 AM Africa/Nairobi** (01 January 21:00 UTC). The browser gate uses UTC instants so the date is not dependent on each visitor's local timezone.

A GitHub scheduled workflow is deliberately not added here. The existing `.github/workflows/publish-story.yml` publishes immediately, and the daily-news workflow performs newsletter delivery and distribution. Neither is safe to repurpose for this birthday feature.

## Isolation and safeguards
- No changes to Supabase, stories, subscriber records, private messages, member data, or the existing newsroom publishing queue.
- No changes to `.github/workflows/daily-news.yml`, its 06:30 Nairobi schedule, newsletter sending, social distribution, or existing publish workflows.
- The birthday spotlight is a separate editorial feature, never labelled as breaking news.
- The Living Globe founder marker is a distinct founder spotlight at Nairobi city-level, not a news-incident pin.
- No generated or substitute portrait is used. The founder's authentic portrait remains pending.
- The feature is a branch-only proposal. It must not be merged, deployed, published, or scheduled without a separate explicit approval.
- The Living Globe birthday-wishes link points to the existing public discussion area; it does not create test posts or touch private messaging.

## Files
- `founder-birthday.html`: standalone editorial feature page and preview layout.
- `founder-birthday.css`: isolated teal-and-gold visual system.
- `founder-birthday.js`: Nairobi-time release gate. A preview query is accepted only on non-production hosts.
- Homepage and Living Globe integration are additive and should be reviewed independently.

## Before release
1. Replace the generic social image with the approved premium cover after the founder supplies an authentic portrait (or confirms a no-portrait typographic cover).
2. Reconcile the article body against the approved Notion working copy; this branch draft is a working editorial rendering, not a final copy approval.
3. Confirm the birthday feature URL and community-wishes destination.
4. Test homepage and Living Globe on desktop/mobile, including the separate founder marker.
5. Confirm no collision with genuine breaking-news placement.
6. Obtain explicit approval before merge, Cloudflare deployment, publication, or any scheduled release action.
