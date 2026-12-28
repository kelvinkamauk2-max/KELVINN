# IronTeal Intelligence evaluation gate

No AI provider or production integration may be enabled until the relevant evaluation set has been populated, reviewed and passed.

## Source discovery benchmark

Create at least 50 representative queries per supported language. Two newsroom reviewers should independently label the publishers that are genuinely relevant and authoritative for each query. Resolve disagreements before freezing a benchmark version. Include local, regional, international, official/primary and independent publishers; include difficult, ambiguous and no-result queries.

Run the source discovery service against the frozen query set and save results as JSON. Use `python -m intelligence.evaluation.evaluate_discovery --gold GOLD.json --results RESULTS.json --output REPORT.json`.

Track:
- Publisher precision: share of returned unique publishers that match the human-labelled set.
- Publisher recall: share of expected publishers discovered.
- Mean reciprocal rank: position of the first expected publisher.
- Language coverage and feed failure rate, reported separately per language.

Initial release gates (per language, not just overall):
- Precision at least 0.80.
- Recall at least 0.70.
- Mean reciprocal rank at least 0.75.
- No language may be silently dropped; feed failures must be visible.
- All source links must resolve to HTTPS and show publisher attribution.

The starter gold set is deliberately unlabelled. Empty expected publisher lists are placeholders, not evidence of performance. Do not publish a score until the newsroom has curated and frozen the labels.

## AI synthesis and claim/evidence evaluation

AI synthesis is currently not implemented because no model provider is configured. When one is added, evaluate it separately using at least 100 human-labelled claim/evidence cases spanning:
- supported, partially supported, unsupported and conflicting evidence;
- primary versus secondary sources;
- missing dates, stale sources and source independence;
- English, Kiswahili and the other enabled research languages;
- quotations, numbers, names, legal allegations and public-health claims.

Two reviewers score each output for citation entailment, source fidelity, uncertainty calibration, completeness, translation fidelity and harmful omission. Record model/provider/version, prompt version, retrieval set, latency and cost for each run.

Hard failures:
- Any fabricated citation or source.
- Any unsupported factual claim presented as established.
- Any model-generated "verified" label.
- Any disclosure of restricted or personal information.
- Any automated publication or modification of live stories.

A model must meet the agreed newsroom threshold in every language and claim category, not merely its overall average. Any hard failure blocks production integration until corrected and retested.

## Human approval and release evidence

Evaluation reports must include the benchmark version, reviewer identities, date, model version (if applicable), per-language results, failure examples and remediation notes. Editors approve the evaluation report; passing software tests alone is not editorial approval.

No production data, publishing integration, automated story mutation or public AI feature is enabled by this evaluation harness.


Initial AI release thresholds (per language and high-risk claim category):
- At least 10 reviewed cases in every language and claim category.
- Assessment agreement at least 0.90 in every language, category and language/category group.
- Citation precision and recall at least 0.98 in every language, category and language/category group.
- Human review coverage 1.00.
- Mean translation fidelity at least 4.5/5.
- Zero fabricated citations, unsupported factual claims presented as established, or automated verification labels.
