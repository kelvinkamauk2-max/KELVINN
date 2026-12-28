# IronTeal Intelligence (isolated foundation)

This is a separate Python/FastAPI service for future evidence-first newsroom assistance. It does **not** replace the static HTML/JavaScript, Supabase, GitHub Actions or Cloudflare Pages application.

## Current scope

- Health endpoint for local service checks.
- Capability manifest that reports unbuilt features honestly.
- Strict evidence-record schema with source attribution and retrieval timestamps.
- Editorial review metadata requires a named reviewer and timestamp.
- No status named `verified` exists in the machine-controlled evidence model.
- No AI provider is configured, no database is connected, and no publishing integration exists.

## Safety defaults

- `IRONTEAL_INTELLIGENCE_ENABLED=false` by default.
- The API is intended for local development only in this phase.
- Do not expose this service to the public internet. Before any remote deployment, add authenticated staff access, authorization checks, rate limiting, request-size limits, secrets management, audit retention, and security review.
- Do not connect Supabase, production story data, subscriber records, or publishing workflows until a separate reviewed design and explicit approval.
- AI output must remain a draft. Human editors retain final authority.
- Evidence validation checks structure and traceability only; it does not establish whether a claim is true.

## Local setup (Windows PowerShell)

From the repository root:

```powershell
py -3.12 -m venv .venv-intelligence
.\.venv-intelligence\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r intelligence\requirements.txt
$env:IRONTEAL_INTELLIGENCE_ENABLED = "false"
uvicorn intelligence.app.main:app --host 127.0.0.1 --port 8787
```

Check `http://127.0.0.1:8787/healthz` and `http://127.0.0.1:8787/v1/capabilities`.

## Tests

From repository root:

```powershell
python -m unittest discover -s intelligence/tests -v
python -m compileall -q intelligence
```

## Planned next steps

1. Add an authenticated staff-only research workspace without touching production publishing.
2. Add pluggable research providers with model/version/cost telemetry.
3. Persist source records only after an approved data model, RLS policies and migration plan.
4. Add claim comparison and multilingual discovery as independent modules.
5. Add editorial evaluation sets, adversarial tests and a human approval queue.


## Editor-only Research Copilot (0.2)

The API now includes:
- Supabase Auth session validation via `/auth/v1/user`.
- Server-side authorization against the caller's own RLS-protected profile. Only approved `editor` and `admin` roles are accepted.
- Server-side MFA enforcement for editors who have a verified factor, matching the existing newsroom page gate.
- Multilingual source discovery through fixed Google News RSS search endpoints in English, Kiswahili, French, Arabic, Spanish, Portuguese, German, Chinese and Hindi.
- Transparent textual overlap comparison across two or more submitted evidence records. It does not infer truth or declare contradictions.
- Browser workspace at `/research-copilot.html`, protected by the existing `gate.js` role gate and a second server-side authorization check.

### Service environment

Set `IRONTEAL_INTELLIGENCE_ENABLED=true`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` and a strict `INTELLIGENCE_ALLOWED_ORIGINS` list on the private Python service host only. Set the API origin in `intelligence-config.js` only after the backend has been deployed and its HTTPS endpoint verified. Do not place service secrets in browser files.

### Current limits

- The source discovery service is functional when the isolated backend is running. Results are leads and require source review.
- Evidence comparison currently exposes text overlap and distinctive terms only. It is not semantic fact-checking.
- No LLM provider is configured. AI synthesis remains explicitly disabled until provider credentials are supplied, cost/retention controls are approved and an evaluation suite passes.
- No research is persisted; no story, subscriber or publishing data is read or written.
