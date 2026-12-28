# Evaluation workflow

This folder contains offline, human-labelled evaluation tools. It does not call an AI provider or contact production systems.

## Source discovery

1. Copy `golden-set.template.json` into a versioned benchmark file.
2. Add representative queries and two-reviewer-agreed expected publishers for each supported language.
3. Run the isolated discovery service against that benchmark and export results as JSON with each case ID and returned publisher names.
4. Score it:

```powershell
python -m intelligence.evaluation.evaluate_discovery --gold path\to\gold.json --results path\to\results.json --output path\to\report.json
```

The report contains overall and per-language precision, recall and mean reciprocal rank. The benchmark must include local, regional, international, primary/official and independent sources, plus ambiguous and no-result cases.

## AI claim/evidence evaluation

AI synthesis is not implemented or configured. Before a provider is introduced, follow the human review protocol and hard-failure rules in `RUBRIC.md`. Keep raw prompts, model outputs and evaluation reports in a restricted evaluation workspace; do not place secrets or personal/confidential source material in the repository.

No metric from an empty or unreviewed template is a valid accuracy result. Model evaluation is a release gate, not a marketing score.
