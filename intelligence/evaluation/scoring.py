"""Offline evaluation metrics for human-labelled multilingual source discovery."""
from __future__ import annotations

import re
from collections.abc import Iterable


def _normalise_publisher(value: str) -> str:
    value = value.casefold().strip()
    # Keep Unicode letters and digits so Arabic, Chinese, Kiswahili and other
    # non-Latin publisher names remain comparable in multilingual benchmarks.
    value = re.sub(r"[^\\w]+", " ", value, flags=re.UNICODE)
    return " ".join(value.split())


def score_discovery_case(expected_publishers: Iterable[str], returned_publishers: Iterable[str]) -> dict[str, float | int]:
    """Compute publisher-level precision, recall and reciprocal rank for one case."""
    expected = {_normalise_publisher(x) for x in expected_publishers if _normalise_publisher(x)}
    returned = [_normalise_publisher(x) for x in returned_publishers if _normalise_publisher(x)]
    unique_returned = list(dict.fromkeys(returned))
    hits = [name for name in unique_returned if name in expected]
    first_rank = next((i + 1 for i, name in enumerate(unique_returned) if name in expected), None)
    precision = len(hits) / len(unique_returned) if unique_returned else 0.0
    recall = len(hits) / len(expected) if expected else 0.0
    return {
        "expected_count": len(expected),
        "returned_count": len(unique_returned),
        "hit_count": len(hits),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "reciprocal_rank": round(1 / first_rank, 4) if first_rank else 0.0,
    }


def aggregate_discovery_scores(scores: list[dict[str, float | int]]) -> dict[str, float | int]:
    if not scores:
        return {"case_count": 0, "mean_precision": 0.0, "mean_recall": 0.0, "mean_reciprocal_rank": 0.0}
    count = len(scores)
    return {
        "case_count": count,
        "mean_precision": round(sum(float(x["precision"]) for x in scores) / count, 4),
        "mean_recall": round(sum(float(x["recall"]) for x in scores) / count, 4),
        "mean_reciprocal_rank": round(sum(float(x["reciprocal_rank"]) for x in scores) / count, 4),
    }
