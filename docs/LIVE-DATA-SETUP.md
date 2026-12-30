# IronTeal modular live-data desk

Additive, independent data modules using static HTML/JavaScript and a public Supabase Edge Function gateway. No database migration is needed. The gateway does not write to the newsroom, article store, newsletter, subscriber data or publishing queue and has no service-role access.

## Modules
Markets (NSE and FX), sports (football standings), fashion, music, technology, world, tourism and jobs. Kenya links to the existing Kenya Desk. Special Features has its own editorial destination and is never auto-published from feeds.

## Deployment
After reviewing and merging this PR, deploy only the new function: `supabase functions deploy live-data --no-verify-jwt`. It is a public-read endpoint, limited to the IronTeal production origin, with provider credentials kept in Supabase Edge Function secrets. No other function or database object needs changing.

## Required secrets
- `NSE_MARKET_DATA_URL`: HTTPS endpoint from the contracted licensed NSE provider.
- `NSE_MARKET_DATA_API_KEY`: credential; adapter currently sends Bearer authorization.
- `NSE_MARKET_DATA_PROVIDER`: provider name displayed to readers.
- `CBK_FX_DATA_URL`: optional official FX endpoint returning `{fx:[{pair,rate,change}]}` or `{rates:[...]}`.
- `FOOTBALL_DATA_API_TOKEN`: football-data.org token; verify plan access for each competition.
- `LIVE_EDITORIAL_FEEDS_JSON`: JSON array of approved sources, e.g. `[{"module":"fashion","source":"Publisher","url":"https://publisher.example/rss"},{"module":"music","source":"Publisher","url":"https://publisher.example/feed.xml"}]`.
- `LIVE_FEED_ALLOWED_HOSTS`: comma-separated exact hostnames for approved RSS publishers. Redirects are rejected.

## NSE provider response contract
The vendor endpoint must return JSON directly or inside `data`: `{"source":"Licensed provider","as_of":"ISO-8601 timestamp","delayed":false,"reporting_period":"Intraday","data":{"indices":[{"name":"NSE 20 Share Index","value":0,"change":0,"change_percent":0}],"securities":[{"symbol":"ABC","name":"Example PLC","price":0,"change_percent":0,"volume":0,"turnover":0}],"fx":[{"pair":"USD/KES","rate":0,"change":0}]}}`. These numbers are schema placeholders, not prices. Confirm units, timestamp, trading status, live/delayed label, attribution and public redistribution rights before enabling the feed.

## Safeguards
Provider keys never enter browser files. A module outage does not affect other modules or daily publishing. No fake sample values or standings are shown. RSS sources require HTTPS and exact hostname allowlisting; redirects and oversized responses are rejected. Feed cards link to the original publisher. External feeds never auto-publish Special Features.

## External dependencies not yet procurable in code
A genuinely real-time NSE service requires a vendor contract, API specification, public display/redistribution licence and credentials. Football coverage depends on provider plan. Fashion/music and other RSS publishers need approved URLs and terms review. Until those external prerequisites are supplied, modules correctly display “Provider setup required”; do not describe them as live.
