# IronTeal translation Worker (isolated)

Optional public-content translation. It is not imported by publishing workflows and has no Supabase binding.

## Languages
- English is the original/default language.
- sw: Swahili; fr: French; ar: Arabic.

## Free-plan protections
- Workers AI model: @cf/meta/m2m100-1.2b.
- KV caches each translated text hash for 30 days.
- D1 atomically caps new inference work at 60 segments and 20,000 input characters per UTC day.
- KV adds a best-effort per-IP burst limit of 12 requests/minute.
- Each request is limited to 8 segments and 3,500 total characters.
- The provider's AI allocation is shared with other Workers AI use on the Cloudflare account. These service caps are conservative guardrails, not an exact Neurons meter; monitor the Cloudflare AI dashboard.
- No paid plan, automatic upgrade, cron, or production deploy is configured.

## Provisioning (manual, after PR review)
1. Create a KV namespace and D1 database in the intended Cloudflare account.
2. Apply schema.sql to that D1 database.
3. Replace both placeholder IDs in wrangler.toml.
4. Confirm the Cloudflare account plan and current Workers AI allowance.
5. Run npx wrangler dev and smoke-test all three target languages against the actual binding.
6. Only after explicit deployment approval, deploy this Worker and set window.IT_TRANSLATION_ENDPOINT to its URL.

## API
POST / with JSON:
{
  "targetLang": "sw",
  "segments": [{ "id": "p-1", "text": "A public article paragraph." }]
}

Only visible public page text is sent by the browser. The Worker has no credentials, account access, editorial API, or Supabase binding. It does not store source text in D1; translated strings are cached in KV.

## Important
M2M100 target language labels and output quality must be smoke-tested against the actual Cloudflare account/binding before production activation. If the endpoint is absent, over quota, or unavailable, the browser retains the original English page.
