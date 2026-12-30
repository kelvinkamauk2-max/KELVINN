# IronTeal modular live-data desk

Additive, independent data modules using static HTML/JavaScript and a public Supabase Edge Function gateway. No database migration is needed. The gateway does not write to the newsroom, article store, newsletter, subscriber data or publishing queue and has no service-role access.

## Modules
Markets (NSE and FX), sports (football standings, fixtures/results and top scorers), fashion, music, technology, world, tourism and jobs. Kenya links to the existing Kenya Desk. Special Features has its own editorial destination and is never auto-published from feeds.

## Deployment
After reviewing and merging this PR, deploy only the new function: `supabase functions deploy live-data --no-verify-jwt`. It is a public-read endpoint, limited to the IronTeal production origin, with provider credentials kept in Supabase Edge Function secrets. No other function or database object needs changing.

## Required secrets
- `NSE_MARKET_DATA_URL`: HTTPS endpoint from the contracted licensed NSE provider.
- `NSE_MARKET_DATA_API_KEY`: credential; adapter currently sends Bearer authorization.
- `NSE_MARKET_DATA_PROVIDER`: provider name displayed to readers.
- `CBK_FX_DATA_URL`: optional HTTPS JSON adapter/proxy that reads the official CBK daily rates and returns `{fx:[{pair,rate,change}]}` or `{rates:[...]}` with source, as-of date and reporting period. The current gateway expects normalized JSON; it does not scrape CBK HTML or call its undocumented WordPress AJAX interface directly.
- `FOOTBALL_DATA_API_TOKEN`: football-data.org token; verify plan access for each competition.
- `LIVE_EDITORIAL_FEEDS_JSON`: JSON array of approved sources, e.g. `[{"module":"fashion","source":"Publisher","url":"https://publisher.example/rss"},{"module":"music","source":"Publisher","url":"https://publisher.example/feed.xml"}]`.
- `LIVE_FEED_ALLOWED_HOSTS`: comma-separated exact hostnames for approved RSS publishers. Redirects are rejected.

## NSE provider response contract
The gateway expects a vendor-specific HTTPS JSON adapter that maps the contracted market feed into the schema below. A raw ICE streaming socket/feed is not itself an HTTP JSON endpoint; if the selected product requires a streaming client, that connector must be implemented as a separate isolated ingestion component before this function can consume it. The public page polls the adapter every 15 seconds and the gateway applies a 15-second market cache, so always display the vendor observation timestamp and do not promise tick-by-tick updates.
The vendor endpoint must return JSON directly or inside `data`: `{"source":"Licensed provider","as_of":"ISO-8601 timestamp","delayed":false,"reporting_period":"Intraday","data":{"indices":[{"name":"NSE 20 Share Index","value":0,"change":0,"change_percent":0}],"securities":[{"symbol":"ABC","name":"Example PLC","price":0,"change_percent":0,"volume":0,"turnover":0,"market_cap":0}],"gainers":[{"symbol":"ABC","name":"Example PLC","price":0,"change_percent":0,"volume":0}],"losers":[],"movers":[],"history":[{"date":"2026-12-01","close":100}],"fx":[{"pair":"USD/KES","rate":0,"change":0}]}}`. These numbers are schema placeholders, not prices. Confirm units, timestamp, trading status, live/delayed label, attribution and public redistribution rights before enabling the feed. CBK reference rates are daily weighted averages of registered interbank spot trades; they are not necessarily the rates a consumer receives from a bank or forex bureau.

## Chart, music and jobs data rules
- The NSE adapter accepts dated `history` or `index_history` observations with numeric `close` values for a simple index history chart. The example is schema-only; the chart remains empty unless the vendor supplies at least two real observations.
- RSS feeds provide editorial items, not official music chart rankings. The music page is therefore releases and entertainment coverage until a dedicated chart-data provider is licensed and configured.
- RSS feeds are not automatically treated as verified job vacancies. A vacancy must have employer, location, deadline and original application URL; otherwise it remains career/opportunity reporting, not a job listing.

## Safeguards
Provider keys never enter browser files. A module outage does not affect other modules or daily publishing. No fake sample values or standings are shown. RSS sources require HTTPS and exact hostname allowlisting; redirects and oversized responses are rejected. Feed cards link to the original publisher. External feeds never auto-publish Special Features. The public gateway also applies a best-effort per-IP limit of 20 requests per minute and short in-memory caching to reduce accidental provider-quota exhaustion; this is not a replacement for vendor-side quota controls.


## Provider selection and completion plan

| Module | Preferred source path | Current state | Go-live condition |
|---|---|---|---|
| NSE equities and indices | Direct NSE data-services licence or ICE NSE Level 1 distribution | Candidate identified; no contract or credentials | Written real-time public-display/redistribution rights, vendor API/stream specification, quote, SLA and credentials |
| FX | CBK daily reference rates; optional licensed streaming FX provider for intraday pairs | Normalized adapter contract only | Confirm CBK source/attribution and date semantics; separately license streaming FX if marketed as live |
| Football | football-data.org | Adapter implemented; token and entitlements not configured | Confirm competition coverage, request quota and permitted public display for each league/cup |
| Music charts | Soundcharts API; SongBoost for East African radio/TV chart discovery | Research candidates only; no API contract | Obtain API documentation, country/genre coverage, attribution, chart methodology, historical access and public-display rights |
| Fashion | Publisher RSS/Atom feeds and approved designer/brand newsroom feeds | Feed reader implemented; allowlist empty until approved | Approve each publisher, feed URL, attribution, image policy and reuse terms |
| Technology and World | Official institutions, research publishers and established newsroom feeds | Feed reader implemented; allowlist empty until approved | Approve source list and exact hostnames; prioritize primary sources and clearly attribute secondary reporting |
| Tourism | Tourism boards, parks, airlines and approved travel publishers | Feed reader implemented; allowlist empty until approved | Confirm source rights, price/date freshness and distinction between editorial guidance and bookable offers |
| Jobs and careers | Employer career pages and structured vacancy feeds | Editorial feed only; no verified vacancy provider | Only label a record a vacancy if employer, location, deadline and original application URL are present |

### NSE real-time request-for-quote checklist

Send this checklist to both the Nairobi Securities Exchange data-services team and ICE Data Services; it is a preparation document, not an order or acceptance of commercial terms.

1. Quote Level 1 real-time display data for NSE equities and indices, including the NSE 20 Share Index, NASI and other available official indices.
2. State all one-time, monthly, per-user, per-device, per-display, exchange and redistribution charges in writing, including taxes and minimum contract terms.
3. Confirm whether a website publisher may display quotes publicly to anonymous visitors, and whether mobile web, cached snapshots, charts, historical data, screenshots, derived values and API redistribution are covered.
4. Supply the current instrument master/symbol list, field dictionary, units, corporate-action treatment, market phase/status codes, trading calendar and timestamp/time-zone specification.
5. Provide the exact transport and integration specification (REST, WebSocket, FIX, multicast or file delivery), authentication, sandbox credentials, rate limits, reconnect/replay behavior and sample payloads.
6. Confirm the actual latency definition, whether data is tick-by-tick or snapshot-based, permitted cache interval, uptime SLA, support escalation and maintenance windows.
7. Confirm permitted attribution wording, branding requirements, audit/reporting duties, geographic restrictions and termination/data-retention requirements.

**Do not connect a feed until the contract explicitly permits IronTeal's intended public website display and redistribution.** ICE's product page confirms NSE Level 1 streaming availability, but does not itself grant IronTeal a redistribution licence.

### Music chart provider evaluation

- **Soundcharts:** request an API trial and quote for Kenya/East Africa and global chart rankings, airplay, streaming and playlist data. Confirm exactly which charts and territories are included in the proposed plan.
- **SongBoost:** request a publisher/API partnership discussion for its East African radio/TV chart and trending data. Confirm feed/API access and republication terms; a public chart page alone is not an integration licence.
- Do not describe social-media trend signals or editorial release feeds as official music charts. Keep chart methodology, territory, period and source visible beside every ranking.

### Go-live acceptance checklist

- [ ] Written data licence covers public display and redistribution for the production website.
- [ ] Provider sandbox and production credentials are stored only as Supabase Edge Function secrets.
- [ ] Real provider payloads pass schema, timestamp, currency/unit and stale-data tests.
- [ ] Live, delayed and end-of-day states are distinct and visible to readers.
- [ ] Provider quota, cache, timeout and outage behavior are verified without coupling modules.
- [ ] Every RSS hostname is reviewed and explicitly allowlisted.
- [ ] Mobile and keyboard checks pass for every module and the Special Features destination.
- [ ] Cloudflare preview smoke test passes.
- [ ] Final PR review confirms no changes to the existing publishing schedule, newsroom, newsletter, subscribers, editorial queue or Supabase business data.

## External dependencies not yet procurable in code
A genuinely real-time NSE service requires a vendor contract, API specification, public display/redistribution licence and credentials. Football coverage depends on provider plan. Fashion/music and other RSS publishers need approved URLs and terms review. Until those external prerequisites are supplied, modules correctly display “Provider setup required”; do not describe them as live.


## Provider procurement checks (30 December 2026)
- **NSE real-time target:** ICE's NSE catalogue confirms Level 1 streaming equities and indices, and lists real-time, delayed and end-of-day frequencies. Request a written quote and a public website display/redistribution licence before implementation against the vendor's actual API/stream specification: https://developer.ice.com/fixed-income-data-services/catalog/nairobi-securities-exchange-nse
- **Synergy / myStocks:** Synergy states that it is NSE-licensed to publish information live or delayed, but its public terms say redistribution is not permitted without its express prior written consent. A normal web subscription is not a public website data licence: https://live.mystocks.co.ke/terms.php
- **MyStocks Africa Partner API:** its current partner documentation describes African equity prices as 15-minute delayed and says real-time delivery is unavailable pending feed verification. It is not suitable for the agreed real-time NSE launch target. Public website/widget use must be covered by the executed partner data schedule: https://partners.mystocks.africa/partners/docs/data-licensing
- **Football:** football-data.org Standard is listed at €49/month for 30 competitions, live scores, fixtures, league tables, line-ups/substitutions, goal scorers, bookings/cards and squads (VAT may apply). Free is 12 competitions with delayed scores; competition availability still needs checking before enabling. https://www.football-data.org/pricing
- Verified global competition codes added to the selector include EL, EC, WC, BSA, MLS, CLI, ELC, SPL and QCAF, alongside the major European leagues. Cup competitions may not have league standings; fixtures/results and scorers are shown where the provider supplies them.
