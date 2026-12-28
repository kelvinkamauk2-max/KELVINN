"""Score a manually labelled source-discovery run against a gold JSON set."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from .scoring import aggregate_discovery_scores, score_discovery_case


def evaluate(gold_path: Path, results_path: Path) -> dict[str, object]:
    gold = json.loads(gold_path.read_text(encoding="utf-8"))
    results = json.loads(results_path.read_text(encoding="utf-8"))
    result_by_id = {item["id"]: item for item in results}
    per_case = []
    for case in gold:
        result = result_by_id.get(case["id"], {})
        publishers = [source.get("publisher", "") for source in result.get("sources", [])]
        score = score_discovery_case(case.get("expected_publishers", []), publishers)
        per_case.append({"id": case["id"], "language": case["language"], **score})
    by_language: dict[str, list[dict[str, float | int]]] = {}
    for case in per_case:
        by_language.setdefault(str(case["language"]), []).append(case)
    return {
        "summary": aggregate_discovery_scores(per_case),
        "by_language": {
            language: aggregate_discovery_scores(scores)
            for language, scores in sorted(by_language.items())
        },
        "cases": per_case,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gold", required=True, type=Path)
    parser.add_argument("--results", required=True, type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    report = evaluate(args.gold, args.results)
    rendered = json.dumps(report, indent=2, ensure_ascii=False)
    if args.output:
        args.output.write_text(rendered + "\n", encoding="utf-8")
    print(rendered)


if __name__ == "__main__":
    main()
