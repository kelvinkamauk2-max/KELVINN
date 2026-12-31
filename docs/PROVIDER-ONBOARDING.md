# Live Data Provider Onboarding — IronTeal

**Status:** procurement preparation only. No vendor has been contacted, no subscription has been purchased, and no credentials have been added.

## Non-negotiable architecture and production safeguards

- Keep the Live Data Desk as an optional, read-only module.
- Keep provider credentials in server-side Supabase Edge Function secrets. Never place them in browser JavaScript, HTML, Git history, or public config.
- Provider outages, quota exhaustion, stale data, or invalid responses must fail closed for that module only.
- Show provider, market/competition, observation timestamp, timezone, reporting period, and live/delayed/end-of-day status.
- Never synthesize prices, exchange rates, standings, scores, music rankings, or vacancies.
- Do not auto-publish external feeds into the editorial queue or Special Features.
- No schema migrations or writes to existing subscriber, account, editorial, newsletter, or revenue data.
- Do not change the daily 6:30 AM Africa/Nairobi publishing workflow.
- Keep PR #227 and its release plan separate.

## 1. NSE equities and indices — real-time public display

### Preferred procurement order

1. **Ask the Nairobi Securities Exchange directly** for its media/website API or live data package. An official NSE representative has publicly described API access for developers and real-time/end-of-day data access; request the current commercial offer and written terms directly from the exchange.
2. **Request a parallel quote from ICE Data Services** for NSE Level 1 streaming equities and indices. ICE's catalogue lists real-time, delayed and end-of-day quality and the ICE Consolidated Feed.
3. **Ask Synergy Systems / myStocks** whether it offers a separate public website redistribution licence and API/managed proxy suitable for a news publisher. Do not treat a personal or corporate terminal subscription as permission to republish.

### Required written answers from each vendor

- Is the product genuinely real-time, and what is the typical/maximum latency?
- Does the package include all NSE listed equities, NASI, NSE 20, NSE 25, sector indices and market statistics?
- Are bid, ask, last trade, percentage change, volume, turnover, market capitalisation, trading status and historical bars included?
- Is a REST snapshot API available, a streaming API, or both? Provide API/SDK documentation, sample payloads, sandbox and connectivity requirements.
- Does the licence expressly allow public display on https://ironteal.pages.dev/ to anonymous visitors worldwide?
- Are caching, polling, historical charting, mobile display, screenshots, social sharing and derived calculations permitted?
- Are attribution, delayed-display, end-user, page-view, instrument-count or redistribution fees applicable?
- Is there a setup fee, monthly minimum, annual commitment, VAT, currency conversion, or minimum contract term?
- What are uptime/support commitments, rate limits, outage notices and data correction policies?
- What happens to stored historical observations and displayed data after termination?

### Required launch conditions

Do not enable the real-time badge or public feed until the contract explicitly grants public website display/redistribution, the vendor approves IronTeal's use case, and the production adapter has been tested against a sandbox. The site must display vendor observation time, not merely request time.

### RFQ email draft — send only after editorial/business approval

**Subject:** Request for quotation — licensed real-time NSE market data for IronTeal digital newsroom

Hello Data Services Team,

IronTeal is an independent digital newsroom serving readers in Kenya and internationally. We are evaluating a licensed real-time NSE data feed for a public markets section on our website, https://ironteal.pages.dev/.

Please share your current media/digital-publisher package and a quotation for public website display of NSE equities and indices. We are interested in NASI, NSE 20, NSE 25, listed-company last prices, percentage changes, volume, turnover, market capitalisation, market status and historical daily observations. Please indicate whether bid/ask data and market breadth/gainers/losers are included.

Kindly confirm:
1. Real-time latency and available instruments/indices.
2. API or streaming interface, documentation, sample payloads and sandbox access.
3. Explicit public display and redistribution rights for an anonymous, worldwide website audience.
4. Permitted caching, polling, historical charts and derived market summaries.
5. Full pricing, taxes, setup fees, minimum term, rate limits and support/SLA.
6. Attribution wording and any restrictions on mobile, social sharing or screenshots.

We will keep credentials server-side and clearly label provider, observation timestamp and market-data status. We will not redistribute raw feeds or use the data for trading execution.

Please advise the next steps and the appropriate contact for a publisher quotation.

Kind regards,  
IronTeal Editorial / Product Team

## 2. Football data

**Candidate:** football-data.org. Its current public pricing page lists Free (€0, 12 competitions, delayed scores), Free w/ Livescores (€12/month, 12 competitions), Standard (€49/month, 30 competitions) and higher tiers. The pricing page and API policy page currently describe different Standard request limits; obtain written confirmation before selecting a tier.

Before paying:
- Verify exact competition IDs and current-season coverage for Premier League, La Liga, Bundesliga, Serie A, Ligue 1, Eredivisie, Primeira Liga, UEFA Champions League/Europa League, CAF competitions, AFCON, World Cup and MLS.
- Confirm live-score coverage, standings, fixtures, results, scorers, assists, team/player profiles, historical seasons and update frequency per competition.
- Confirm commercial website use, attribution wording, caching, logo/crest rights and whether any data points require a higher tier.
- Confirm the API request quota and whether it is sufficient for server-side caching and a public audience.

The site must show the source attribution required by the provider. Do not imply that a competition is covered until its entitlement and API response have been verified.

## 3. Foreign exchange

Use the Central Bank of Kenya as the authoritative source for its published daily KES reference rates. These are daily weighted averages of registered interbank spot trades, not guaranteed retail bank or forex-bureau rates.

For EUR/USD, GBP/USD, USD/JPY, USD/CNY, USD/UGX, USD/TZS and USD/ZAR, select a licensed FX provider that grants public website display. Confirm timestamp, market convention, weekend/holiday behaviour, rate type (mid/bid/ask), API quotas, attribution and redistribution rights. Do not combine a CBK daily KES reference rate with live global quotes without labelling their different timestamps and methodologies.

## 4. Fashion, music, technology, world, tourism and jobs feeds

For every source, obtain permission/terms for feed use and link-through. Store a strict hostname allowlist. Keep publisher title, original URL, published timestamp, author where supplied and source attribution. RSS is for editorial discovery, not automatic republishing.

- **Fashion:** mix licensed/approved publisher feeds, African/Kenyan designer announcements, runway/event sources and original IronTeal reporting. Avoid scraping paywalled or image-protected content.
- **Music:** separate release/news feeds from chart rankings. Billboard/Spotify/Apple/African charts require their own approved source or licence; never infer a ranking from article volume.
- **Technology/world/tourism:** approved publisher, institution, company newsroom and official tourism feeds; show original source and date.
- **Jobs:** use employer/official job-board feeds or direct employer listings. Only label an item a vacancy if employer, role, location, deadline and original application URL are present. Expired listings must be removed or marked closed.

## 5. Implementation checklist after contracts are approved

- [ ] Obtain signed licence / written public-display permission for each data category.
- [ ] Confirm exact API documentation, credentials, rate limits, attribution and retention rules.
- [ ] Add secrets only to the dedicated Supabase project/function configuration after explicit approval.
- [ ] Implement isolated vendor adapter(s); do not make provider APIs callable from the browser.
- [ ] Add schema validation, request timeout, cache, quota guard, stale-data handling and provider health status.
- [ ] Test normal, empty, malformed, delayed, stale, rate-limited and outage responses.
- [ ] Verify displayed timestamps/timezones, attribution, live/delayed/EOD labels and mobile layout.
- [ ] Run regression checks proving newsroom, editorial review, newsletter, subscribers, revenue tools and scheduled publishing are unchanged.
- [ ] Obtain explicit approval before merging/deploying to production.

## References checked (30 December 2026)

- ICE NSE product catalogue: https://developer.ice.com/fixed-income-data-services/catalog/nairobi-securities-exchange-nse
- ICE Consolidated Feed API capabilities: https://developer.theice.com/hc/en-us/articles/200717514-About-the-Consolidated-Feed-API
- Nairobi Securities Exchange: https://www.nse.co.ke/
- football-data.org pricing: https://www.football-data.org/pricing
- football-data.org API policies: https://docs.football-data.org/general/v4/policies.html
- football-data.org attribution FAQ: https://www.football-data.org/documentation/faq
- CBK: https://www.centralbank.go.ke/
- Synergy Systems / myStocks: https://live.mystocks.co.ke/

**Important:** This document is an internal procurement checklist and an unsent draft, not a vendor offer, legal opinion, signed licence, or purchase approval.
