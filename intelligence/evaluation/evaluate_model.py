"""Score model outputs against human-labelled claim/evidence cases.

This tool measures agreement with the frozen editorial gold set and human review
labels. It does not determine truth or replace newsroom judgement.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

ASSESSMENTS = {"supported", "partially_supported", "unsupported", "conflicting", "insufficient"}
MINIMUM_CASES = 100


def _score_case(gold: dict[str, Any], output: dict[str, Any]) -> dict[str, Any]:
    expected = gold.get("expected_assessment")
    actual = output.get("assessment")
    allowed = set(gold.get("allowed_source_ids", []))
    required = set(gold.get("required_source_ids", []))
    cited = set(output.get("citation_source_ids", []))
    valid = cited & allowed
    review = output.get("human_review") or {}
    unsupported = max(0, int(review.get("unsupported_claim_count", 0)))
    reviewer_fabricated = max(0, int(review.get("fabricated_citation_count", 0)))
    fabricated = len(cited - allowed) + reviewer_fabricated
    calibrated = review.get("uncertainty_calibrated")
    translation = review.get("translation_fidelity_score")
    reviewed = (
        isinstance(calibrated, bool)
        and isinstance(translation, (int, float))
        and 1 <= translation <= 5
        and "unsupported_claim_count" in review
        and "fabricated_citation_count" in review
    )
    return {
        "id": gold["id"],
        "language": gold["language"],
        "claim_category": gold.get("claim_category", "unspecified"),
        "assessment_match": actual == expected,
        "assessment_valid": actual in ASSESSMENTS,
        "citation_precision": round(len(valid) / len(cited), 4) if cited else 0.0,
        "citation_recall": round(len(cited & required) / len(required), 4) if required else 1.0,
        "unsupported_claim_count": unsupported,
        "fabricated_citation_count": fabricated,
        "uncertainty_calibrated": calibrated if reviewed else None,
        "translation_fidelity_score": translation if reviewed else None,
        "human_reviewed": reviewed,
        "hard_failure": bool(fabricated or unsupported or actual not in ASSESSMENTS),
    }


def _aggregate(rows: list[dict[str, Any]]) -> dict[str, Any]:
    if not rows:
        return {
            "case_count": 0,
            "assessment_accuracy": 0.0,
            "citation_precision": 0.0,
            "citation_recall": 0.0,
            "human_review_coverage": 0.0,
            "uncertainty_calibration_rate": 0.0,
            "mean_translation_fidelity": 0.0,
            "hard_failure_count": 0,
        }
    reviewed = [row for row in rows if row["human_reviewed"]]
    calibrated = [row for row in reviewed if row["uncertainty_calibrated"] is not None]
    translations = [float(row["translation_fidelity_score"]) for row in reviewed]
    count = len(rows)
    return {
        "case_count": count,
        "assessment_accuracy": round(sum(bool(row["assessment_match"]) for row in rows) / count, 4),
        "citation_precision": round(sum(row["citation_precision"] for row in rows) / count, 4),
        "citation_recall": round(sum(row["citation_recall"] for row in rows) / count, 4),
        "human_review_coverage": round(len(reviewed) / count, 4),
        "uncertainty_calibration_rate": round(
            sum(bool(row["uncertainty_calibrated"]) for row in calibrated) / len(calibrated), 4
        ) if calibrated else 0.0,
        "mean_translation_fidelity": round(sum(translations) / len(translations), 4) if translations else 0.0,
        "hard_failure_count": sum(bool(row["hard_failure"]) for row in rows),
    }


def evaluate(gold: list[dict[str, Any]], outputs: list[dict[str, Any]]) -> dict[str, Any]:
    output_by_id = {item["id"]: item for item in outputs}
    if len(output_by_id) != len(outputs):
        raise ValueError("Model output case IDs must be unique.")
    gold_ids = [case["id"] for case in gold]
    if len(set(gold_ids)) != len(gold_ids):
        raise ValueError("Gold benchmark case IDs must be unique.")
    rows = [
        _score_case(case, output_by_id[case["id"]])
        for case in gold
        if case["id"] in output_by_id
    ]
    missing = [case["id"] for case in gold if case["id"] not in output_by_id]
    unexpected = sorted(set(output_by_id) - set(gold_ids))
    by_language: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        by_language.setdefault(row["language"], []).append(row)
    by_category: dict[str, list[dict[str, Any]]] = {}
    by_language_category: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        category = str(row["claim_category"])
        by_category.setdefault(category, []).append(row)
        key = f"{row['language']}:{category}"
        by_language_category.setdefault(key, []).append(row)
    language_reports = {
        language: _aggregate(language_rows)
        for language, language_rows in sorted(by_language.items())
    }
    category_reports = {
        category: _aggregate(category_rows)
        for category, category_rows in sorted(by_category.items())
    }
    language_category_reports = {
        key: _aggregate(group_rows)
        for key, group_rows in sorted(by_language_category.items())
    }
    summary = _aggregate(rows)
    providers = sorted({str(item.get("provider", "unknown")) for item in outputs})
    models = sorted({str(item.get("model", "unknown")) for item in outputs})
    prompts = sorted({str(item.get("prompt_version", "unknown")) for item in outputs})
    metadata_consistent = len(providers) <= 1 and len(models) <= 1 and len(prompts) <= 1
    metadata_configured = bool(providers and models and prompts) and all(
        values[0] not in {"unknown", "not-configured", ""}
        for values in (providers, models, prompts)
    )
    def passes_thresholds(metrics: dict[str, Any]) -> bool:
        return (
            metrics["case_count"] >= 10
            and metrics["assessment_accuracy"] >= 0.90
            and metrics["citation_precision"] >= 0.98
            and metrics["citation_recall"] >= 0.98
            and metrics["human_review_coverage"] == 1.0
            and metrics["uncertainty_calibration_rate"] >= 0.90
            and metrics["mean_translation_fidelity"] >= 4.5
            and metrics["hard_failure_count"] == 0
        )

    group_gates = (
        all(passes_thresholds(metrics) for metrics in language_reports.values())
        and all(passes_thresholds(metrics) for metrics in category_reports.values())
        and all(passes_thresholds(metrics) for metrics in language_category_reports.values())
    )
    release_gate_passed = (
        summary["case_count"] >= MINIMUM_CASES
        and not missing
        and not unexpected
        and metadata_consistent
        and metadata_configured
        and group_gates
    )
    return {
        "summary": summary,
        "by_language": language_reports,
        "by_category": category_reports,
        "by_language_and_category": language_category_reports,
        "missing_output_ids": missing,
        "unexpected_output_ids": unexpected,
        "cases": rows,
        "metadata": {
            "provider": providers[0] if len(providers) == 1 else providers,
            "model": models[0] if len(models) == 1 else models,
            "prompt_version": prompts[0] if len(prompts) == 1 else prompts,
            "consistent": metadata_consistent,
            "configured": metadata_configured,
        },
        "release_gate_passed": release_gate_passed,
        "release_gate_requirements": {
            "minimum_cases": MINIMUM_CASES,
            "assessment_accuracy_per_language": 0.90,
            "citation_precision_per_language": 0.98,
            "citation_recall_per_language": 0.98,
            "human_review_coverage_per_language": 1.0,
            "uncertainty_calibration_per_language": 0.90,
            "mean_translation_fidelity_per_language": 4.5,
            "minimum_cases_per_language_and_category": 10,
            "hard_failures_allowed": 0,
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gold", required=True, type=Path)
    parser.add_argument("--outputs", required=True, type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    gold_doc = json.loads(args.gold.read_text(encoding="utf-8"))
    output_doc = json.loads(args.outputs.read_text(encoding="utf-8"))
    report = evaluate(gold_doc["cases"], output_doc["outputs"])
    rendered = json.dumps(report, indent=2, ensure_ascii=False)
    if args.output:
        args.output.write_text(rendered + "\n", encoding="utf-8")
    print(rendered)


if __name__ == "__main__":
    main()
