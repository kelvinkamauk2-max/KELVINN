# IronTeal Intelligence — isolated hosting preparation

This is a separate Python/FastAPI service. It does not replace the static newsroom, Supabase, Cloudflare Pages or GitHub Actions. It has no publishing, story-write, subscriber or newsletter permissions.

## Container

The service container is built from the repository root:

```powershell
docker build --file intelligence/Dockerfile --tag ironteal-intelligence:test .
docker run --rm -p 8787:8080 -e PORT=8080 -e IRONTEAL_INTELLIGENCE_ENABLED=false ironteal-intelligence:test
```

Check:

- `http://127.0.0.1:8787/healthz` — health check.
- `http://127.0.0.1:8787/v1/capabilities` — capability state; source discovery remains disabled by default.

The image uses Python 3.12, installs only `intelligence/requirements.txt`, runs as a non-root user and starts one Uvicorn worker. The single worker keeps the built-in per-editor sliding-window limit consistent within this initial single-instance deployment. If the service is scaled horizontally, replace the in-memory limiter with a shared store before increasing instance count.

## Render Web Service setup (manual; no service is created by this repository change)

Create a **new, separate** Render Web Service from this repository. Do not attach it to or modify any existing Moditek or ScreenSpace service.

- Runtime: Docker
- Docker context: repository root
- Dockerfile path: `intelligence/Dockerfile`
- Health-check path: `/healthz`
- Start command: use the Dockerfile default.
- Deploy branch: `main`

Choose the instance plan after reviewing current Render pricing and expected use. A sleeping/free instance is suitable for a smoke-test only; production editorial use should account for cold starts and availability.

## Environment variables

Configure these only in the new service's server-side environment settings:

| Variable | Initial value / purpose |
|---|---|
| `IRONTEAL_INTELLIGENCE_ENABLED` | `false` during initial host verification |
| `IRONTEAL_RESEARCH_PROVIDER` | `none`; no model provider is configured |
| `SUPABASE_URL` | Existing IronTeal project URL |
| `SUPABASE_ANON_KEY` | Existing public/anon key; never use a service-role key |
| `INTELLIGENCE_ALLOWED_ORIGINS` | `https://ironteal.pages.dev` only for production |

Add a local development origin only when needed and only in the service environment. The application default intentionally allows only the production IronTeal origin.

Never put Supabase keys, model keys or other secrets in `intelligence-config.js`, the browser bundle, GitHub commits or this document. No Supabase service-role key is required or permitted.

## Verification before enabling source discovery

1. Confirm HTTPS is active and `/healthz` returns HTTP 200.
2. Confirm `/v1/capabilities` reports `service_enabled: false` and `ai_synthesis: provider_not_configured`.
3. Confirm `/v1/me` without a bearer token returns 401.
4. Confirm a reader/journalist token and an unapproved staff token receive 403.
5. Confirm an approved editor and admin token can access `/v1/me`.
6. Confirm oversized requests are rejected, private API responses use `Cache-Control: no-store`, and the per-editor limit returns 429 after 30 research requests in a rolling minute.
7. Confirm CORS accepts only the configured production origin.
8. Only after those checks, set `IRONTEAL_INTELLIGENCE_ENABLED=true` to enable source discovery and text comparison. Keep `IRONTEAL_RESEARCH_PROVIDER=none`.

After the service has passed verification, set the public API base URL in `intelligence-config.js` and deploy the static page separately. The URL is not a secret.

## Model evaluation gate

Do not configure a model provider or enable AI synthesis in this hosting step. First:

- Curate and freeze at least 50 source-discovery queries per language with two independent newsroom reviewers.
- Run the source-discovery evaluation and meet every per-language threshold in `evaluation/RUBRIC.md`.
- For any later model, use at least 100 human-labelled claim/evidence cases and record provider, model, prompt version, evidence set, latency and cost.
- Use `evaluation/evaluate_model.py` to score agreement, citation precision/recall, human review coverage and hard failures by language.
- Block release on fabricated citations, unsupported claims presented as facts, model-generated verification labels, or any automated publication.
- Require editor sign-off on the evaluation report.

The starter gold set is intentionally unlabelled. No accuracy score is claimed until the newsroom supplies and reviews the labels.

## Rollback

Set `IRONTEAL_INTELLIGENCE_ENABLED=false` and clear the API origin from `intelligence-config.js`. The existing newsroom remains independent; no database migration or publishing rollback is required.
