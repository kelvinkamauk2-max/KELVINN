# Advertiser Campaign Evidence Register

The evidence register is an offline operational record for a single advertiser campaign. It links each agreed deliverable to its approval evidence, publication/delivery evidence and any measured result.

## Files

- `schemas/advertiser-campaign-evidence.schema.json`: portable JSON Schema (Draft 2020-12).
- `examples/advertiser-campaign-evidence.example.json`: safe placeholder example.
- `../../scripts/validate-advertiser-evidence.js`: dependency-free Node.js validator.
- `../../tests/advertiser-evidence-register.cjs`: validation tests.

## Validate and generate a client report

From the repository root, using Node.js 18 or later:

```powershell
node scripts/validate-advertiser-evidence.js commercial/operations/examples/advertiser-campaign-evidence.example.json
node tests/advertiser-evidence-register.cjs
node tests/advertiser-report-generator.cjs
node scripts/generate-advertiser-report.js commercial/operations/examples/advertiser-campaign-evidence.example.json commercial/operations/reports/EXAMPLE-2026-001-completion-report.md
```

The report generator accepts this register directly. It transfers advertiser identity, campaign reference and period, deliverable status, approval evidence references, publication URLs/timestamps, delivery evidence and sourced metrics. Known metrics use the standard report labels; other metric names are retained as additional metrics. Missing standard metrics are clearly labelled **Not measured for this campaign**. A cancelled deliverable is shown as not delivered; planned or in-progress items remain pending.

Exit code 0 means validation passed; 1 means invalid input or file/JSON error; 2 means the command was called without an input path. The report generator refuses to overwrite an existing output file. The sample is fictional; replace it with an actual confirmed campaign register before producing a client report.

## Recordkeeping rules

1. Create a separate register for each confirmed campaign. A proposal or prospect is not a campaign booking.
2. Keep a deliverable in `planned` or `awaiting_approval` until the required approval is documented.
3. `approved`, `in_production`, `published` and `delivered` require a dated approval decision and a reference to its evidence.
4. `published` and `delivered` require an HTTPS publication URL and timestamp.
5. Store references to evidence, not private credentials or unnecessary personal data. Use controlled internal references for approval logs, screenshots, delivery logs and analytics exports.
6. Add a metric only when its numeric value, measurement time and source can be verified. Do not estimate or invent impressions, opens, clicks, leads or conversions.
7. If a metric was not measured, leave it out. Client-facing reports should say **Not measured for this campaign** rather than imply zero or fabricate a result.
8. Keep cancellation explicit; do not erase a previously recorded approval or delivery history to make a campaign appear complete.

## Scope and safety

This tool is local/offline only. It does not connect to IronTeal's website, Supabase, Revenue Hub, analytics, email, WhatsApp, payment providers or publishing workflows. It does not create bookings, approve content, send messages or update CRM stages. The schema and validator are additive and can be adopted manually without changing production.

The sample file is fictional and must not be treated as a real booking or performance record.
