"""Transparent text-overlap comparison; never returns truth or verification verdicts."""
from __future__ import annotations

import re
from dataclasses import dataclass
from itertools import combinations

from .models import EvidenceRecord

_STOPWORDS = {
    "about", "after", "again", "against", "also", "among", "because", "been",
    "before", "being", "between", "could", "does", "from", "have", "into",
    "more", "most", "other", "over", "same", "some", "such", "than", "that",
    "their", "them", "there", "these", "they", "this", "those", "through",
    "under", "very", "were", "what", "when", "where", "which", "while", "with",
    "would", "your", "said", "says", "will", "has",
}


def _terms(value: str) -> set[str]:
    return {
        token for token in re.findall(r"[\w'-]{3,}", value.casefold())
        if token not in _STOPWORDS and not token.isnumeric()
    }


@dataclass(frozen=True)
class EvidencePairComparison:
    first_title: str
    second_title: str
    shared_terms: tuple[str, ...]
    first_only_terms: tuple[str, ...]
    second_only_terms: tuple[str, ...]
    textual_overlap: float
    editorial_attention: str = "required"


def compare_evidence(records: list[EvidenceRecord]) -> list[EvidencePairComparison]:
    """Compare only submitted text; distinct wording is not treated as a factual conflict."""
    pairs: list[EvidencePairComparison] = []
    for first, second in combinations(records, 2):
        first_text = " ".join(filter(None, [first.title, first.excerpt or "", first.limitations or ""]))
        second_text = " ".join(filter(None, [second.title, second.excerpt or "", second.limitations or ""]))
        a, b = _terms(first_text), _terms(second_text)
        union = a | b
        overlap = (len(a & b) / len(union)) if union else 0.0
        pairs.append(EvidencePairComparison(
            first_title=first.title,
            second_title=second.title,
            shared_terms=tuple(sorted(a & b)[:30]),
            first_only_terms=tuple(sorted(a - b)[:30]),
            second_only_terms=tuple(sorted(b - a)[:30]),
            textual_overlap=round(overlap, 3),
        ))
    return pairs
