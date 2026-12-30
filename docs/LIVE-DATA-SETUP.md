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
- `CBK_FX_DATA_URL`: optional HTTPS JSON adapter/proxy for official CBK daily KES rates. If absent, the gateway automatically uses the free, daily-updated fawazahmed0 Exchange API (no API key) for common KES and major-currency reference pairs. It is labelled daily/delayed, not real-time. Source: https://github.com/fawazahmed0/exchange-api.
- `FOOTBALL_DATA_API_TOKEN`: free football-data.org account token; the initial integration must stay within the free-tier competition and request limits. No paid plan is required.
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


## Free-first provider strategy

Paid feeds are optional upgrades, not prerequisites for the platform. The first complete release should use free public sources and free API tiers, with every module independent and clearly labelled by freshness.

| Module | Free-first source | What can be delivered without payment | Important limitation |
|---|---|---|---|
| NSE markets | Official NSE public market reports and downloadable daily statistics where available; public exchange/company disclosures for company news | End-of-day index/company snapshots, market summaries, historical context and company announcements when the source provides reusable data | Do not promise tick-by-tick/live quotes from a daily report. If official public files do not expose a reusable structured feed, link to the original NSE report rather than scraping or republishing a third party's protected data. |
| FX | CBK daily KES reference rates; automatic fallback to fawazahmed0 Exchange API | Daily KES and major-currency reference pairs without a paid key | The fallback is daily-updated, not live. CBK rates are indicative/interbank references, not retail dealer quotes. |
| Sports | football-data.org free tier; openfootball datasets for supplementary historical/schedule context | League tables, fixtures, results and scorer data for competitions included in the free account | Free tier has limited competition access and delayed scores. Openfootball is volunteer-maintained and does not guarantee real-time results or a fixed update schedule. |
| Music | Public Spotify Charts pages and public chart pages from music publishers; artist/label release feeds | Editorial chart roundups, weekly rankings where publicly accessible, new-release coverage and artist news with source links | Do not claim an official live chart API where none is available. Preserve chart territory, period, methodology and source; link/embed when republication rights are unclear. |
| Fashion | Public RSS/Atom feeds from fashion publishers, designer newsrooms, fashion weeks and brand press rooms | New collections, runway coverage, trend reporting, designer profiles and style features | Use publisher-approved feeds and original links; avoid copying full articles or unlicensed images. |
| Technology and World | Official government/institution feeds, research publishers, public newsroom RSS/Atom feeds | Frequent editorial updates and primary-source announcements | Attribute sources and distinguish reporting from official statements. |
| Tourism | Tourism Research Institute, KNBS, tourism boards, parks and public destination feeds | Official tourism statistics, downloadable reports, destination guides and public announcements | Statistics may be monthly, quarterly or annual, not live availability or prices. |
| Jobs and careers | Employer career pages, public ATS/job-board feeds and official scholarship/internship notices | Verified opportunities with direct application links | A listing must show employer, location, deadline and original application URL; otherwise it is career reporting, not a verified vacancy. |

### Free source implementation rules

- Start with free and official/public data. Do not create a paid subscription or require a paid vendor key for the first release. For free public datasets that are not official exchange publications, display their provenance and terms clearly.
- Use the free football-data.org token and stay within its documented competition and request limits. Cache standings, fixtures and scorers to avoid exhausting the quota.
- Use CBK daily KES reference rates when a free normalized CBK source is available; otherwise use the free fawazahmed0 daily currency dataset. Label source, as-of date and reporting period. Do not label either as real-time.
- For music charts, publish attributed editorial chart summaries or link/embed public chart pages. Do not imply that Spotify's public chart website is an unrestricted API.
- For NSE, prefer official exchange reports and public datasets. A free-to-view third-party page is not automatically permission to scrape or redistribute its market feed. If no reusable structured official source is available, show the official report/link and provide end-of-day editorial market summaries from permissible public disclosures rather than inventing data.
- For RSS feeds, use exact allowlisted hostnames, reject redirects, show source and publication date, link to the original item and avoid copying full article bodies or images without permission.
- A source outage must affect only its own module. Keep its last verified snapshot with a stale label where appropriate; never silently substitute unrelated or fabricated values.
- A paid provider may be evaluated later only as an optional adapter upgrade, after the free implementation is working and the user explicitly approves any expenditure.

### Go-live acceptance checklist

- [ ] Each module has at least one working free source or a clear original-source link.
- [ ] Free API quotas, caching, timeout and outage behavior are tested.
- [ ] Live, delayed, end-of-day, daily-reference and historical states are distinct and visible.
- [ ] Every value has a source, timestamp/as-of date and reporting period.
- [ ] RSS hostnames are reviewed and explicitly allowlisted.
- [ ] Job listings meet the employer/location/deadline/application-link requirement.
- [ ] Music rankings are labelled by territory and chart period.
- [ ] Mobile and keyboard checks pass for every module and Special Features.
- [ ] Cloudflare preview smoke test passes.
- [ ] Final PR review confirms no changes to existing publishing schedules, newsroom, newsletter, subscribers, editorial queue or Supabase business data.

## Optional paid upgrades (not required for launch)
- ICE lists NSE Level 1 streaming and end-of-day products. This is a possible future upgrade only; it is not a dependency for the free-first release: https://developer.ice.com/fixed-income-data-services/catalog/nairobi-securities-exchange-nse
- Synergy / myStocks public terms require express prior written consent for redistribution. Do not scrape or republish its market feed without permission: https://live.mystocks.co.ke/terms.php
- MyStocks Africa documents 15-minute delayed data and partner terms. Treat it as an optional source only if the applicable public website rights are explicitly granted: https://partners.mystocks.africa/partners/docs/data-licensing
- football-data.org's paid plans are not required for the first release; use its free tier within its 12-competition and 10-requests/minute limits, and select only supported competitions: https://www.football-data.org/pricing
- Cup competitions may not have league standings. The interface must show the data actually supplied rather than inventing a league table.
