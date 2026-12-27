# Offline advertiser report generator

This tool converts either the campaign evidence register or the legacy report-input JSON into a Markdown completion report. The evidence register is the preferred source: approval references, deliverables, publication details, delivery evidence and sourced metrics flow directly into the report, without re-entering them. It is deliberately offline: it does not connect to IronTeal, Supabase, analytics services, email, WhatsApp, or advertisers.

## Requirements

Node.js 18 or later. No third-party packages.

## Usage

From the repository root:

```powershell
node scripts/generate-advertiser-report.js commercial/operations/examples/advertiser-report.example.json commercial/operations/reports/campaign-report.md
```

The output file must not already exist; the tool refuses to overwrite it. Copy the example JSON and replace placeholders with verified campaign facts before generating a report.

## Validation rules

- The advertiser name is required.
- A deliverable marked `Delivered` must include an evidence reference.
- A reported numeric metric must be non-negative and include a named source.
- Missing metrics are printed as **Not measured for this campaign**.
- Evidence links must use HTTP or HTTPS.
- No audience totals, projections, leads, sales, or conversions are inferred.

## Tests

```powershell
node tests/advertiser-report-generator.cjs
```

This is a local drafting utility, not an integration with the live Revenue Hub. Review the report before sharing it with an advertiser.
