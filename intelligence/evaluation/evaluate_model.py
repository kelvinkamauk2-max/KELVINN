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


def _score_case(gold: dict[str, Any], output: dict[str, Any]) -> dict[str, Any]:
    expected = gold.get("expected_assessment")
    actual = output.get("assessment")
    allowed = set(gold.get("allowed_source_ids", []))
    required = set(gold.get("required_source_ids", []))
    cited = set(output.get("citation_source_ids", []))
    valid = cited & allowed
    review = output.get("human_review") or {}
    unsupported = int(review.get("unsupported_claim_count", 0))
    reviewer_fabricated = int(review.get("fabricated_citation_count", 0))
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
    rows = [
        _score_case(case, output_by_id[case["id"]])
        for case in gold
        if case["id"] in output_by_id
    ]
    missing = [case["id"] for case in gold if case["id"] not in output_by_id]
    by_language: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        by_language.setdefault(row["language"], []).append(row)
    return {
        "summary": _aggregate(rows),
        "by_language": {
            language: _aggregate(language_rows)
            for language, language_rows in sorted(by_language.items())
        },
        "missing_output_ids": missing,
        "cases": rows,
        "metadata": {
            "provider": outputs[0].get("provider", "unknown") if outputs else "unknown",
            "model": outputs[0].get("model", "unknown") if outputs else "unknown",
            "prompt_version": outputs[0].get("prompt_version", "unknown") if outputs else "unknown",
        },
        "release_gate_passed": bool(rows) and not missing and all(
            row["human_reviewed"] and not row["hard_failure"] and row["assessment_match"]
            for row in rows
        ),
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
