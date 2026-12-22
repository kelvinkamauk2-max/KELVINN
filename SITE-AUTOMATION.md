# IronTeal site automation

## Production deployment

IronTeal is hosted on Cloudflare Pages. The production Git integration must use
the GitHub repository's `main` branch as its production branch, with automatic
production deployments enabled. A successful commit or merge to `main` then
triggers a Cloudflare Pages deployment.

The `cloudflare-live-smoke.yml` workflow runs on every push to `main` and
checks the public production site. This is a post-deployment verification, not
a replacement for Cloudflare Pages' Git integration. Confirm the production
branch and automatic deployment toggle in Cloudflare Pages → IronTeal →
Settings → Builds & deployments.

## Checks before changes go live

The publishing quality workflow runs for pull requests targeting `main` and
for pushes to `main`. It compiles the Python publishing tools, runs regression
tests, checks JavaScript syntax and the server-side news worker, validates
automation safeguards, and checks local links and assets in HTML pages.

External websites are not fetched by the local link checker; they can be
temporarily unavailable and are not part of the site's own build integrity.

## Scheduled refresh already in place

- Global headlines: hourly.
- Published story pages, contributor pages, RSS feed and sitemap: every two hours.
- Daily research and publishing workflow: 06:30 Nairobi time.
- Public site health check: daily.
- Cloudflare live browser smoke test: on every push to `main`, and every six hours.

These schedules are intentionally kept separate from editorial approval.
Only the existing newsroom publishing workflow can publish approved stories.

## Dependency updates

Dependabot checks GitHub Actions dependencies weekly. The repository currently
does not contain a Node or Python dependency manifest, so package ecosystems
are not enabled until a maintained manifest is added.
